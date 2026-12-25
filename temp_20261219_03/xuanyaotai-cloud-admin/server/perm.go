package main

import (
	"sort"
	"strings"
)

// permModule 描述一个可以在「团队成员」里单独开关的功能模块。
// 模块开关只负责“能看到/能调用哪些功能”，角色等级（read<ops<config<user<settings）仍决定
// 模块内部能执行到什么深度，二者取交集，所以自定义权限不会突破角色本身的能力上限。
type permModule struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Group string `json:"group"`
}

var permModules = []permModule{
	{Key: "dashboard", Label: "数据概览", Group: "运营总览"},
	{Key: "analytics", Label: "运营分析", Group: "运营总览"},
	{Key: "cards", Label: "卡密管理", Group: "授权管理"},
	{Key: "batches", Label: "批次记录", Group: "授权管理"},
	{Key: "plans", Label: "套餐管理", Group: "授权管理"},
	{Key: "apps", Label: "应用管理", Group: "授权管理"},
	{Key: "devices", Label: "设备管理", Group: "设备与审计"},
	{Key: "risk", Label: "风控中心", Group: "设备与审计"},
	{Key: "logs", Label: "操作日志", Group: "设备与审计"},
	{Key: "support", Label: "客服工作台", Group: "客户服务"},
	{Key: "support_kb", Label: "客服知识库", Group: "客户服务"},
	{Key: "support_staff", Label: "客服团队", Group: "客户服务"},
	{Key: "support_settings", Label: "客服设置", Group: "客户服务"},
	{Key: "announcements", Label: "公告管理", Group: "运营中心"},
	{Key: "releases", Label: "文件与更新", Group: "运营中心"},
	{Key: "commands", Label: "远程控制", Group: "运营中心"},
	{Key: "docs", Label: "对接文档", Group: "开放能力"},
	{Key: "apikeys", Label: "API 密钥", Group: "开放能力"},
	{Key: "webhooks", Label: "Webhook 事件", Group: "开放能力"},
	{Key: "users", Label: "团队成员", Group: "系统"},
	{Key: "settings", Label: "系统设置", Group: "系统"},
}

var permModuleByKey = func() map[string]permModule {
	m := make(map[string]permModule, len(permModules))
	for _, mod := range permModules {
		m[mod.Key] = mod
	}
	return m
}()

// 各角色默认拥有的模块（未自定义权限时生效）。
var roleDefaultModules = map[string][]string{
	"viewer": {"dashboard", "analytics", "batches", "logs", "docs", "releases"},
	"operator": {"dashboard", "analytics", "batches", "logs", "docs", "releases",
		"cards", "devices", "risk", "announcements", "commands", "support", "support_kb"},
	"admin": {"dashboard", "analytics", "batches", "logs", "docs", "releases",
		"cards", "devices", "risk", "announcements", "commands", "support", "support_kb",
		"plans", "apps", "apikeys", "webhooks", "support_staff", "support_settings"},
}

func allModuleKeys() []string {
	keys := make([]string, 0, len(permModules))
	for _, mod := range permModules {
		keys = append(keys, mod.Key)
	}
	return keys
}

// defaultModulesFor 返回角色默认模块；owner 恒为全部模块。
func defaultModulesFor(role string) []string {
	if role == "owner" {
		return allModuleKeys()
	}
	if keys, ok := roleDefaultModules[role]; ok {
		return append([]string{}, keys...)
	}
	return nil
}

// normalizeModules 过滤未知的模块名并去重，保持 permModules 中的顺序。
func normalizeModules(keys []string) []string {
	want := make(map[string]bool, len(keys))
	for _, k := range keys {
		if _, ok := permModuleByKey[k]; ok {
			want[k] = true
		}
	}
	out := make([]string, 0, len(want))
	for _, mod := range permModules {
		if want[mod.Key] {
			out = append(out, mod.Key)
		}
	}
	return out
}

// parseModuleList 解析数据库中逗号分隔的模块列表。
func parseModuleList(raw string) []string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	return normalizeModules(strings.Split(raw, ","))
}

func moduleListString(keys []string) string {
	return strings.Join(normalizeModules(keys), ",")
}

// effectiveModules 计算成员实际可访问的模块：自定义优先，否则跟随角色默认。
func (s *Server) effectiveModules(role string, custom []string) []string {
	if role == "owner" {
		return allModuleKeys()
	}
	if len(custom) > 0 {
		return normalizeModules(custom)
	}
	return defaultModulesFor(role)
}

func moduleLabel(key string) string {
	if mod, ok := permModuleByKey[key]; ok {
		return mod.Label
	}
	return key
}

// roleLevel 用于层级账号的越权判断：下级角色等级不能高于创建者。
func roleLevel(role string) int {
	switch role {
	case "owner":
		return 4
	case "admin":
		return 3
	case "operator":
		return 2
	case "viewer":
		return 1
	}
	return 0
}

type pathPermRule struct {
	Method string // 空表示不限方法
	Prefix string
	Module string
}

// 按前缀映射接口到模块；未命中的接口只走角色等级校验（例如各页面共用的应用/套餐列表）。
var pathPermRules = func() []pathPermRule {
	rules := []pathPermRule{
		{Prefix: "/api/v1/support/staff/options", Module: "support"},
		{Prefix: "/api/v1/support/staff", Module: "support_staff"},
		{Prefix: "/api/v1/support/kb", Module: "support_kb"},
		{Prefix: "/api/v1/support/settings", Module: "support_settings"},
		{Prefix: "/api/v1/support/test_llm", Module: "support_settings"},
		{Prefix: "/api/v1/support", Module: "support"},
		{Method: "POST", Prefix: "/api/v1/apps", Module: "apps"},
		{Method: "POST", Prefix: "/api/v1/plans", Module: "plans"},
		{Prefix: "/api/v1/cards", Module: "cards"},
		{Prefix: "/api/v1/batches", Module: "batches"},
		{Prefix: "/api/v1/devices/action", Module: ""},
		{Prefix: "/api/v1/devices", Module: "devices"},
		{Prefix: "/api/v1/risk", Module: "risk"},
		{Prefix: "/api/v1/logs", Module: "logs"},
		{Prefix: "/api/v1/overview", Module: "dashboard"},
		{Prefix: "/api/v1/system", Module: "dashboard"},
		{Prefix: "/api/v1/analytics", Module: "analytics"},
		{Prefix: "/api/v1/files", Module: "releases"},
		{Prefix: "/api/v1/releases", Module: "releases"},
		{Prefix: "/api/v1/hotfix", Module: "releases"},
		{Prefix: "/api/v1/downloads", Module: "releases"},
		{Prefix: "/api/v1/commands", Module: "commands"},
		{Prefix: "/api/v1/announcements", Module: "announcements"},
		{Prefix: "/api/v1/apikeys", Module: "apikeys"},
		{Prefix: "/api/v1/webhooks", Module: "webhooks"},
		{Prefix: "/api/v1/users", Module: "users"},
		{Prefix: "/api/v1/settings", Module: "settings"},
	}
	sort.SliceStable(rules, func(i, j int) bool { return len(rules[i].Prefix) > len(rules[j].Prefix) })
	return rules
}()

// moduleForPath 返回接口所属模块，空字符串表示不做模块限制。
func moduleForPath(method, path string) string {
	for _, rule := range pathPermRules {
		if rule.Method != "" && !strings.EqualFold(rule.Method, method) {
			continue
		}
		if path == rule.Prefix || strings.HasPrefix(path, rule.Prefix+"/") {
			return rule.Module
		}
	}
	return ""
}
