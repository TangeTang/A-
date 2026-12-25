package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
)

// 团队成员增强能力：离职交接、变更审计、会话管理、业绩统计、批量操作、权限模板、
// 登录历史、强制两步验证与登录 IP 白名单。

// ---------- 通用工具 ----------

// normalizeIPAllow 规整登录 IP 白名单：支持逗号/空格/换行分隔，允许多个 IP 或 CIDR。
func normalizeIPAllow(raw string) string {
	fields := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == ' ' || r == '\n' || r == '\r' || r == ';' || r == '，'
	})
	out := make([]string, 0, len(fields))
	seen := map[string]bool{}
	for _, f := range fields {
		f = strings.TrimSpace(f)
		if f == "" || seen[f] {
			continue
		}
		seen[f] = true
		out = append(out, f)
	}
	return strings.Join(out, ",")
}

// ipAllowed 校验来源 IP 是否命中白名单；白名单为空表示不限制。
func ipAllowed(list, ip string) bool {
	list = strings.TrimSpace(list)
	if list == "" {
		return true
	}
	parsed := net.ParseIP(strings.TrimSpace(ip))
	for _, part := range strings.Split(list, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if part == ip {
			return true
		}
		if strings.Contains(part, "/") {
			if _, cidr, err := net.ParseCIDR(part); err == nil && parsed != nil && cidr.Contains(parsed) {
				return true
			}
		}
	}
	return false
}

// recordLogin 记录后台登录历史（成功/失败、IP、原因），并清理 30 天前的记录。
func (s *Server) recordLogin(ctx context.Context, username string, success bool, ip, ua, reason string) {
	_, _ = s.db.Exec(ctx, `INSERT INTO admin_logins(username,ok,ip,ua,reason,created_at) VALUES($1,$2,$3,$4,$5,$6)`,
		truncate(username, 64), success, truncate(ip, 64), truncate(ua, 200), truncate(reason, 120), nowUnix())
	_, _ = s.db.Exec(ctx, `DELETE FROM admin_logins WHERE created_at<$1`, nowUnix()-30*86400)
}

// ---------- 会话工具 ----------

// onlineWindow 判定「真实在线」的活跃时间窗口：最近 5 分钟内有请求。
const onlineWindow int64 = 300

var lastSessionCleanup int64

// cleanupSessions 低频清理过期会话（10 分钟一次），避免每次登录都做全表删除。
func (s *Server) cleanupSessions(ctx context.Context) {
	now := nowUnix()
	prev := atomic.LoadInt64(&lastSessionCleanup)
	if now-prev < 600 {
		return
	}
	if !atomic.CompareAndSwapInt64(&lastSessionCleanup, prev, now) {
		return
	}
	_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE expires_at<$1`, now)
}

// ---------- 审计 ----------

func (s *Server) auditAdmin(ctx context.Context, targetID int64, targetName, operator, action, ip string, before, after map[string]any) {
	bj, aj := "{}", "{}"
	if before != nil {
		bj = jsonStr(before)
	}
	if after != nil {
		aj = jsonStr(after)
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO admin_audit(target_id,target_name,operator,action,before_json,after_json,ip,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
		targetID, targetName, operator, action, bj, aj, ip, nowUnix())
}

func (s *Server) adminSnapshot(ctx context.Context, id int64) map[string]any {
	var username, role, perms, apps, ipAllow string
	var parentID int64
	var quota int
	var disabled, totpReq bool
	err := s.db.QueryRow(ctx, `SELECT username,role,COALESCE(perms,''),COALESCE(parent_id,0),COALESCE(sub_quota,0),COALESCE(app_scope,''),COALESCE(totp_required,FALSE),COALESCE(login_ip_allow,''),disabled FROM admins WHERE id=$1`, id).
		Scan(&username, &role, &perms, &parentID, &quota, &apps, &totpReq, &ipAllow, &disabled)
	if err != nil {
		return map[string]any{}
	}
	return map[string]any{"username": username, "role": role, "disabled": disabled, "perms": perms,
		"parent_id": parentID, "sub_quota": quota, "app_scope": apps,
		"totp_required": totpReq, "login_ip_allow": ipAllow}
}

var auditFieldLabels = map[string]string{
	"username":        "用户名",
	"role":            "角色",
	"disabled":        "状态",
	"perms":           "功能权限",
	"parent_id":       "上级",
	"sub_quota":       "可开下级",
	"app_scope":       "应用范围",
	"totp_required":   "强制两步验证",
	"login_ip_allow":  "登录 IP 白名单",
	"password":        "密码",
	"handover_to":     "交接给",
	"handover_cards":  "交接卡密数量",
	"handover_batch":  "交接批次数量",
	"totp_enabled":    "两步验证",
	"user_templates":  "权限模板数量",
}

func auditValueText(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case bool:
		if t {
			return "是"
		}
		return "否"
	case string:
		return t
	case json.Number:
		return t.String()
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	}
	return fmt.Sprintf("%v", v)
}

// manageableTarget 判断当前账号能否「管理」目标成员：所有者不限，其他账号只能管理自己的下级。
func (s *Server) manageableTarget(ctx context.Context, actor *Actor, id int64) (string, string, bool) {
	if id <= 0 {
		return "", "", false
	}
	var name, role string
	if err := s.db.QueryRow(ctx, `SELECT username,role FROM admins WHERE id=$1`, id).Scan(&name, &role); err != nil {
		return "", "", false
	}
	if actor.Role == "owner" {
		return name, role, true
	}
	return name, role, containsID(s.descendantIDs(ctx, actor.ID), id)
}

// visibleTarget 判断目标成员的数据当前账号能否查看：自己或自己的下级（所有者不限）。
func (s *Server) visibleTarget(ctx context.Context, actor *Actor, id int64) (string, string, bool) {
	if id == actor.ID {
		return actor.Name, actor.Role, true
	}
	return s.manageableTarget(ctx, actor, id)
}

func (s *Server) apiUsersAudit(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	id := queryInt(r, "id", 0)
	name, _, okTarget := s.visibleTarget(ctx, actor, id)
	if !okTarget {
		fail(w, 403, "forbidden", "只能查看自己及下级账号的变更记录")
		return
	}
	beforeID := queryInt(r, "before_id", 0)
	query := `SELECT id,operator,action,before_json,after_json,ip,created_at FROM admin_audit WHERE target_id=$1 ORDER BY id DESC LIMIT 60`
	args := []any{id}
	if beforeID > 0 {
		query = `SELECT id,operator,action,before_json,after_json,ip,created_at FROM admin_audit WHERE target_id=$1 AND id<$2 ORDER BY id DESC LIMIT 60`
		args = append(args, beforeID)
	}
	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		fail(w, 500, "server_error", "查询失败")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var rid, created int64
		var operator, action, before, after, ip string
		if err := rows.Scan(&rid, &operator, &action, &before, &after, &ip, &created); err != nil {
			continue
		}
		bmap, amap := map[string]any{}, map[string]any{}
		_ = json.Unmarshal([]byte(before), &bmap)
		_ = json.Unmarshal([]byte(after), &amap)
		changes := []map[string]string{}
		for k, label := range auditFieldLabels {
			bv, aok := bmap[k]
			av, bok := amap[k]
			if !aok && !bok {
				continue
			}
			bs, as := auditValueText(bv), auditValueText(av)
			if bs == as {
				continue
			}
			changes = append(changes, map[string]string{"field": k, "label": label, "before": bs, "after": as})
		}
		// 删除操作没有 after，单独把 before 的关键信息列出
		if action == "delete" {
			changes = []map[string]string{
				{"field": "role", "label": "角色", "before": auditValueText(bmap["role"]), "after": ""},
				{"field": "disabled", "label": "状态", "before": auditValueText(bmap["disabled"]), "after": "已删除"},
			}
		}
		sort.SliceStable(changes, func(i, j int) bool { return changes[i]["label"] < changes[j]["label"] })
		items = append(items, map[string]any{"id": rid, "operator": operator, "action": action, "changes": changes, "ip": ip, "created_at": created})
	}
	ok(w, map[string]any{"username": name, "items": items, "has_more": len(items) >= 60})
}

// ---------- 离职交接 ----------

func (s *Server) apiUsersHandover(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	m, err := readMap(r)
	if err != nil {
		fail(w, 400, "bad_request", "参数格式错误")
		return
	}
	fromID, toID := m.Int("from_id"), m.Int("to_id")
	if fromID <= 0 || toID <= 0 || fromID == toID {
		fail(w, 400, "bad_request", "请选择要交接的成员与接收成员")
		return
	}
	fromName, _, okFrom := s.manageableTarget(ctx, actor, fromID)
	if !okFrom {
		fail(w, 403, "forbidden", "只能交接自己或下级账号的数据")
		return
	}
	toName := ""
	if toID == actor.ID {
		toName = actor.Name
	} else if _, _, okTo := s.visibleTarget(ctx, actor, toID); okTo {
		_ = s.db.QueryRow(ctx, `SELECT username FROM admins WHERE id=$1`, toID).Scan(&toName)
	}
	if toName == "" {
		fail(w, 400, "bad_target", "接收账号不存在或不在你可管理的范围内")
		return
	}
	cards, err1 := s.db.Exec(ctx, `UPDATE cards SET created_by=$1 WHERE created_by=$2`, toName, fromName)
	batches, err2 := s.db.Exec(ctx, `UPDATE batches SET created_by=$1 WHERE created_by=$2`, toName, fromName)
	if err1 != nil || err2 != nil {
		fail(w, 500, "server_error", "交接失败，请稍后重试")
		return
	}
	cardN, batchN := int(cards.RowsAffected()), int(batches.RowsAffected())
	before := map[string]any{"handover_to": "", "handover_cards": int64(0), "handover_batch": int64(0)}
	after := map[string]any{"handover_to": toName, "handover_cards": int64(cardN), "handover_batch": int64(batchN)}
	msg := fmt.Sprintf("已把 %d 张卡密、%d 个批次交接给 %s", cardN, batchN, toName)
	if m.Bool("disable_from") {
		_, _ = s.db.Exec(ctx, `UPDATE admins SET disabled=TRUE WHERE id=$1`, fromID)
		_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, fromName)
		after["disabled"] = true
		msg += "，并已停用 " + fromName
	}
	s.auditAdmin(ctx, fromID, fromName, actor.Name, "handover", clientIP(r), before, after)
	s.addLog(ctx, "default", "user_handover", "", "", clientIP(r),
		fmt.Sprintf("把 %s 的 %d 张卡密、%d 个批次交接给 %s", fromName, cardN, batchN, toName), actor.Name)
	ok(w, map[string]any{"message": msg, "cards": cardN, "batches": batchN})
}

// apiUsersHandoverPreview 交接前预览：先统计待交接的卡密与批次数量，避免误操作。
func (s *Server) apiUsersHandoverPreview(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	fromID := queryInt(r, "from_id", 0)
	fromName, _, okFrom := s.manageableTarget(ctx, actor, fromID)
	if !okFrom {
		fail(w, 403, "forbidden", "只能查看自己或下级账号的数据")
		return
	}
	var cardN, batchN int64
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM cards WHERE created_by=$1`, fromName).Scan(&cardN)
	_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM batches WHERE created_by=$1`, fromName).Scan(&batchN)
	ok(w, map[string]any{"username": fromName, "cards": cardN, "batches": batchN})
}

// ---------- 会话管理 ----------

func (s *Server) apiUsersSessions(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	id := queryInt(r, "id", 0)
	name, _, okTarget := s.visibleTarget(ctx, actor, id)
	if !okTarget {
		fail(w, 403, "forbidden", "只能查看自己及下级账号的会话")
		return
	}
	now := nowUnix()
	rows, err := s.db.Query(ctx, `SELECT created_at,expires_at,ip,ua,COALESCE(NULLIF(last_seen_at,0),created_at) FROM sessions WHERE username=$1 AND expires_at>$2 ORDER BY COALESCE(NULLIF(last_seen_at,0),created_at) DESC LIMIT 50`, name, now)
	if err != nil {
		fail(w, 500, "server_error", "查询失败")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	online := 0
	for rows.Next() {
		var created, expires, seen int64
		var ip, ua string
		if err := rows.Scan(&created, &expires, &ip, &ua, &seen); err == nil {
			active := now-seen <= onlineWindow
			if active {
				online++
			}
			items = append(items, map[string]any{"created_at": created, "expires_at": expires, "ip": ip, "ua": ua,
				"last_seen_at": seen, "online": active})
		}
	}
	ok(w, map[string]any{"username": name, "items": items, "online": online, "total": len(items)})
}

func (s *Server) apiUsersKick(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	m, _ := readMap(r)
	id := m.Int("id")
	name, _, okTarget := s.manageableTarget(ctx, actor, id)
	if !okTarget {
		fail(w, 403, "forbidden", "只能强制自己的下级下线")
		return
	}
	if name == actor.Name {
		fail(w, 400, "self_kick", "不能强制自己下线，请直接退出登录")
		return
	}
	ct, _ := s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, name)
	s.auditAdmin(ctx, id, name, actor.Name, "kick", clientIP(r), nil, map[string]any{"sessions": int(ct.RowsAffected())})
	s.addLog(ctx, "default", "user_kick", "", "", clientIP(r), "强制 "+name+" 下线", actor.Name)
	ok(w, map[string]any{"message": "已强制下线", "sessions": int(ct.RowsAffected())})
}

// ---------- 登录历史 ----------

func (s *Server) apiUsersLogins(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	id := queryInt(r, "id", 0)
	name, _, okTarget := s.visibleTarget(ctx, actor, id)
	if !okTarget {
		fail(w, 403, "forbidden", "只能查看自己及下级账号的登录历史")
		return
	}
	rows, err := s.db.Query(ctx, `SELECT ok,ip,ua,reason,created_at FROM admin_logins WHERE username=$1 ORDER BY id DESC LIMIT 60`, name)
	if err != nil {
		fail(w, 500, "server_error", "查询失败")
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var success bool
		var ip, ua, reason string
		var created int64
		if err := rows.Scan(&success, &ip, &ua, &reason, &created); err == nil {
			items = append(items, map[string]any{"ok": success, "ip": ip, "ua": ua, "reason": reason, "created_at": created})
		}
	}
	ok(w, map[string]any{"username": name, "items": items})
}

// ---------- 业绩统计 ----------

func (s *Server) apiUsersPerformance(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	type member struct {
		id       int64
		username string
		role     string
		parent   int64
		last     int64
	}
	rows, err := s.db.Query(ctx, `SELECT id,username,role,COALESCE(parent_id,0),last_login_at FROM admins ORDER BY id ASC`)
	if err != nil {
		fail(w, 500, "server_error", "查询失败")
		return
	}
	defer rows.Close()
	all := []member{}
	for rows.Next() {
		var m member
		if err := rows.Scan(&m.id, &m.username, &m.role, &m.parent, &m.last); err == nil {
			all = append(all, m)
		}
	}
	visible := map[int64]bool{}
	if actor.Role == "owner" {
		for _, m := range all {
			visible[m.id] = true
		}
	} else {
		visible[actor.ID] = true
		for _, id := range s.descendantIDs(ctx, actor.ID) {
			visible[id] = true
		}
	}
	names := []string{}
	nameByID := map[int64]string{}
	children := map[int64]int{}
	for _, m := range all {
		nameByID[m.id] = m.username
		if m.parent > 0 {
			children[m.parent]++
		}
		if visible[m.id] {
			names = append(names, m.username)
		}
	}
	list := sqlNameList(names)
	type cardStat struct{ total, used, today, todayAct int64 }
	cardStats := map[string]*cardStat{}
	batchStats := map[string][2]int64{}
	deviceStats := map[string]int64{}
	onlineStats := map[string]int64{}
	// 时间范围：today(默认) / 7d / 30d / all
	rangeKey := strings.TrimSpace(queryStr(r, "range"))
	since := dayStart(nowUnix())
	rangeLabel := "今天"
	switch rangeKey {
	case "", "today":
		rangeKey = "today"
	case "7d":
		since = dayStart(nowUnix()) - 6*86400
		rangeLabel = "近 7 天"
	case "30d":
		since = dayStart(nowUnix()) - 29*86400
		rangeLabel = "近 30 天"
	case "all":
		since = 0
		rangeLabel = "全部时间"
	default:
		rangeKey = "today"
	}
	appID := strings.TrimSpace(queryStr(r, "app_id"))
	if list != "" {
		cardsSQL := `SELECT COALESCE(NULLIF(c.created_by,''), b.created_by, '') AS owner, COUNT(*),
			COUNT(*) FILTER (WHERE c.bound_device<>''),
			COUNT(*) FILTER (WHERE c.created_at>=$1),
			COUNT(*) FILTER (WHERE c.activated_at>=$1)
			FROM cards c LEFT JOIN batches b ON b.batch_no=c.batch_no AND c.batch_no<>''
			WHERE COALESCE(NULLIF(c.created_by,''), b.created_by, '') IN (` + list + `)`
		cargs := []any{since}
		if appID != "" {
			cardsSQL += ` AND c.app_id=$2`
			cargs = append(cargs, appID)
		}
		cardsSQL += ` GROUP BY 1`
		if r1, err := s.db.Query(ctx, cardsSQL, cargs...); err == nil {
			for r1.Next() {
				var by string
				var cs cardStat
				if err := r1.Scan(&by, &cs.total, &cs.used, &cs.today, &cs.todayAct); err == nil {
					cardStats[by] = &cs
				}
			}
			r1.Close()
		}
		batchSQL := `SELECT created_by, COUNT(*), COALESCE(SUM(count),0) FROM batches WHERE created_by IN (` + list + `)`
		bargs := []any{}
		if appID != "" {
			batchSQL += ` AND app_id=$1`
			bargs = append(bargs, appID)
		}
		batchSQL += ` GROUP BY created_by`
		if r2, err := s.db.Query(ctx, batchSQL, bargs...); err == nil {
			for r2.Next() {
				var by string
				var c, n int64
				if err := r2.Scan(&by, &c, &n); err == nil {
					batchStats[by] = [2]int64{c, n}
				}
			}
			r2.Close()
		}
		devSQL := `SELECT COALESCE(NULLIF(c.created_by,''), b.created_by, '') AS owner, COUNT(DISTINCT cd.device)
			FROM card_devices cd JOIN cards c ON c.nkey=cd.nkey
			LEFT JOIN batches b ON b.batch_no=c.batch_no AND c.batch_no<>''
			WHERE COALESCE(NULLIF(c.created_by,''), b.created_by, '') IN (` + list + `)`
		dargs := []any{}
		if appID != "" {
			devSQL += ` AND c.app_id=$1`
			dargs = append(dargs, appID)
		}
		devSQL += ` GROUP BY 1`
		if r3, err := s.db.Query(ctx, devSQL, dargs...); err == nil {
			for r3.Next() {
				var by string
				var n int64
				if err := r3.Scan(&by, &n); err == nil {
					deviceStats[by] = n
				}
			}
			r3.Close()
		}
	}
	if r4, err := s.db.Query(ctx, `SELECT username, COUNT(*) FROM sessions WHERE expires_at>$1 AND COALESCE(NULLIF(last_seen_at,0),created_at)>$2 GROUP BY username`, nowUnix(), nowUnix()-onlineWindow); err == nil {
		for r4.Next() {
			var name string
			var n int64
			if err := r4.Scan(&name, &n); err == nil {
				onlineStats[name] = n
			}
		}
		r4.Close()
	}
	items := []map[string]any{}
	var totalCards, totalUsed, totalToday, totalDevices int64
	for _, m := range all {
		if !visible[m.id] {
			continue
		}
		cs := cardStats[m.username]
		if cs == nil {
			cs = &cardStat{}
		}
		bs := batchStats[m.username]
		rate := 0.0
		if cs.total > 0 {
			rate = float64(cs.used) / float64(cs.total) * 100
		}
		items = append(items, map[string]any{"id": m.id, "username": m.username, "role": m.role,
			"parent_name": nameByID[m.parent], "cards": cs.total, "used": cs.used, "today": cs.today,
			"today_act": cs.todayAct, "active_rate": rate, "batches": bs[0], "batch_cards": bs[1],
			"devices": deviceStats[m.username], "children": children[m.id], "online": onlineStats[m.username],
			"last_login_at": m.last})
		totalCards += cs.total
		totalUsed += cs.used
		totalToday += cs.today
		totalDevices += deviceStats[m.username]
	}
	sort.SliceStable(items, func(i, j int) bool {
		ci, _ := items[i]["cards"].(int64)
		cj, _ := items[j]["cards"].(int64)
		if ci == cj {
			return items[i]["username"].(string) < items[j]["username"].(string)
		}
		return ci > cj
	})
	ok(w, map[string]any{"items": items, "range": rangeKey, "range_label": rangeLabel, "app_id": appID,
		"totals": map[string]any{"cards": totalCards, "used": totalUsed, "today": totalToday, "devices": totalDevices}})
}

// ---------- 批量操作 ----------

func parseIDList(m M, key string) []int64 {
	v, ok := m[key]
	if !ok || v == nil {
		return nil
	}
	out := []int64{}
	switch t := v.(type) {
	case []any:
		for _, x := range t {
			switch n := x.(type) {
			case json.Number:
				if i, err := n.Int64(); err == nil {
					out = append(out, i)
				}
			case float64:
				out = append(out, int64(n))
			case string:
				if i, err := strconv.ParseInt(strings.TrimSpace(n), 10, 64); err == nil {
					out = append(out, i)
				}
			}
		}
	case []int64:
		out = append(out, t...)
	}
	return out
}

func (s *Server) apiUsersBatch(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	m, err := readMap(r)
	if err != nil {
		fail(w, 400, "bad_request", "参数格式错误")
		return
	}
	ids := parseIDList(m, "ids")
	action := strings.TrimSpace(m.Str("action"))
	if len(ids) == 0 {
		fail(w, 400, "bad_request", "请先勾选要操作的成员")
		return
	}
	var appScope []string
	quota := int(m.Int("sub_quota"))
	templateKey := strings.TrimSpace(m.Str("template"))
	parentID := m.Int("parent_id")
	var tpl map[string]any
	if action == "template" {
		for _, t := range s.userTemplates(ctx) {
			if auditValueText(t["key"]) == templateKey {
				tpl = t
				break
			}
		}
		if tpl == nil {
			fail(w, 400, "bad_template", "权限模板不存在，请刷新后重试")
			return
		}
		tplRole, _ := tpl["role"].(string)
		if !validRole(tplRole) {
			fail(w, 400, "bad_template", "模板角色不合法")
			return
		}
		if !actor.RoleIsOwner() {
			if roleLevel(tplRole) > roleLevel(actor.Role) {
				fail(w, 403, "role_escalation", "模板角色高于你自己的角色等级")
				return
			}
			mine := s.actorModuleSet(actor)
			for _, k := range toStringList(tpl["perms"]) {
				if !mine[k] {
					fail(w, 403, "perm_escalation", "模板包含你无权授予的模块（"+moduleLabel(k)+"）")
					return
				}
			}
			if len(actor.AppScope) > 0 {
				mineApps := map[string]bool{}
				for _, a := range actor.AppScope {
					mineApps[a] = true
				}
				for _, a := range normalizeAppIDs(toStringList(tpl["app_scope"])) {
					if !mineApps[a] {
						fail(w, 403, "app_escalation", "模板包含你无权授予的应用（"+a+"）")
						return
					}
				}
			}
		}
	}
	if action == "parent" {
		if !actor.RoleIsOwner() {
			fail(w, 403, "forbidden", "只有所有者可以批量调整上级归属")
			return
		}
		if parentID < 0 {
			fail(w, 400, "bad_parent", "上级参数不合法")
			return
		}
		if containsID(ids, parentID) {
			fail(w, 400, "bad_parent", "不能把成员移动到被移动的成员下面")
			return
		}
		if parentID > 0 {
			var pname, prole string
			var pquota int
			if err := s.db.QueryRow(ctx, `SELECT username,role,COALESCE(sub_quota,0) FROM admins WHERE id=$1`, parentID).Scan(&pname, &prole, &pquota); err != nil {
				fail(w, 400, "bad_parent", "指定的上级账号不存在")
				return
			}
			if prole != "owner" {
				var used int64
				_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE parent_id=$1`, parentID).Scan(&used)
				if int(used)+len(ids) > pquota {
					fail(w, 400, "quota_exceeded", "上级「"+pname+"」的可开下级名额不足（"+itoa(int(used))+"/"+itoa(pquota)+"）")
					return
				}
			}
		}
	}
	switch action {
	case "disable", "enable":
	case "template", "parent":
	case "app_scope":
		appScope = normalizeAppIDs(m.Strings("app_scope"))
		if !actor.RoleIsOwner() && len(actor.AppScope) > 0 {
			mine := map[string]bool{}
			for _, a := range actor.AppScope {
				mine[a] = true
			}
			for _, a := range appScope {
				if !mine[a] {
					fail(w, 403, "app_escalation", "不能授予自己没有权限的应用（"+a+"）")
					return
				}
			}
		}
	case "sub_quota":
		if quota < 0 {
			quota = 0
		}
		if quota > 20 {
			quota = 20
		}
		if !actor.RoleIsOwner() && quota > actor.SubQuota {
			fail(w, 400, "quota_limit", "批量设置的下级名额不能超过你自己的名额")
			return
		}
	default:
		fail(w, 400, "bad_action", "不支持的批量操作")
		return
	}
	updated, skipped := 0, 0
	for _, id := range ids {
		name, role, okTarget := s.manageableTarget(ctx, actor, id)
		if !okTarget || name == actor.Name {
			skipped++
			continue
		}
		if role == "owner" && action != "app_scope" {
			// 所有者账号的角色/状态/名额不允许被批量修改
			skipped++
			continue
		}
		snap := s.adminSnapshot(ctx, id)
		var execErr error
		switch action {
		case "disable":
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET disabled=TRUE WHERE id=$1`, id)
			_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, name)
		case "enable":
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET disabled=FALSE WHERE id=$1`, id)
		case "app_scope":
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET app_scope=$1 WHERE id=$2`, appScopeString(appScope), id)
		case "sub_quota":
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET sub_quota=$1 WHERE id=$2`, quota, id)
		case "template":
			tplRole, _ := tpl["role"].(string)
			permStr := moduleListString(toStringList(tpl["perms"]))
			appStr := appScopeString(normalizeAppIDs(toStringList(tpl["app_scope"])))
			if tplRole == "owner" {
				permStr, appStr = "", ""
			}
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET role=$1,perms=$2,app_scope=$3 WHERE id=$4`, tplRole, permStr, appStr, id)
			_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, name)
		case "parent":
			if id == parentID || (parentID > 0 && containsID(s.descendantIDs(ctx, id), parentID)) {
				// 不能把自己挂到自己或自己的下级下面
				skipped++
				continue
			}
			_, execErr = s.db.Exec(ctx, `UPDATE admins SET parent_id=$1 WHERE id=$2`, parentID, id)
		}
		if execErr != nil {
			skipped++
			continue
		}
		updated++
		s.auditAdmin(ctx, id, name, actor.Name, "batch_"+action, clientIP(r), snap, s.adminSnapshot(ctx, id))
	}
	msg := "已更新 " + strconv.Itoa(updated) + " 个成员"
	if skipped > 0 {
		msg += "，" + strconv.Itoa(skipped) + " 个成员被跳过（无权限或受保护）"
	}
	s.addLog(ctx, "default", "user_batch", "", "", clientIP(r), "批量操作 "+action+"："+msg, actor.Name)
	ok(w, map[string]any{"message": msg, "updated": updated, "skipped": skipped})
}

func (a *Actor) RoleIsOwner() bool { return a.Role == "owner" }

// ---------- 权限模板 ----------

func defaultUserTemplates() []map[string]any {
	return []map[string]any{
		{"key": "issuer", "name": "发卡员", "role": "operator", "desc": "只负责发卡与查看自己的批次",
			"perms": []string{"dashboard", "cards", "batches"}},
		{"key": "support", "name": "客服", "role": "operator", "desc": "专注客服工作台与知识库",
			"perms": []string{"support", "support_kb", "docs"}},
		{"key": "ops", "name": "运营", "role": "admin", "desc": "发卡、公告、远程指令与文件更新",
			"perms": []string{"dashboard", "analytics", "cards", "batches", "devices", "risk", "announcements", "commands", "releases"}},
		{"key": "audit", "name": "审计", "role": "viewer", "desc": "只读查看数据、日志与设备",
			"perms": []string{"dashboard", "analytics", "batches", "logs", "devices", "risk"}},
		{"key": "agent", "name": "代理", "role": "operator", "desc": "仅能发卡并查看自己的业绩",
			"perms": []string{"dashboard", "cards", "batches"}},
	}
}

func sanitizeUserTemplates(raw []map[string]any) []map[string]any {
	out := []map[string]any{}
	for i, t := range raw {
		name := strings.TrimSpace(auditValueText(t["name"]))
		role := strings.TrimSpace(auditValueText(t["role"]))
		if name == "" || !validRole(role) {
			continue
		}
		key := strings.TrimSpace(auditValueText(t["key"]))
		if key == "" {
			key = "tpl" + itoa(i+1)
		}
		perms := normalizeModules(toStringList(t["perms"]))
		apps := normalizeAppIDs(toStringList(t["app_scope"]))
		out = append(out, map[string]any{"key": key, "name": name, "role": role,
			"desc": strings.TrimSpace(auditValueText(t["desc"])), "perms": perms, "app_scope": apps})
	}
	return out
}

func toStringList(v any) []string {
	switch t := v.(type) {
	case []string:
		return t
	case []any:
		out := []string{}
		for _, x := range t {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
		return out
	case string:
		if strings.TrimSpace(t) == "" {
			return nil
		}
		return strings.Split(t, ",")
	}
	return nil
}

func (s *Server) userTemplates(ctx context.Context) []map[string]any {
	raw := strings.TrimSpace(s.getSetting(ctx, "user_templates", ""))
	if raw == "" {
		return defaultUserTemplates()
	}
	var parsed []map[string]any
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil || len(parsed) == 0 {
		return defaultUserTemplates()
	}
	out := sanitizeUserTemplates(parsed)
	if len(out) == 0 {
		return defaultUserTemplates()
	}
	return out
}

func (s *Server) apiUsersTemplates(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	items := s.userTemplates(r.Context())
	label := "当前权限模板"
	if queryStr(r, "defaults") == "1" {
		items = defaultUserTemplates()
		label = "系统默认权限模板"
	}
	ok(w, map[string]any{"items": items, "modules": permModules, "source": label})
}

func (s *Server) apiUsersTemplatesSave(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	m, err := readMap(r)
	if err != nil {
		fail(w, 400, "bad_request", "参数格式错误")
		return
	}
	rawItems := []map[string]any{}
	if v, ok := m["items"].([]any); ok {
		for _, x := range v {
			if item, ok := x.(map[string]any); ok {
				rawItems = append(rawItems, item)
			}
		}
	}
	items := sanitizeUserTemplates(rawItems)
	if len(items) == 0 {
		fail(w, 400, "bad_request", "至少保留一个权限模板")
		return
	}
	isOwner := actor.Role == "owner"
	mine := s.actorModuleSet(actor)
	mineApps := map[string]bool{}
	for _, a := range actor.AppScope {
		mineApps[a] = true
	}
	for _, t := range items {
		role, _ := t["role"].(string)
		if !isOwner && roleLevel(role) > roleLevel(actor.Role) {
			fail(w, 403, "role_escalation", "模板角色不能高于你自己的角色等级")
			return
		}
		for _, k := range toStringList(t["perms"]) {
			if !isOwner && !mine[k] {
				fail(w, 403, "perm_escalation", "模板包含你无权授予的模块（"+moduleLabel(k)+"）")
				return
			}
		}
		if !isOwner && len(actor.AppScope) > 0 {
			for _, a := range toStringList(t["app_scope"]) {
				if !mineApps[a] {
					fail(w, 403, "app_escalation", "模板包含你无权授予的应用（"+a+"）")
					return
				}
			}
		}
	}
	oldItems := s.userTemplates(ctx)
	if err := s.setSetting(ctx, "user_templates", jsonStr(items)); err != nil {
		fail(w, 500, "server_error", "保存失败")
		return
	}
	s.addLog(ctx, "default", "user_templates", "", "", clientIP(r), "更新权限模板（"+itoa(len(items))+" 个）", actor.Name)
	s.auditAdmin(ctx, actor.ID, actor.Name, actor.Name, "templates", clientIP(r),
		map[string]any{"user_templates": int64(len(oldItems))}, map[string]any{"user_templates": int64(len(items))})
	ok(w, map[string]any{"message": "权限模板已保存", "items": items})
}
