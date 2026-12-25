import { reactive } from 'vue'
import { MODULES, defaultModules } from './perms'

export const auth = reactive({
  token: localStorage.getItem('qz_token') || '',
  user: JSON.parse(localStorage.getItem('qz_user') || 'null')
})

export function setAuth(token, user) {
  auth.token = token || ''
  auth.user = user || null
  if (token) localStorage.setItem('qz_token', token)
  else localStorage.removeItem('qz_token')
  if (user) localStorage.setItem('qz_user', JSON.stringify(user))
  else localStorage.removeItem('qz_user')
}

export function updateUser(user) {
  auth.user = { ...(auth.user || {}), ...user }
  localStorage.setItem('qz_user', JSON.stringify(auth.user))
}

export function clearAuth() {
  setAuth('', null)
}

const PERMS = {
  viewer: ['read'],
  operator: ['read', 'card', 'ops'],
  admin: ['read', 'card', 'ops', 'config'],
  owner: ['read', 'card', 'ops', 'config', 'user', 'settings']
}

// 角色等级：决定模块内部能操作到多深（只读 / 运营 / 配置 / 系统）
export function hasPerm(need) {
  const role = auth.user && auth.user.role
  if (!role) return false
  if (!need) return true
  return (PERMS[role] || []).includes(need)
}

// 当前账号可访问的功能模块（自定义优先，否则跟随角色默认）
export function userModules() {
  const u = auth.user
  if (!u || !u.role) return []
  if (u.role === 'owner') return MODULES.map((m) => m.key)
  if (Array.isArray(u.perms) && u.perms.length) return u.perms
  return defaultModules(u.role)
}

export function can(moduleKey) {
  if (!moduleKey || moduleKey === 'read') return !!auth.user
  return userModules().includes(moduleKey)
}

// 默认落地页：优先数据概览，否则跳到第一个有权限的页面
export function landingPath() {
  const mods = userModules()
  for (const m of MODULES) {
    if (mods.includes(m.key)) return m.to
  }
  return '/login'
}

export const ROLE_LABELS = { owner: '所有者', admin: '管理员', operator: '操作员', viewer: '只读' }
