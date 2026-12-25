// 功能模块权限清单：与后端 server/perm.go 中的 permModules 保持一致。
// 团队成员可以为每个账号单独开关这些模块，未自定义时跟随角色默认。
export const MODULES = [
  { key: 'dashboard', label: '数据概览', group: '运营总览', to: '/dashboard' },
  { key: 'analytics', label: '运营分析', group: '运营总览', to: '/analytics' },
  { key: 'cards', label: '卡密管理', group: '授权管理', to: '/cards' },
  { key: 'batches', label: '批次记录', group: '授权管理', to: '/batches' },
  { key: 'plans', label: '套餐管理', group: '授权管理', to: '/plans' },
  { key: 'apps', label: '应用管理', group: '授权管理', to: '/apps' },
  { key: 'devices', label: '设备管理', group: '设备与审计', to: '/devices' },
  { key: 'risk', label: '风控中心', group: '设备与审计', to: '/risk' },
  { key: 'logs', label: '操作日志', group: '设备与审计', to: '/logs' },
  { key: 'support', label: '客服工作台', group: '客户服务', to: '/support' },
  { key: 'support_kb', label: '客服知识库', group: '客户服务', to: '/support-kb' },
  { key: 'support_staff', label: '客服团队', group: '客户服务', to: '/support-staff' },
  { key: 'support_settings', label: '客服设置', group: '客户服务', to: '/support-settings' },
  { key: 'announcements', label: '公告管理', group: '运营中心', to: '/announcements' },
  { key: 'releases', label: '文件与更新', group: '运营中心', to: '/releases' },
  { key: 'commands', label: '远程控制', group: '运营中心', to: '/commands' },
  { key: 'docs', label: '对接文档', group: '开放能力', to: '/docs' },
  { key: 'apikeys', label: 'API 密钥', group: '开放能力', to: '/apikeys' },
  { key: 'webhooks', label: 'Webhook 事件', group: '开放能力', to: '/webhooks' },
  { key: 'users', label: '团队成员', group: '系统', to: '/users' },
  { key: 'settings', label: '系统设置', group: '系统', to: '/settings' }
]

export const ROLE_LEVELS = { viewer: 1, operator: 2, admin: 3, owner: 4 }

export const ROLE_DEFAULTS = {
  viewer: ['dashboard', 'analytics', 'batches', 'logs', 'docs', 'releases'],
  operator: [
    'dashboard', 'analytics', 'batches', 'logs', 'docs', 'releases',
    'cards', 'devices', 'risk', 'announcements', 'commands', 'support', 'support_kb'
  ],
  admin: [
    'dashboard', 'analytics', 'batches', 'logs', 'docs', 'releases',
    'cards', 'devices', 'risk', 'announcements', 'commands', 'support', 'support_kb',
    'plans', 'apps', 'apikeys', 'webhooks', 'support_staff', 'support_settings'
  ]
}

export const ALL_KEYS = MODULES.map((m) => m.key)

export function defaultModules(role) {
  if (role === 'owner') return [...ALL_KEYS]
  return [...(ROLE_DEFAULTS[role] || [])]
}

export function moduleLabel(key) {
  const m = MODULES.find((x) => x.key === key)
  return m ? m.label : key
}

// 按分组整理模块，便于在弹窗里渲染开关矩阵
export function moduleGroups() {
  const groups = []
  for (const m of MODULES) {
    let g = groups.find((x) => x.label === m.group)
    if (!g) {
      g = { label: m.group, items: [] }
      groups.push(g)
    }
    g.items.push(m)
  }
  return groups
}
