package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	qrcode "github.com/skip2/go-qrcode"
)

type Actor struct {
	ID             int64
	Name           string
	Role           string
	Via            string
	SupportName    string
	SupportEnabled bool
	TOTPEnabled    bool
	RequireTOTP    bool            // 被所有者要求必须开启两步验证
	Perms          map[string]bool // 自定义模块权限，nil 表示跟随角色默认
	ParentID       int64           // 上级成员 ID，0 表示归所有者直管
	SubQuota       int             // 允许创建的下级账号数量
	AppScope       []string        // 可操作应用范围，nil/空表示全部应用
}

type AdminRec struct {
	ID             int64
	Username       string
	PasswordHash   string
	Salt           string
	Iters          int
	Role           string
	TOTPSecret     string
	TOTPEnabled    bool
	TOTPRequired   bool
	LoginIPAllow   string
	Disabled       bool
	LastLoginAt    int64
	CreatedAt      int64
	SupportName    string
	SupportEnabled bool
	Perms          string
	ParentID       int64
	SubQuota       int
	AppScope       string
}

func (s *Server) findAdminByUsername(ctx context.Context, username string) (*AdminRec, error) {
	a := &AdminRec{}
	err := s.db.QueryRow(ctx, `SELECT id,username,password_hash,salt,iters,role,totp_secret,totp_enabled,COALESCE(totp_required,FALSE),COALESCE(login_ip_allow,''),disabled,last_login_at,created_at,COALESCE(support_name,''),COALESCE(support_enabled,TRUE),COALESCE(perms,''),COALESCE(parent_id,0),COALESCE(sub_quota,0),COALESCE(app_scope,'')
		FROM admins WHERE username=$1`, username).Scan(&a.ID, &a.Username, &a.PasswordHash, &a.Salt, &a.Iters, &a.Role,
		&a.TOTPSecret, &a.TOTPEnabled, &a.TOTPRequired, &a.LoginIPAllow, &a.Disabled, &a.LastLoginAt, &a.CreatedAt, &a.SupportName, &a.SupportEnabled, &a.Perms,
		&a.ParentID, &a.SubQuota, &a.AppScope)
	if err != nil {
		return nil, err
	}
	return a, nil
}

func adminPublic(a *AdminRec) map[string]any {
	return map[string]any{
		"id": a.ID, "username": a.Username, "role": a.Role, "totp_enabled": a.TOTPEnabled,
		"disabled": a.Disabled, "last_login_at": a.LastLoginAt, "created_at": a.CreatedAt,
		"support_name": a.SupportName, "support_enabled": a.SupportEnabled,
	}
}

func requestTokens(r *http.Request) []string {
	var toks []string
	if auth := strings.TrimSpace(r.Header.Get("Authorization")); auth != "" {
		if len(auth) > 7 && strings.EqualFold(auth[:7], "bearer ") {
			toks = append(toks, strings.TrimSpace(auth[7:]))
		} else {
			toks = append(toks, auth)
		}
	}
	if x := strings.TrimSpace(r.Header.Get("X-Admin-Token")); x != "" {
		toks = append(toks, x)
	}
	if x := strings.TrimSpace(r.Header.Get("X-API-Key")); x != "" {
		toks = append(toks, x)
	}
	if q := strings.TrimSpace(r.URL.Query().Get("token")); q != "" {
		toks = append(toks, q)
	}
	return toks
}

func (s *Server) authenticate(r *http.Request) *Actor {
	ctx := r.Context()
	for _, tok := range requestTokens(r) {
		if tok == "" {
			continue
		}
		if s.adminToken != "" && safeEqual(tok, s.adminToken) {
			// The legacy admin token is only honoured on the old /admin/<action> API
			// used by the CLI; it must never grant owner access to /api/v1/*.
			if !strings.HasPrefix(r.URL.Path, "/admin/") {
				continue
			}
			return &Actor{Name: s.legacyUser, Role: "owner", Via: "admin_token", SupportEnabled: true}
		}
		if strings.HasPrefix(tok, "qk_") {
			sum := sha256.Sum256([]byte(tok))
			var name, role string
			var id int64
			var lastUsed int64
			err := s.db.QueryRow(ctx, `SELECT id,name,role,last_used_at FROM api_keys WHERE key_hash=$1 AND revoked=FALSE`,
				hex.EncodeToString(sum[:])).Scan(&id, &name, &role, &lastUsed)
			if err == nil {
				if nowUnix()-lastUsed > 60 {
					_, _ = s.db.Exec(ctx, `UPDATE api_keys SET last_used_at=$1 WHERE id=$2`, nowUnix(), id)
				}
				return &Actor{Name: "apikey:" + name, Role: role, Via: "api_key"}
			}
			continue
		}
		var username, role, supportName, rawPerms, rawApps string
		var supportEnabled, totpEnabled, totpRequired bool
		var adminID, parentID int64
		var lastSeen int64
		var subQuota int
		err := s.db.QueryRow(ctx, `SELECT a.id,a.username,a.role,COALESCE(a.support_name,''),COALESCE(a.support_enabled,TRUE),COALESCE(a.totp_enabled,FALSE),COALESCE(a.totp_required,FALSE),COALESCE(a.perms,''),COALESCE(a.parent_id,0),COALESCE(a.sub_quota,0),COALESCE(a.app_scope,''),COALESCE(s.last_seen_at,0) FROM sessions s JOIN admins a ON a.username=s.username
			WHERE s.token=$1 AND s.expires_at>$2 AND a.disabled=FALSE`, tok, nowUnix()).Scan(&adminID, &username, &role, &supportName, &supportEnabled, &totpEnabled, &totpRequired, &rawPerms, &parentID, &subQuota, &rawApps, &lastSeen)
		if err == nil {
			// 节流刷新会话活跃时间（60 秒一次），用于判定真实在线状态，避免每个请求都写库
			if nowUnix()-lastSeen > 60 {
				_, _ = s.db.Exec(ctx, `UPDATE sessions SET last_seen_at=$1 WHERE token=$2`, nowUnix(), tok)
			}
			actor := &Actor{ID: adminID, Name: username, Role: role, Via: "session", SupportName: supportName, SupportEnabled: supportEnabled, TOTPEnabled: totpEnabled, RequireTOTP: totpRequired, ParentID: parentID, SubQuota: subQuota}
			actor.Perms = moduleSet(role, rawPerms)
			actor.AppScope = parseAppScope(role, rawApps)
			return actor
		}
	}
	return nil
}

// moduleSet 把自定义模块权限转成集合；为空表示跟随角色默认（返回 nil）。owner 恒为全量。
func moduleSet(role, raw string) map[string]bool {
	if role == "owner" {
		return nil
	}
	keys := parseModuleList(raw)
	if len(keys) == 0 {
		return nil
	}
	set := make(map[string]bool, len(keys))
	for _, k := range keys {
		set[k] = true
	}
	return set
}

func hasPerm(role, need string) bool {
	switch need {
	case "read":
		return role == "viewer" || role == "operator" || role == "admin" || role == "owner"
	case "card", "ops":
		return role == "operator" || role == "admin" || role == "owner"
	case "config":
		return role == "admin" || role == "owner"
	case "user", "settings":
		return role == "owner"
	}
	return false
}

func (s *Server) authAdmin(w http.ResponseWriter, r *http.Request, need string) *Actor {
	actor := s.authenticate(r)
	if actor == nil {
		fail(w, 401, "unauthorized", "登录已失效，请重新登录")
		return nil
	}
	if !hasPerm(actor.Role, need) {
		fail(w, 403, "forbidden", "无权限执行此操作")
		return nil
	}
	// 自定义模块权限：只收窄可访问范围，不突破角色等级
	if actor.Role != "owner" && len(actor.Perms) > 0 {
		if mod := moduleForPath(r.Method, r.URL.Path); mod != "" && !actor.Perms[mod] {
			fail(w, 403, "module_forbidden", "当前账号未被授权「"+moduleLabel(mod)+"」，请联系所有者调整权限")
			return nil
		}
	}
	if actor.Via == "session" && actor.RequireTOTP && !actor.TOTPEnabled && !strings.HasPrefix(r.URL.Path, "/api/v1/auth/") {
		fail(w, 403, "totp_setup_required", "该账号已被要求开启两步验证，请先在右上角账号菜单完成绑定后再操作")
		return nil
	}
	if actor.Via == "session" && (actor.Role == "owner" || actor.Role == "admin") && !actor.TOTPEnabled {
		path := r.URL.Path
		// 团队成员（/users）不再强制两步验证，方便所有者随时调整权限；
		// 系统设置与 API 密钥仍要求开启 TOTP。
		sensitive := need == "settings" || strings.Contains(path, "/apikeys")
		if sensitive {
			fail(w, 403, "totp_setup_required", "为保障后台安全，请先在右上角账号菜单开启两步验证（TOTP）后再操作")
			return nil
		}
	}
	return actor
}

// clientLimit applies an IP based sliding-window limit. It writes a 429 response when denied.
func (s *Server) clientLimit(w http.ResponseWriter, r *http.Request, bucket string, limit int, window time.Duration) bool {
	key := bucket + "|" + clientIP(r)
	allowed, retry := s.rl.Allow(key, limit, window)
	if allowed {
		return true
	}
	w.Header().Set("Retry-After", itoa(retry))
	fail(w, 429, "rate_limited", "请求过于频繁，请稍后再试")
	return false
}

func itoa(v int) string {
	if v <= 0 {
		return "1"
	}
	var b [20]byte
	i := len(b)
	for v > 0 {
		i--
		b[i] = byte('0' + v%10)
		v /= 10
	}
	return string(b[i:])
}

func (s *Server) addLog(ctx context.Context, appID, action, cardKey, device, ip, detail, actor string) {
	if appID == "" {
		appID = "default"
	}
	if len(cardKey) > 64 {
		cardKey = cardKey[:64]
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO logs(ts,app_id,action,card_key,device,ip,detail,actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
		nowUnix(), appID, action, cardKey, device, ip, detail, actor)
}

// ---------- auth HTTP handlers ----------

func validateAdminPassword(username, pw string) string {
	if len(pw) < 10 {
		return "密码至少 10 位"
	}
	if len(pw) > 128 {
		return "密码过长（最多 128 位）"
	}
	low := strings.ToLower(strings.TrimSpace(pw))
	if low == strings.ToLower(strings.TrimSpace(username)) {
		return "密码不能与用户名相同"
	}
	hasLetter, hasDigit, hasSymbol := false, false, false
	for _, ch := range pw {
		switch {
		case ch >= '0' && ch <= '9':
			hasDigit = true
		case (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z'):
			hasLetter = true
		case ch > ' ' && ch < 127:
			hasSymbol = true
		}
	}
	classes := 0
	if hasLetter {
		classes++
	}
	if hasDigit {
		classes++
	}
	if hasSymbol {
		classes++
	}
	if classes < 2 {
		return "密码需包含字母、数字、符号中的至少两类"
	}
	weak := map[string]bool{
		"12345678": true, "123456789": true, "1234567890": true, "password": true, "password1": true,
		"password123": true, "admin123": true, "admin1234": true, "admin12345": true, "admin123456": true,
		"qwe12345": true, "qwe123456": true, "11111111": true, "88888888": true, "abc12345": true,
		"a1234567": true, "a12345678": true, "iloveyou": true, "woaini1314": true, "qizhi123456": true,
		"huhu123456": true, "admin888": true, "123123123": true,
	}
	if weak[low] {
		return "密码过于简单，请使用 10 位以上且包含字母、数字或符号的强密码"
	}
	return ""
}

// noteLoginBlocked records an audit log and raises a risk alert when an IP or
// account is locked after repeated admin login failures.
func (s *Server) noteLoginBlocked(ctx context.Context, ip, username string, recentCount, lockSec int) {
	if recentCount <= 0 {
		recentCount = loginFailLimit
	}
	lockText := fmt.Sprintf("%d 秒", lockSec)
	if lockSec >= 60 {
		lockText = fmt.Sprintf("%d 分钟", lockSec/60)
	}
	detail := fmt.Sprintf("账号 %s 短时间内登录失败 %d 次，已临时锁定 %s；来源 IP：%s", username, recentCount, lockText, ip)
	s.addLog(ctx, "default", "login_blocked", "", "", ip, detail, "")
	if !s.recentAlertExists(ctx, "admin_login_burst", "default", "ip", ip, nowUnix()-120) {
		s.createAlert(ctx, "default", "admin_login_burst", "danger", "后台登录遭暴力尝试", detail, "", "", ip, map[string]any{
			"username": username, "recent_failures": recentCount, "lock_seconds": lockSec,
		})
	}
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	ip := clientIP(r)
	if allowed, retry := s.rl.Allow("login_req|"+ip, 30, time.Minute); !allowed {
		w.Header().Set("Retry-After", itoa(retry))
		fail(w, 429, "rate_limited", "请求过于频繁，请稍后再试")
		return
	}
	m, err := readMap(r)
	if err != nil {
		fail(w, 400, "bad_request", "参数格式错误")
		return
	}
	username := strings.TrimSpace(m.Str("username"))
	password := m.Str("password")
	totp := strings.TrimSpace(m.Str("totp_code"))
	if username == "" {
		fail(w, 401, "bad_login", "用户名或密码错误")
		return
	}
	if blocked, retry := s.logins.Blocked(ip, username); blocked {
		if retry > 0 {
			w.Header().Set("Retry-After", itoa(retry))
		}
		fail(w, 429, "too_many_attempts", "尝试次数过多，请稍后再试")
		return
	}
	admin, err := s.findAdminByUsername(ctx, username)
	okCred := false
	if err == nil && !admin.Disabled {
		if verifyPasswordHash(password, admin.Salt, admin.PasswordHash, admin.Iters) {
			okCred = true
		} else if username == s.legacyUser && s.adminToken != "" && safeEqual(password, s.adminToken) {
			okCred = true
		}
	}
	if !okCred {
		triggered, lockSec, recentCount := s.logins.Fail(ip, username)
		s.addLog(ctx, "default", "login_fail", "", "", ip, "bad credentials for "+truncate(username, 30), "")
		s.recordLogin(ctx, username, false, ip, r.UserAgent(), "用户名或密码错误")
		if triggered {
			s.noteLoginBlocked(ctx, ip, username, recentCount, lockSec)
		}
		fail(w, 401, "bad_login", "用户名或密码错误")
		return
	}
	if !ipAllowed(admin.LoginIPAllow, ip) {
		s.logins.Fail(ip, username)
		s.addLog(ctx, "default", "login_fail", "", "", ip, "ip not allowed for "+truncate(username, 30), "")
		s.recordLogin(ctx, username, false, ip, r.UserAgent(), "IP 不在白名单（"+ip+"）")
		fail(w, 403, "ip_not_allowed", "当前 IP 不在该账号的登录白名单内，请联系所有者")
		return
	}
	if admin.TOTPEnabled {
		if totp == "" {
			s.recordLogin(ctx, username, false, ip, r.UserAgent(), "未输入两步验证码")
			fail(w, 401, "totp_required", "请输入两步验证码")
			return
		}
		if !verifyTOTP(admin.TOTPSecret, totp) {
			triggered, lockSec, recentCount := s.logins.Fail(ip, username)
			s.addLog(ctx, "default", "login_fail", "", "", ip, "bad totp for "+truncate(username, 30), "")
			s.recordLogin(ctx, username, false, ip, r.UserAgent(), "两步验证码不正确")
			if triggered {
				s.noteLoginBlocked(ctx, ip, username, recentCount, lockSec)
			}
			fail(w, 401, "totp_invalid", "两步验证码不正确")
			return
		}
	}
	s.logins.Reset(ip, username)
	now := nowUnix()
	token := randHex(24)
	expires := now + 7*86400
	s.cleanupSessions(ctx)
	_, err = s.db.Exec(ctx, `INSERT INTO sessions(token,username,admin_id,created_at,expires_at,ip,ua,last_seen_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
		ON CONFLICT (token) DO NOTHING`, token, username, admin.ID, now, expires, ip, truncate(r.UserAgent(), 200), now)
	if err != nil {
		fail(w, 500, "server_error", "登录失败，请稍后重试")
		return
	}
	// 单点登录：同一账号只允许一处在线，新登录会立即顶掉其他设备上的会话
	if kick, kerr := s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1 AND token<>$2`, username, token); kerr == nil && kick.RowsAffected() > 0 {
		s.addLog(ctx, "default", "login_kick", "", "", ip, "新登录使 "+username+" 的 "+itoa(int(kick.RowsAffected()))+" 个旧会话下线", username)
	}
	_, _ = s.db.Exec(ctx, `UPDATE admins SET last_login_at=$1 WHERE id=$2`, now, admin.ID)
	s.addLog(ctx, "default", "login", "", "", ip, "管理员登录", username)
	s.recordLogin(ctx, username, true, ip, r.UserAgent(), "登录成功")
	supportName := s.csEnsureSupportName(ctx, admin)
	customPerms := parseModuleList(admin.Perms)
	ok(w, map[string]any{
		"token": token, "username": username, "support_name": supportName, "support_enabled": admin.SupportEnabled, "expires_at": expires,
		"user": map[string]any{"id": admin.ID, "username": admin.Username, "role": admin.Role, "totp_enabled": admin.TOTPEnabled, "totp_required": admin.TOTPRequired, "support_name": supportName, "support_enabled": admin.SupportEnabled,
			"perms": s.effectiveModules(admin.Role, customPerms), "perms_custom": len(customPerms) > 0,
			"app_scope": parseAppScope(admin.Role, admin.AppScope)},
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	for _, tok := range requestTokens(r) {
		if tok == "" || (s.adminToken != "" && safeEqual(tok, s.adminToken)) {
			continue
		}
		_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE token=$1`, tok)
	}
	ok(w, nil)
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	user := map[string]any{"username": actor.Name, "role": actor.Role, "via": actor.Via, "totp_enabled": false, "support_name": "", "support_enabled": true}
	if a, err := s.findAdminByUsername(r.Context(), actor.Name); err == nil {
		customPerms := parseModuleList(a.Perms)
		user["id"] = a.ID
		user["username"] = a.Username
		user["role"] = a.Role
		user["totp_enabled"] = a.TOTPEnabled
		user["totp_required"] = a.TOTPRequired
		user["last_login_at"] = a.LastLoginAt
		user["support_name"] = s.csEnsureSupportName(r.Context(), a)
		user["support_enabled"] = a.SupportEnabled
		user["perms"] = s.effectiveModules(a.Role, customPerms)
		user["perms_custom"] = len(customPerms) > 0
		user["app_scope"] = parseAppScope(a.Role, a.AppScope)
	} else {
		user["support_name"] = s.csActorSupportName(r.Context(), actor)
		user["perms"] = s.effectiveModules(actor.Role, nil)
		user["perms_custom"] = false
		user["app_scope"] = actor.AppScope
	}
	ok(w, map[string]any{"user": user, "client_ip": clientIP(r), "server_time": nowUnix(), "app_version": appVersion})
}

func (s *Server) handlePassword(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	ctx := r.Context()
	m, err := readMap(r)
	if err != nil {
		fail(w, 400, "bad_request", "参数格式错误")
		return
	}
	oldPw := m.Str("old_password")
	newPw := m.Str("new_password")
	admin, err := s.findAdminByUsername(ctx, actor.Name)
	if err != nil {
		fail(w, 404, "not_found", "账号不存在")
		return
	}
	validOld := verifyPasswordHash(oldPw, admin.Salt, admin.PasswordHash, admin.Iters)
	if !validOld {
		fail(w, 400, "bad_password", "当前密码不正确")
		return
	}
	if msg := validateAdminPassword(actor.Name, newPw); msg != "" {
		fail(w, 400, "weak_password", msg)
		return
	}
	salt := randHex(16)
	hash := hashPassword(newPw, salt, pbkdf2Iters)
	if _, err := s.db.Exec(ctx, `UPDATE admins SET password_hash=$1,salt=$2,iters=$3 WHERE id=$4`, hash, salt, pbkdf2Iters, admin.ID); err != nil {
		fail(w, 500, "server_error", "修改失败，请稍后重试")
		return
	}
	_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, admin.Username)
	s.addLog(ctx, "default", "password_change", "", "", clientIP(r), "管理员修改密码", actor.Name)
	s.auditAdmin(ctx, admin.ID, admin.Username, actor.Name, "password", clientIP(r),
		map[string]any{"password": ""}, map[string]any{"password": "已修改"})
	ok(w, map[string]any{"message": "密码已修改，请重新登录"})
}

func (s *Server) handle2FASetup(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	ctx := r.Context()
	admin, err := s.findAdminByUsername(ctx, actor.Name)
	if err != nil {
		fail(w, 404, "not_found", "账号不存在")
		return
	}
	if admin.TOTPEnabled {
		fail(w, 400, "already_enabled", "已开启两步验证，请先关闭")
		return
	}
	secret := generateTOTPSecret()
	uri := otpauthURL("QizhiAuth", admin.Username, secret)
	png, err := qrcode.Encode(uri, qrcode.Medium, 220)
	if err != nil {
		fail(w, 500, "server_error", "二维码生成失败")
		return
	}
	if _, err := s.db.Exec(ctx, `UPDATE admins SET totp_secret=$1, totp_enabled=FALSE WHERE id=$2`, secret, admin.ID); err != nil {
		fail(w, 500, "server_error", "保存失败")
		return
	}
	ok(w, map[string]any{
		"secret":  secret,
		"otpauth": uri,
		"qr":      "data:image/png;base64," + base64.StdEncoding.EncodeToString(png),
	})
}

func (s *Server) handle2FAEnable(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	ctx := r.Context()
	m, _ := readMap(r)
	admin, err := s.findAdminByUsername(ctx, actor.Name)
	if err != nil {
		fail(w, 404, "not_found", "账号不存在")
		return
	}
	if admin.TOTPSecret == "" {
		fail(w, 400, "not_setup", "请先生成两步验证密钥")
		return
	}
	if !verifyTOTP(admin.TOTPSecret, m.Str("code")) {
		fail(w, 400, "bad_code", "验证码不正确")
		return
	}
	_, _ = s.db.Exec(ctx, `UPDATE admins SET totp_enabled=TRUE WHERE id=$1`, admin.ID)
	s.addLog(ctx, "default", "2fa_enable", "", "", clientIP(r), "开启两步验证", actor.Name)
	s.auditAdmin(ctx, admin.ID, admin.Username, actor.Name, "2fa_enable", clientIP(r),
		map[string]any{"totp_enabled": false}, map[string]any{"totp_enabled": true})
	ok(w, map[string]any{"message": "两步验证已开启"})
}

func (s *Server) handle2FADisable(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	ctx := r.Context()
	m, _ := readMap(r)
	admin, err := s.findAdminByUsername(ctx, actor.Name)
	if err != nil {
		fail(w, 404, "not_found", "账号不存在")
		return
	}
	pw := m.Str("password")
	if !verifyPasswordHash(pw, admin.Salt, admin.PasswordHash, admin.Iters) {
		fail(w, 400, "bad_password", "密码不正确")
		return
	}
	_, _ = s.db.Exec(ctx, `UPDATE admins SET totp_enabled=FALSE, totp_secret='' WHERE id=$1`, admin.ID)
	s.addLog(ctx, "default", "2fa_disable", "", "", clientIP(r), "关闭两步验证", actor.Name)
	s.auditAdmin(ctx, admin.ID, admin.Username, actor.Name, "2fa_disable", clientIP(r),
		map[string]any{"totp_enabled": true}, map[string]any{"totp_enabled": false})
	ok(w, map[string]any{"message": "两步验证已关闭"})
}

// ---------- users / RBAC ----------

var usernameRe = regexp.MustCompile(`^[a-zA-Z0-9_.-]{2,32}$`)

func validRole(role string) bool {
	return role == "owner" || role == "admin" || role == "operator" || role == "viewer"
}

// canAccessUsers 判断当前账号是否可以进入「团队成员」：所有者，或拥有 users 模块的成员。
func (s *Server) canAccessUsers(actor *Actor) bool {
	if actor.Role == "owner" {
		return true
	}
	return hasPerm(actor.Role, "read") && s.actorModuleSet(actor)["users"]
}

// actorModuleSet 返回当前账号实际可用的模块集合。
func (s *Server) actorModuleSet(actor *Actor) map[string]bool {
	set := map[string]bool{}
	for _, k := range s.effectiveModules(actor.Role, setKeys(actor.Perms)) {
		set[k] = true
	}
	return set
}

func setKeys(set map[string]bool) []string {
	keys := make([]string, 0, len(set))
	for k := range set {
		keys = append(keys, k)
	}
	return keys
}

// descendantIDs 返回某个成员的整棵下级子树（不含自己）。
func (s *Server) descendantIDs(ctx context.Context, rootID int64) []int64 {
	ids := []int64{}
	if rootID <= 0 {
		return ids
	}
	rows, err := s.db.Query(ctx, `WITH RECURSIVE t AS (
			SELECT id FROM admins WHERE parent_id=$1
			UNION ALL
			SELECT a.id FROM admins a JOIN t ON a.parent_id=t.id
		) SELECT id FROM t`, rootID)
	if err != nil {
		return ids
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

func containsID(ids []int64, id int64) bool {
	for _, v := range ids {
		if v == id {
			return true
		}
	}
	return false
}

func (s *Server) apiUsersList(w http.ResponseWriter, r *http.Request) {
	actor := s.authAdmin(w, r, "read")
	if actor == nil {
		return
	}
	if !s.canAccessUsers(actor) {
		fail(w, 403, "forbidden", "无权限管理团队成员")
		return
	}
	ctx := r.Context()
	rows, err := s.db.Query(ctx, `SELECT id,username,role,totp_enabled,disabled,last_login_at,created_at,COALESCE(perms,''),COALESCE(parent_id,0),COALESCE(sub_quota,0),COALESCE(app_scope,''),COALESCE(totp_required,FALSE),COALESCE(login_ip_allow,'') FROM admins ORDER BY id ASC`)
	if err != nil {
		fail(w, 500, "server_error", "查询失败")
		return
	}
	defer rows.Close()
	type row struct {
		id, last, created, parentID int64
		username, role, rawPerms    string
		rawApps, ipAllow            string
		totp, disabled, totpReq     bool
		quota                       int
	}
	all := []row{}
	for rows.Next() {
		var it row
		if err := rows.Scan(&it.id, &it.username, &it.role, &it.totp, &it.disabled, &it.last, &it.created, &it.rawPerms, &it.parentID, &it.quota, &it.rawApps, &it.totpReq, &it.ipAllow); err != nil {
			continue
		}
		all = append(all, it)
	}
	// 在线会话数（最近 5 分钟内有请求的有效会话），用于列表显示在线圆点
	online := map[string]int{}
	if orows, oerr := s.db.Query(ctx, `SELECT username, COUNT(*) FROM sessions WHERE expires_at>$1 AND COALESCE(NULLIF(last_seen_at,0),created_at)>$2 GROUP BY username`, nowUnix(), nowUnix()-onlineWindow); oerr == nil {
		defer orows.Close()
		for orows.Next() {
			var n string
			var c int
			if err := orows.Scan(&n, &c); err == nil {
				online[n] = c
			}
		}
	}
	children := map[int64]int{}
	names := map[int64]string{}
	for _, it := range all {
		names[it.id] = it.username
		if it.parentID > 0 {
			children[it.parentID]++
		}
	}
	visible := map[int64]bool{}
	if actor.Role == "owner" {
		for _, it := range all {
			visible[it.id] = true
		}
	} else {
		visible[actor.ID] = true
		for _, id := range s.descendantIDs(ctx, actor.ID) {
			visible[id] = true
		}
	}
	items := []map[string]any{}
	for _, it := range all {
		if !visible[it.id] {
			continue
		}
		customPerms := parseModuleList(it.rawPerms)
		items = append(items, map[string]any{"id": it.id, "username": it.username, "role": it.role, "totp_enabled": it.totp,
			"disabled": it.disabled, "last_login_at": it.last, "created_at": it.created,
			"perms": s.effectiveModules(it.role, customPerms), "perms_custom": len(customPerms) > 0,
			"parent_id": it.parentID, "parent_name": names[it.parentID], "sub_quota": it.quota, "child_count": children[it.id],
			"app_scope": parseAppScope(it.role, it.rawApps), "app_scope_custom": strings.TrimSpace(it.rawApps) != "",
			"totp_required": it.totpReq, "login_ip_allow": it.ipAllow, "online": online[it.username]})
	}
	myQuota := actor.SubQuota
	if actor.Role == "owner" {
		myQuota = -1 // -1 表示不限制
	}
	ok(w, map[string]any{"items": items, "modules": permModules, "role_defaults": roleDefaultModules, "all_modules": allModuleKeys(),
		"me": map[string]any{"id": actor.ID, "role": actor.Role, "sub_quota": myQuota, "quota_used": children[actor.ID],
			"perms": setKeys(s.actorModuleSet(actor)), "app_scope": actor.AppScope,
			"can_create": actor.Role == "owner" || children[actor.ID] < actor.SubQuota}})
}

func (s *Server) apiUsersSave(w http.ResponseWriter, r *http.Request) {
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
	isOwner := actor.Role == "owner"
	id := m.Int("id")
	username := strings.TrimSpace(m.Str("username"))
	role := strings.TrimSpace(m.Str("role"))
	password := m.Str("password")
	disabled := m.Bool("disabled")
	parentID := m.Int("parent_id")
	subQuota := int(m.Int("sub_quota"))
	totpRequired := m.Bool("totp_required")
	ipAllow := normalizeIPAllow(m.Str("login_ip_allow"))
	forceRelogin := m.Bool("force_relogin")
	if !validRole(role) {
		fail(w, 400, "bad_role", "角色不合法")
		return
	}
	if !isOwner {
		// 下级账号不能超过自己的角色等级
		if roleLevel(role) > roleLevel(actor.Role) {
			fail(w, 403, "role_escalation", "不能创建或修改为高于自己等级的角色")
			return
		}
		if subQuota < 0 {
			subQuota = 0
		}
		if subQuota > actor.SubQuota {
			fail(w, 400, "quota_limit", "下级的可开下级数量不能超过你自己的名额")
			return
		}
	}
	if subQuota < 0 {
		subQuota = 0
	}
	if subQuota > 20 {
		subQuota = 20
	}
	// 自定义模块权限：传空数组表示恢复为跟随角色默认；owner 恒为全量，不接受自定义
	permStr := moduleListString(m.Strings("perms"))
	if role == "owner" {
		permStr = ""
	}
	if !isOwner {
		// 下级的功能权限必须是自己的子集
		childPerms := parseModuleList(permStr)
		if len(childPerms) == 0 {
			childPerms = defaultModulesFor(role)
		}
		mine := s.actorModuleSet(actor)
		for _, k := range childPerms {
			if !mine[k] {
				fail(w, 403, "perm_escalation", "下级账号的功能权限不能超出你自己的权限（"+moduleLabel(k)+"）")
				return
			}
		}
	}
	// 可操作应用范围：传空数组表示全部应用；owner 恒为全部
	appScope := normalizeAppIDs(m.Strings("app_scope"))
	if role == "owner" {
		appScope = nil
	}
	appScopeStr := appScopeString(appScope)
	if !isOwner && len(actor.AppScope) > 0 && len(appScope) > 0 {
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
	now := nowUnix()
	if id == 0 {
		if !usernameRe.MatchString(username) {
			fail(w, 400, "bad_username", "用户名需为 2-32 位字母、数字、下划线或点")
			return
		}
		if msg := validateAdminPassword(username, password); msg != "" {
			fail(w, 400, "weak_password", msg)
			return
		}
		if !isOwner {
			// 非所有者只能在自身上开下级，且受名额限制
			parentID = actor.ID
			var used int64
			_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE parent_id=$1`, actor.ID).Scan(&used)
			if int(used) >= actor.SubQuota {
				fail(w, 403, "quota_exceeded", "你的下级账号名额已用完（"+itoa(int(used))+"/"+itoa(actor.SubQuota)+"）")
				return
			}
		} else if parentID > 0 {
			var pname string
			if err := s.db.QueryRow(ctx, `SELECT username FROM admins WHERE id=$1`, parentID).Scan(&pname); err != nil {
				fail(w, 400, "bad_parent", "指定的上级账号不存在")
				return
			}
		}
		if !isOwner {
			// 强制两步验证与登录 IP 白名单属于安全管控项，只有所有者可以设置
			totpRequired = false
			ipAllow = ""
		}
		salt := randHex(16)
		hash := hashPassword(password, salt, pbkdf2Iters)
		_, err := s.db.Exec(ctx, `INSERT INTO admins(username,password_hash,salt,iters,role,disabled,created_at,perms,parent_id,sub_quota,app_scope,totp_required,login_ip_allow) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
			username, hash, salt, pbkdf2Iters, role, disabled, now, permStr, parentID, subQuota, appScopeStr, totpRequired, ipAllow)
		if err != nil {
			fail(w, 409, "exists", "用户名已存在")
			return
		}
		var newID int64
		_ = s.db.QueryRow(ctx, `SELECT id FROM admins WHERE username=$1`, username).Scan(&newID)
		after := map[string]any{"username": username, "role": role, "disabled": disabled, "perms": permStr,
			"parent_id": parentID, "sub_quota": subQuota, "app_scope": appScopeStr,
			"totp_required": totpRequired, "login_ip_allow": ipAllow}
		s.auditAdmin(ctx, newID, username, actor.Name, "create", clientIP(r), nil, after)
		detail := "新增团队成员 " + username + " (" + role + ")"
		if parentID > 0 {
			detail += "，上级ID=" + itoa(int(parentID))
		}
		s.addLog(ctx, "default", "user_save", "", "", clientIP(r), detail, actor.Name)
		ok(w, map[string]any{"message": "成员已创建"})
		return
	}
	var targetName, targetRole, targetPerms, targetApps, targetIPAllow string
	var targetParent int64
	var targetTOTPReq, targetDisabled bool
	var targetQuota int
	err = s.db.QueryRow(ctx, `SELECT username,role,COALESCE(perms,''),COALESCE(parent_id,0),COALESCE(app_scope,''),COALESCE(totp_required,FALSE),COALESCE(login_ip_allow,''),disabled,COALESCE(sub_quota,0) FROM admins WHERE id=$1`, id).Scan(&targetName, &targetRole, &targetPerms, &targetParent, &targetApps, &targetTOTPReq, &targetIPAllow, &targetDisabled, &targetQuota)
	if err != nil {
		fail(w, 404, "not_found", "成员不存在")
		return
	}
	if !isOwner {
		// 只能管理自己的下级，且不能越级调整归属
		if !containsID(s.descendantIDs(ctx, actor.ID), id) {
			fail(w, 403, "forbidden", "只能管理自己的下级账号")
			return
		}
		if parentID > 0 && parentID != targetParent {
			fail(w, 403, "forbidden", "不能调整下级账号的上级归属")
			return
		}
		parentID = targetParent
	}
	// 强制两步验证与 IP 白名单仅所有者可调整，其他账号保持原值
	if !isOwner {
		totpRequired = targetTOTPReq
		ipAllow = targetIPAllow
	}
	if actor.Via == "session" && targetName == actor.Name {
		if role != targetRole || disabled {
			fail(w, 400, "self_edit", "不能修改自己的角色或停用自己")
			return
		}
		// 不允许修改自己的权限，避免把自己锁在门外
		permStr = targetPerms
		appScopeStr = targetApps
		parentID = targetParent
		totpRequired = targetTOTPReq
		ipAllow = targetIPAllow
	}
	// 防自锁：给本人或所有者设置登录 IP 白名单时，必须包含当前操作 IP，
	// 否则保存后该账号会立刻无法登录后台。
	if ipAllow != "" && (targetName == actor.Name || targetRole == "owner") && !ipAllowed(ipAllow, clientIP(r)) {
		fail(w, 400, "ip_lockout", "当前 IP（"+clientIP(r)+"）不在新的白名单内，保存后该账号将无法登录，请先把当前 IP 加入白名单")
		return
	}
	if targetRole == "owner" && (role != "owner" || disabled) {
		var owners int64
		_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE role='owner' AND disabled=FALSE`).Scan(&owners)
		if owners <= 1 {
			fail(w, 400, "last_owner", "至少需要保留一名可用的所有者")
			return
		}
	}
	if isOwner && parentID == id {
		fail(w, 400, "bad_parent", "不能把自己设置为自己的上级")
		return
	}
	if isOwner && parentID > 0 {
		if containsID(s.descendantIDs(ctx, id), parentID) {
			fail(w, 400, "bad_parent", "不能把自己的下级设置为上级")
			return
		}
	}
	if password != "" {
		if msg := validateAdminPassword(targetName, password); msg != "" {
			fail(w, 400, "weak_password", msg)
			return
		}
		salt := randHex(16)
		hash := hashPassword(password, salt, pbkdf2Iters)
		_, _ = s.db.Exec(ctx, `UPDATE admins SET role=$1,disabled=$2,password_hash=$3,salt=$4,iters=$5,perms=$6,parent_id=$7,sub_quota=$8,app_scope=$9,totp_required=$10,login_ip_allow=$11 WHERE id=$12`,
			role, disabled, hash, salt, pbkdf2Iters, permStr, parentID, subQuota, appScopeStr, totpRequired, ipAllow, id)
		_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, targetName)
	} else {
		_, _ = s.db.Exec(ctx, `UPDATE admins SET role=$1,disabled=$2,perms=$3,parent_id=$4,sub_quota=$5,app_scope=$6,totp_required=$7,login_ip_allow=$8 WHERE id=$9`,
			role, disabled, permStr, parentID, subQuota, appScopeStr, totpRequired, ipAllow, id)
		if disabled {
			_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, targetName)
		} else if forceRelogin && targetName != actor.Name {
			// 保存权限时可选强制该成员重新登录，使新权限立即生效
			_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, targetName)
		}
	}
	before := map[string]any{"role": targetRole, "disabled": targetDisabled, "perms": targetPerms,
		"parent_id": targetParent, "sub_quota": targetQuota, "app_scope": targetApps,
		"totp_required": targetTOTPReq, "login_ip_allow": targetIPAllow}
	after := map[string]any{"role": role, "disabled": disabled, "perms": permStr,
		"parent_id": parentID, "sub_quota": subQuota, "app_scope": appScopeStr,
		"totp_required": totpRequired, "login_ip_allow": ipAllow}
	if password != "" {
		after["password"] = "已重置"
	}
	s.auditAdmin(ctx, id, targetName, actor.Name, "update", clientIP(r), before, after)
	s.addLog(ctx, "default", "user_save", "", "", clientIP(r), "修改团队成员 "+targetName+" ("+role+")", actor.Name)
	ok(w, map[string]any{"message": "成员已更新"})
}

func (s *Server) apiUsersDelete(w http.ResponseWriter, r *http.Request) {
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
	if id <= 0 {
		id = queryInt(r, "id", 0)
	}
	var targetName, role string
	var parentID int64
	err := s.db.QueryRow(ctx, `SELECT username,role,COALESCE(parent_id,0) FROM admins WHERE id=$1`, id).Scan(&targetName, &role, &parentID)
	if err != nil {
		fail(w, 404, "not_found", "成员不存在")
		return
	}
	if targetName == actor.Name {
		fail(w, 400, "self_delete", "不能删除当前登录账号")
		return
	}
	if actor.Role != "owner" && !containsID(s.descendantIDs(ctx, actor.ID), id) {
		fail(w, 403, "forbidden", "只能删除自己的下级账号")
		return
	}
	if role == "owner" {
		var owners int64
		_ = s.db.QueryRow(ctx, `SELECT COUNT(*) FROM admins WHERE role='owner' AND disabled=FALSE`).Scan(&owners)
		if owners <= 1 {
			fail(w, 400, "last_owner", "至少需要保留一名可用的所有者")
			return
		}
	}
	snap := s.adminSnapshot(ctx, id)
	_, _ = s.db.Exec(ctx, `DELETE FROM admins WHERE id=$1`, id)
	_, _ = s.db.Exec(ctx, `DELETE FROM sessions WHERE username=$1`, targetName)
	// 其下级账号上移一层，避免变成孤儿
	_, _ = s.db.Exec(ctx, `UPDATE admins SET parent_id=$1 WHERE parent_id=$2`, parentID, id)
	s.auditAdmin(ctx, id, targetName, actor.Name, "delete", clientIP(r), snap, nil)
	s.addLog(ctx, "default", "user_delete", "", "", clientIP(r), "删除团队成员 "+targetName, actor.Name)
	ok(w, map[string]any{"message": "成员已删除"})
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

var errNotFound = errors.New("not found")

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
