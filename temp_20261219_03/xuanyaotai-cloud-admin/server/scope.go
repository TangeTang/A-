package main

import (
	"context"
	"net/http"
	"strings"
)

// 数据范围：全部 / 仅自己与自己下线（含更深层级）。
// 归属依据是卡密的创建人（cards.created_by，历史数据回退到批次创建人 batches.created_by）。

func sqlNameList(names []string) string {
	if len(names) == 0 {
		return ""
	}
	parts := make([]string, 0, len(names))
	for _, n := range names {
		parts = append(parts, "'"+strings.ReplaceAll(n, "'", "''")+"'")
	}
	return strings.Join(parts, ",")
}

// scopeNames 解析 scope 参数：all=全部（所有者）/ mine=自己+下级 / self=仅自己 / sub=仅下级。
// 非所有者最多只能看自己这条线。
func (s *Server) scopeNames(ctx context.Context, actor *Actor, r *http.Request) ([]string, bool) {
	scope := strings.TrimSpace(queryStr(r, "scope"))
	if scope == "" {
		if actor.Role == "owner" {
			return nil, true
		}
		scope = "mine"
	}
	if actor.Role == "owner" && scope == "all" {
		return nil, true // 全部
	}
	out := []string{}
	if scope != "sub" {
		out = append(out, actor.Name)
	}
	if scope != "self" && actor.ID > 0 {
		rows, err := s.db.Query(ctx, `WITH RECURSIVE t AS (
			SELECT id,username FROM admins WHERE parent_id=$1
			UNION ALL
			SELECT a.id,a.username FROM admins a JOIN t ON a.parent_id=t.id
		) SELECT username FROM t`, actor.ID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var n string
				if err := rows.Scan(&n); err == nil {
					out = append(out, n)
				}
			}
		}
	}
	if len(out) == 0 {
		out = []string{" "} // 占位，保证 SQL IN 不为空
	}
	return out, false
}

// cardScopeCond 返回卡密表的归属条件（alias 为空表示裸表名）。
func cardScopeCond(alias string, names []string) string {
	p := ""
	if alias != "" {
		p = alias + "."
	}
	list := sqlNameList(names)
	return "(" + p + "created_by IN (" + list + ") OR " + p + "batch_no IN (SELECT batch_no FROM batches WHERE batch_no<>'' AND created_by IN (" + list + ")))"
}

// logScopeCond 返回日志表的归属条件：日志的卡密必须属于该范围。
func logScopeCond(alias string, names []string) string {
	p := ""
	if alias != "" {
		p = alias + "."
	}
	list := sqlNameList(names)
	return p + "card_key IN (SELECT key_fmt FROM cards WHERE created_by IN (" + list + ") OR batch_no IN (SELECT batch_no FROM batches WHERE batch_no<>'' AND created_by IN (" + list + ")))"
}

// deviceScopeCond 返回设备表的归属条件：设备绑定过该范围内的卡密。
func deviceScopeCond(alias string, names []string) string {
	p := ""
	if alias != "" {
		p = alias + "."
	}
	list := sqlNameList(names)
	return p + "device IN (SELECT cd.device FROM card_devices cd JOIN cards c ON c.nkey=cd.nkey WHERE c.created_by IN (" + list + ") OR c.batch_no IN (SELECT batch_no FROM batches WHERE batch_no<>'' AND created_by IN (" + list + ")))"
}

func batchScopeCond(alias string, names []string) string {
	p := ""
	if alias != "" {
		p = alias + "."
	}
	return p + "created_by IN (" + sqlNameList(names) + ")"
}

func andCond(cond string) string {
	if strings.TrimSpace(cond) == "" {
		return ""
	}
	return " AND " + cond
}

// ---------- 应用范围：指定账号只能操作被授权的应用 ----------

func parseAppScope(role, raw string) []string {
	if role == "owner" {
		return nil // 所有者不受限
	}
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	seen := map[string]bool{}
	out := []string{}
	for _, p := range strings.Split(raw, ",") {
		p = strings.TrimSpace(p)
		if p != "" && !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}

func appScopeString(keys []string) string {
	return strings.Join(normalizeAppIDs(keys), ",")
}

func normalizeAppIDs(keys []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, k := range keys {
		k = strings.TrimSpace(k)
		if k != "" && !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	return out
}

func (a *Actor) allowsApp(appID string) bool {
	if len(a.AppScope) == 0 || appID == "" {
		return true
	}
	for _, v := range a.AppScope {
		if v == appID {
			return true
		}
	}
	return false
}

func appScopeCond(alias string, scope []string) string {
	if len(scope) == 0 {
		return ""
	}
	p := ""
	if alias != "" {
		p = alias + "."
	}
	return p + "app_id IN (" + sqlNameList(scope) + ")"
}

// appScopeOwnedBy 返回某账号可用的应用范围（用于校验下级授予范围）。
func (s *Server) appScopeOf(ctx context.Context, username string, role string) []string {
	if role == "owner" {
		return nil
	}
	var raw string
	if err := s.db.QueryRow(ctx, `SELECT COALESCE(app_scope,'') FROM admins WHERE username=$1`, username).Scan(&raw); err != nil {
		return nil
	}
	return parseAppScope(role, raw)
}
