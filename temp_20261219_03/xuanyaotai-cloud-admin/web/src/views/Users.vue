<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import { get, post } from '../api'
import { auth, ROLE_LABELS } from '../store'
import { toast, confirmDialog } from '../ui'
import { fmtTS } from '../utils'
import { moduleGroups, defaultModules, moduleLabel, ROLE_LEVELS } from '../perms'

const items = ref([])
const apps = ref([])
const templates = ref([])
const loading = ref(false)
const busy = ref(false)
const err = ref('')
const me = ref({})
const tab = ref('members') // members | perf
const view = ref('tree') // tree | flat
const q = ref('')
const collapsed = ref([])
const selected = ref([])
const perf = ref({ items: [], totals: {}, range_label: '今天' })
const perfLoading = ref(false)
const perfLoaded = ref(false)
const perfRange = ref('today')
const perfAppId = ref('')
// 成员筛选与分页（树形且未筛选时分页不生效，避免层级被截断）
const fRole = ref('')
const fStatus = ref('')
const fOnline = ref(false)
const page = ref(1)
const pageSize = 20
const moreOpenId = ref(0)
const clientIp = ref('')
const isNarrow = ref(typeof window !== 'undefined' && window.innerWidth < 760)
// 编辑弹窗分组折叠
const secOpen = reactive({ base: true, perm: false, sec: false })

const modalOpen = ref(false)
const form = reactive({
  id: 0, username: '', password: '', role: 'operator', disabled: false,
  permsCustom: false, perms: [], parentId: 0, subQuota: 0, appScopeOn: false, appScope: [],
  totpRequired: false, ipAllow: '', forceRelogin: false, templateKey: ''
})

// 交接
const handoverOpen = ref(false)
const handoverForm = reactive({ fromId: 0, fromName: '', toId: 0, disableFrom: false })
const handoverPreview = ref(null)
const handoverLoading = ref(false)

// 批量
const batchOpen = ref(false)
const batchForm = reactive({ action: 'disable', appScope: [], subQuota: 0, template: '', parentId: 0 })
const batchBusy = ref(false)

// 模板管理
const tplOpen = ref(false)
const tplBusy = ref(false)
const tplForm = reactive({ items: [] })

// 变更记录 / 登录历史抽屉
const auditOpen = ref(false)
const auditTarget = ref(null)
const auditTab = ref('changes')
const auditItems = ref([])
const loginItems = ref([])
const auditLoading = ref(false)
const auditHasMore = ref(false)

// 会话抽屉
const sessOpen = ref(false)
const sessTarget = ref(null)
const sessItems = ref([])
const sessLoading = ref(false)
const kickBusy = ref(false)

const groups = moduleGroups()
const allModules = computed(() => groups.reduce((acc, g) => acc.concat(g.items), []))

const roleDesc = {
  owner: '完全权限：成员管理、系统设置与全部运营能力',
  admin: '可管理应用、套餐、Webhook、API 密钥及所有运营操作',
  operator: '可管理卡密、设备、公告与远程指令，不可修改系统配置',
  viewer: '仅可查看数据与日志'
}
const editingSelf = computed(() => form.id && auth.user && form.id === auth.user.id)
const isOwner = computed(() => (me.value.role || auth.user?.role) === 'owner')
const ownModules = computed(() => (isOwner.value ? null : (me.value.perms || [])))
const quotaLeft = computed(() => Number(me.value.sub_quota || 0) - Number(me.value.quota_used || 0))
const permSummary = (u) => {
  if (u.role === 'owner') return '全部模块'
  const n = (u.perms || []).length
  return (u.perms_custom ? '自定义 ' : '跟随角色 ') + n + ' 项'
}
const subSummary = (u) => {
  if (u.role === 'owner') return '不限'
  return (u.child_count || 0) + ' / ' + (u.sub_quota || 0)
}
// 所有者可以把成员的上级设为任意人（自己除外）
const parentOptions = computed(() => items.value.filter((u) => u.id !== form.id && u.role !== 'viewer'))
const roleOptions = computed(() => {
  if (isOwner.value) return ['owner', 'admin', 'operator', 'viewer']
  const lv = ROLE_LEVELS[me.value.role] || 0
  return ['admin', 'operator', 'viewer'].filter((r) => ROLE_LEVELS[r] <= lv)
})
const templateRoles = computed(() => roleOptions.value.filter((r) => r !== 'owner'))
// 可套用的模板：非所有者只能看到不高于自己等级的模板
const usableTemplates = computed(() => {
  if (isOwner.value) return templates.value
  const lv = ROLE_LEVELS[me.value.role] || 0
  return templates.value.filter((t) => (ROLE_LEVELS[t.role] || 0) <= lv)
})
const handoverTargets = computed(() => items.value.filter((u) => u.id !== handoverForm.fromId))

// ---------- 树形 / 搜索 ----------
const byParent = computed(() => {
  const map = new Map()
  for (const u of items.value) {
    const p = u.parent_id || 0
    if (!map.has(p)) map.set(p, [])
    map.get(p).push(u)
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => (ROLE_LEVELS[b.role] || 0) - (ROLE_LEVELS[a.role] || 0) || a.username.localeCompare(b.username))
  }
  return map
})
const hasChildren = (u) => (byParent.value.get(u.id) || []).length > 0
function toggleCollapse(id) {
  const i = collapsed.value.indexOf(id)
  if (i >= 0) collapsed.value.splice(i, 1)
  else collapsed.value.push(id)
}
const rows = computed(() => {
  const kw = q.value.trim().toLowerCase()
  if (kw) {
    return items.value
      .filter((u) => u.username.toLowerCase().includes(kw) || (u.parent_name || '').toLowerCase().includes(kw) || (ROLE_LABELS[u.role] || '').includes(kw))
      .map((u) => ({ ...u, depth: 0 }))
  }
  if (view.value === 'flat') return items.value.map((u) => ({ ...u, depth: 0 }))
  const ids = new Set(items.value.map((u) => u.id))
  const out = []
  const walk = (pid, depth) => {
    for (const u of byParent.value.get(pid) || []) {
      out.push({ ...u, depth })
      if (!collapsed.value.includes(u.id)) walk(u.id, depth + 1)
    }
  }
  walk(0, 0)
  // 上级不可见的成员单独作为根节点展示，并继续展开它的下级，避免漏人
  for (const u of items.value) {
    if ((u.parent_id || 0) > 0 && !ids.has(u.parent_id)) {
      out.push({ ...u, depth: 0 })
      if (!collapsed.value.includes(u.id)) walk(u.id, 1)
    }
  }
  return out
})
// 角色 / 状态 / 在线筛选
const filteredRows = computed(() => {
  let list = rows.value
  if (fRole.value) list = list.filter((u) => u.role === fRole.value)
  if (fStatus.value === 'active') list = list.filter((u) => !u.disabled)
  else if (fStatus.value === 'disabled') list = list.filter((u) => u.disabled)
  if (fOnline.value) list = list.filter((u) => u.online > 0)
  return list
})
// 树形且无筛选时不分页，保证层级完整；平铺 / 搜索 / 筛选后按页展示
const noPaging = computed(() => view.value === 'tree' && !q.value.trim() && !fRole.value && !fStatus.value && !fOnline.value)
const paged = computed(() => {
  if (noPaging.value) return filteredRows.value
  const start = (page.value - 1) * pageSize
  return filteredRows.value.slice(start, start + pageSize)
})
const totalPages = computed(() => Math.max(1, Math.ceil(filteredRows.value.length / pageSize)))
const indentPx = (depth) => (isNarrow.value ? 10 : 18) * (depth || 0) + 'px'
watch([q, fRole, fStatus, fOnline, view], () => { page.value = 1 })
const allChecked = computed(() => paged.value.length > 0 && paged.value.every((u) => selected.value.includes(u.id)))
function toggleAll() {
  if (allChecked.value) selected.value = []
  else selected.value = paged.value.map((u) => u.id)
}
function toggleSelect(id) {
  const i = selected.value.indexOf(id)
  if (i >= 0) selected.value.splice(i, 1)
  else selected.value.push(id)
}

const appNames = (u) => {
  const scope = u.app_scope || []
  if (!scope.length) return '全部应用'
  const names = scope.map((id) => (apps.value.find((a) => a.app_id === id) || {}).name || id)
  return names.length > 2 ? names.length + ' 个应用' : names.join('、')
}
const appName = (id) => (apps.value.find((a) => a.app_id === id) || {}).name || id

async function load(quiet = false) {
  if (!quiet) loading.value = true
  try {
    const d = await get('/users')
    items.value = d.items || []
    me.value = d.me || {}
    if (!apps.value.length) {
      try {
        const ap = await get('/apps')
        apps.value = ap.items || []
      } catch (e) { /* 无应用权限时忽略 */ }
    }
    if (!clientIp.value) {
      try {
        const mm = await get('/auth/me')
        clientIp.value = mm.client_ip || ''
      } catch (e) { /* 忽略 */ }
    }
  } catch (e) {
    if (!quiet) toast(e.message, 'error')
  } finally {
    if (!quiet) loading.value = false
  }
}
async function loadTemplates() {
  try {
    const d = await get('/users/templates')
    templates.value = d.items || []
  } catch (e) { /* 无权限时忽略 */ }
}
async function switchTab(t) {
  tab.value = t
  if (t === 'perf' && !perfLoaded.value) await loadPerf()
}
async function loadPerf() {
  perfLoading.value = true
  try {
    const d = await get('/users/performance', { range: perfRange.value, app_id: perfAppId.value })
    perf.value = { items: d.items || [], totals: d.totals || {}, range_label: d.range_label || '今天' }
    perfLoaded.value = true
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    perfLoading.value = false
  }
}
// 业绩导出 CSV：直接把当前筛选结果导出，便于线下核对
function exportPerf() {
  if (!perf.value.items.length) {
    toast('当前没有可导出的业绩数据', 'error')
    return
  }
  const label = perf.value.range_label || '今天'
  const head = ['排名', '成员', '角色', '上级', '发卡数', '已激活', '激活率(%)', label + '新增', label + '激活', '批次', '批次卡密', '活跃设备', '下级', '在线', '最近登录']
  const rows = perf.value.items.map((p, i) => [
    i + 1, p.username, ROLE_LABELS[p.role] || p.role, p.parent_name || '', p.cards, p.used,
    Number(p.active_rate || 0).toFixed(1), p.today, p.today_act, p.batches, p.batch_cards,
    p.devices, p.children, p.online > 0 ? '在线' : '离线', p.last_login_at ? fmtTS(p.last_login_at) : ''
  ])
  const csv = '\ufeff' + [head, ...rows]
    .map((r) => r.map((v) => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"').join(','))
    .join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = '成员业绩_' + label + '.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
watch([perfRange, perfAppId], () => { if (perfLoaded.value) loadPerf() })

// ---------- 新增 / 编辑 ----------
function openCreate() {
  if (me.value.can_create === false) {
    toast('你的下级账号名额已用完，请联系上级调整', 'error')
    return
  }
  Object.assign(form, {
    id: 0, username: '', password: '', role: 'operator', disabled: false,
    permsCustom: !isOwner.value, perms: isOwner.value ? defaultModules('operator') : [...(me.value.perms || [])],
    parentId: isOwner.value ? 0 : (me.value.id || 0), subQuota: 0, appScopeOn: false, appScope: [],
    totpRequired: false, ipAllow: '', forceRelogin: false, templateKey: ''
  })
  err.value = ''
  secOpen.base = true
  secOpen.perm = false
  secOpen.sec = false
  modalOpen.value = true
}
function openEdit(u) {
  Object.assign(form, {
    id: u.id, username: u.username, password: '', role: u.role, disabled: u.disabled,
    permsCustom: !!u.perms_custom, perms: [...(u.perms || defaultModules(u.role))],
    parentId: u.parent_id || 0, subQuota: u.sub_quota || 0,
    appScopeOn: (u.app_scope || []).length > 0, appScope: [...(u.app_scope || [])],
    totpRequired: !!u.totp_required, ipAllow: u.login_ip_allow || '', forceRelogin: false, templateKey: ''
  })
  err.value = ''
  secOpen.base = true
  secOpen.perm = false
  secOpen.sec = false
  modalOpen.value = true
}
function applyTemplate(key) {
  const t = templates.value.find((x) => x.key === key)
  if (!t) return
  form.role = t.role
  form.permsCustom = true
  form.perms = [...(t.perms || [])]
  const scope = t.app_scope || []
  form.appScopeOn = scope.length > 0
  form.appScope = [...scope]
  toast('已套用模板「' + t.name + '」', 'info')
}
// 角色变化时，若未开启自定义权限则同步为该角色的默认权限
watch(
  () => form.role,
  (role) => {
    if (!form.permsCustom || role === 'owner') form.perms = defaultModules(role)
  }
)
watch(
  () => form.permsCustom,
  (on) => {
    if (on && !form.perms.length) form.perms = defaultModules(form.role)
  }
)
// 一键把当前 IP 加入白名单，避免把自己锁在门外
function addMyIp() {
  if (!clientIp.value) return
  const list = (form.ipAllow || '').split(/[,，\s;]+/).filter(Boolean)
  if (!list.includes(clientIp.value)) list.push(clientIp.value)
  form.ipAllow = list.join(', ')
}
async function save() {
  err.value = ''
  if (!form.id && !/^[a-zA-Z0-9_.-]{2,32}$/.test(form.username.trim())) {
    err.value = '用户名需为 2-32 位字母、数字、下划线或点'
    return
  }
  if (!form.id && form.password.length < 10) {
    err.value = '初始密码至少 10 位，且不能过于简单'
    return
  }
  if (form.password && form.password.length < 10) {
    err.value = '密码至少 10 位，且不能过于简单'
    return
  }
  if (form.permsCustom && form.role !== 'owner' && !form.perms.length) {
    err.value = '自定义权限至少需要勾选一个功能模块，否则请直接停用账号'
    return
  }
  if (form.subQuota < 0 || form.subQuota > 20) {
    err.value = '可开下级数量需在 0~20 之间'
    return
  }
  if (form.appScopeOn && !form.appScope.length) {
    err.value = '开启应用范围后至少选择一个应用'
    return
  }
  if (form.ipAllow && clientIp.value && (form.id === (auth.user && auth.user.id) || form.role === 'owner')) {
    const list = form.ipAllow.split(/[,，\s;]+/).filter(Boolean)
    if (!list.includes(clientIp.value)) {
      err.value = '当前 IP（' + clientIp.value + '）不在白名单内，保存后该账号将无法登录，请先点「加入当前 IP」'
      return
    }
  }
  busy.value = true
  try {
    await post('/users/save', {
      id: form.id || 0,
      username: form.username.trim(),
      password: form.password,
      role: form.role,
      disabled: form.disabled,
      perms: form.permsCustom && form.role !== 'owner' ? form.perms : [],
      parent_id: isOwner.value ? Number(form.parentId || 0) : 0,
      sub_quota: Number(form.subQuota || 0),
      app_scope: form.appScopeOn ? form.appScope : [],
      totp_required: !!form.totpRequired,
      login_ip_allow: form.ipAllow || '',
      force_relogin: !!form.forceRelogin
    })
    toast(form.id ? '成员已更新' : '成员已创建')
    modalOpen.value = false
    load()
    if (form.id && form.forceRelogin) toast('已强制该成员重新登录', 'info')
  } catch (e) {
    err.value = e.message
  } finally {
    busy.value = false
  }
}
async function remove(u) {
  const ok = await confirmDialog({
    title: '删除成员',
    message: `确定删除成员「${u.username}」吗？该成员将立即无法登录。\n建议先做「交接」，把他名下的卡密与批次转移给他人，否则历史数据会失去归属。`,
    okText: '仍要删除',
    danger: true
  })
  if (!ok) return
  try {
    await post('/users/delete', { id: u.id })
    toast('成员已删除')
    load()
  } catch (e) {
    toast(e.message, 'error')
  }
}

// ---------- 交接 ----------
async function openHandover(u) {
  handoverForm.fromId = u.id
  handoverForm.fromName = u.username
  handoverForm.toId = 0
  handoverForm.disableFrom = false
  handoverPreview.value = null
  handoverOpen.value = true
  handoverLoading.value = true
  try {
    handoverPreview.value = await get('/users/handover_preview', { from_id: u.id })
  } catch (e) {
    handoverPreview.value = null
  } finally {
    handoverLoading.value = false
  }
}
async function doHandover() {
  if (!handoverForm.toId) {
    toast('请选择接收成员', 'error')
    return
  }
  const to = items.value.find((x) => x.id === handoverForm.toId)
  const pv = handoverPreview.value || {}
  const extra = handoverForm.disableFrom ? '\n同时会停用「' + handoverForm.fromName + '」并踢下线。' : ''
  const ok = await confirmDialog({
    title: '确认离职交接',
    message: `将把「${handoverForm.fromName}」名下 ${pv.cards ?? 0} 张卡密、${pv.batches ?? 0} 个批次转移给「${to ? to.username : ''}」，此操作不可撤销。${extra}`,
    okText: '确认交接',
    danger: true
  })
  if (!ok) return
  busy.value = true
  try {
    const d = await post('/users/handover', {
      from_id: handoverForm.fromId,
      to_id: handoverForm.toId,
      disable_from: !!handoverForm.disableFrom
    })
    toast(d.message || '交接完成')
    handoverOpen.value = false
    load()
    perfLoaded.value = false
    if (tab.value === 'perf') loadPerf()
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    busy.value = false
  }
}

// ---------- 批量 ----------
const batchText = { disable: '批量停用账号', enable: '批量启用账号', app_scope: '批量设置应用范围', sub_quota: '批量设置下级名额', template: '批量套用权限模板', parent: '批量调整上级归属' }
function openBatch(action) {
  batchForm.action = action
  batchForm.appScope = []
  batchForm.subQuota = 0
  batchForm.template = ''
  batchForm.parentId = 0
  batchOpen.value = true
}
async function doBatch() {
  if (batchForm.action === 'app_scope' && !batchForm.appScope.length) {
    toast('开启应用范围后至少选择一个应用', 'error')
    return
  }
  if (batchForm.action === 'template' && !batchForm.template) {
    toast('请选择要套用的权限模板', 'error')
    return
  }
  // 批量操作影响面大，统一二次确认
  const ok = await confirmDialog({
    title: '确认批量操作',
    message: `将对已选中的 ${selected.value.length} 个成员执行「${batchText[batchForm.action] || batchForm.action}」，无权限或受保护的账号会自动跳过。确定继续吗？`,
    okText: '确认执行',
    danger: batchForm.action === 'disable' || batchForm.action === 'template'
  })
  if (!ok) return
  batchBusy.value = true
  try {
    const d = await post('/users/batch', {
      ids: selected.value,
      action: batchForm.action,
      app_scope: batchForm.appScope,
      sub_quota: Number(batchForm.subQuota || 0),
      template: batchForm.template,
      parent_id: Number(batchForm.parentId || 0)
    })
    toast(d.message || '批量操作完成')
    batchOpen.value = false
    selected.value = []
    load()
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    batchBusy.value = false
  }
}

// ---------- 变更记录 / 登录历史 ----------
const actionLabels = {
  create: '新增成员', update: '修改权限', delete: '删除成员', handover: '离职交接', kick: '强制下线',
  password: '修改密码', '2fa_enable': '开启两步验证', '2fa_disable': '关闭两步验证', templates: '权限模板变更',
  batch_disable: '批量停用', batch_enable: '批量启用', batch_app_scope: '批量改应用范围',
  batch_sub_quota: '批量改下级名额', batch_template: '批量套用模板', batch_parent: '批量调整上级'
}
const actionLabel = (a) => actionLabels[a] || a
async function openAudit(u) {
  auditTarget.value = u
  auditTab.value = 'changes'
  auditItems.value = []
  loginItems.value = []
  auditHasMore.value = false
  auditOpen.value = true
  auditLoading.value = true
  try {
    const d = await get('/users/audit', { id: u.id })
    auditItems.value = d.items || []
    auditHasMore.value = !!d.has_more
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    auditLoading.value = false
  }
}
// 变更记录分页：按 before_id 游标向前翻，避免一次拉取过多
async function loadMoreAudit() {
  if (!auditTarget.value || !auditItems.value.length) return
  auditLoading.value = true
  try {
    const last = auditItems.value[auditItems.value.length - 1]
    const d = await get('/users/audit', { id: auditTarget.value.id, before_id: last.id })
    const more = d.items || []
    auditItems.value = auditItems.value.concat(more)
    auditHasMore.value = !!d.has_more
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    auditLoading.value = false
  }
}
async function loadLogins() {
  if (!auditTarget.value) return
  auditLoading.value = true
  try {
    const d = await get('/users/logins', { id: auditTarget.value.id })
    loginItems.value = d.items || []
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    auditLoading.value = false
  }
}
function switchAuditTab(t) {
  auditTab.value = t
  if (t === 'logins' && !loginItems.value.length) loadLogins()
}
// 把审计里的机器值翻译成可读文本
function displayAudit(field, value) {
  if (value === '' || value === undefined || value === null) return ''
  if (field === 'perms') {
    return String(value).split(',').filter(Boolean).map(moduleLabel).join('、')
  }
  if (field === 'app_scope') {
    return String(value).split(',').filter(Boolean).map(appName).join('、')
  }
  if (field === 'role') return ROLE_LABELS[value] || value
  if (field === 'parent_id') {
    if (String(value) === '0') return '直属于所有者'
    const p = items.value.find((x) => String(x.id) === String(value))
    return p ? p.username : '#' + value
  }
  return String(value)
}

// ---------- 会话 ----------
async function openSessions(u) {
  sessTarget.value = u
  sessItems.value = []
  sessOpen.value = true
  sessLoading.value = true
  try {
    const d = await get('/users/sessions', { id: u.id })
    sessItems.value = d.items || []
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    sessLoading.value = false
  }
}
async function kick() {
  const ok = await confirmDialog({ title: '强制下线', message: `确定把「${sessTarget.value?.username}」的所有在线会话强制下线吗？`, okText: '强制下线', danger: true })
  if (!ok) return
  kickBusy.value = true
  try {
    await post('/users/kick', { id: sessTarget.value.id })
    toast('已强制下线')
    sessOpen.value = false
    load()
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    kickBusy.value = false
  }
}

// ---------- 权限模板 ----------
async function openTemplates() {
  if (!templates.value.length) await loadTemplates()
  tplForm.items = templates.value.map((t) => ({ key: t.key, name: t.name, role: t.role, desc: t.desc || '', perms: [...(t.perms || [])], app_scope: [...(t.app_scope || [])] }))
  tplOpen.value = true
}
function addTpl() {
  tplForm.items.push({ key: 'tpl' + Date.now(), name: '新模板', role: 'operator', desc: '', perms: [], app_scope: [] })
}
// 恢复系统默认模板（不直接保存，仍需点击保存生效）
async function restoreDefaultTemplates() {
  const ok = await confirmDialog({
    title: '恢复默认模板',
    message: '将把模板列表恢复为系统内置的 5 个默认模板，当前自定义模板会被覆盖。恢复后仍需点击「保存模板」才会生效。',
    okText: '恢复默认',
    danger: true
  })
  if (!ok) return
  try {
    const d = await get('/users/templates', { defaults: '1' })
    tplForm.items = (d.items || []).map((t) => ({ key: t.key, name: t.name, role: t.role, desc: t.desc || '', perms: [...(t.perms || [])], app_scope: [...(t.app_scope || [])] }))
    toast('已载入默认模板，请确认后保存', 'info')
  } catch (e) {
    toast(e.message, 'error')
  }
}
async function saveTemplates() {
  for (const t of tplForm.items) {
    if (!t.name.trim()) {
      toast('模板名称不能为空', 'error')
      return
    }
  }
  tplBusy.value = true
  try {
    const d = await post('/users/templates/save', { items: tplForm.items })
    templates.value = d.items || tplForm.items
    toast('权限模板已保存')
    tplOpen.value = false
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    tplBusy.value = false
  }
}

function toggleMore(id) {
  moreOpenId.value = moreOpenId.value === id ? 0 : id
}
// Esc 依次关闭抽屉 / 弹窗
function onKeydown(e) {
  if (e.key !== 'Escape') return
  if (auditOpen.value) auditOpen.value = false
  else if (sessOpen.value) sessOpen.value = false
  else if (moreOpenId.value) moreOpenId.value = 0
  else if (modalOpen.value) modalOpen.value = false
  else if (handoverOpen.value) handoverOpen.value = false
  else if (batchOpen.value) batchOpen.value = false
  else if (tplOpen.value) tplOpen.value = false
}
function onResize() {
  isNarrow.value = window.innerWidth < 760
}
// 在线状态 30 秒静默轮询，避免面板长时间停留后在线状态过期
let pollTimer = 0
onMounted(() => {
  load()
  loadTemplates()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
  pollTimer = window.setInterval(() => {
    if (document.hidden) return
    if (tab.value !== 'members') return
    if (modalOpen.value || handoverOpen.value || batchOpen.value || tplOpen.value || auditOpen.value || sessOpen.value) return
    load(true)
  }, 30000)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
  if (pollTimer) window.clearInterval(pollTimer)
})
</script>

<template>
  <div>
    <div class="card" style="margin-bottom:16px">
      <div class="card-head">
        <div>
          <div class="card-title"><span class="bar-accent"></span>团队成员与角色</div>
          <div class="card-sub">角色决定操作深度，功能权限开关决定可访问的模块；上级可给下级设置「可开下级数量」，下级只能在自己的权限范围内开号</div>
        </div>
        <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
          <span v-if="!isOwner" class="badge" :class="me.can_create === false ? 'bad' : 'muted'">
            下级名额 {{ me.quota_used || 0 }} / {{ me.sub_quota || 0 }}
          </span>
          <button class="btn btn-ghost btn-sm" @click="openTemplates"><Icon name="layers" :size="14" /> 权限模板</button>
          <button class="btn btn-sm" :disabled="me.can_create === false" @click="openCreate"><Icon name="plus" :size="15" /> 新增成员</button>
        </div>
      </div>
      <div class="grid cols-4" style="gap:10px">
        <div v-for="(desc, role) in roleDesc" :key="role" class="kv">
          <div class="kv-k"><span class="badge plain info">{{ ROLE_LABELS[role] }}</span> <span class="mono">{{ role }}</span></div>
          <div class="small muted" style="margin-top:4px">{{ desc }}</div>
        </div>
      </div>
    </div>

    <div class="card" style="padding:12px 16px;margin-bottom:14px">
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between">
        <div class="seg">
          <button :class="{ active: tab === 'members' }" @click="switchTab('members')">成员列表</button>
          <button :class="{ active: tab === 'perf' }" @click="switchTab('perf')">业绩排行</button>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
          <div v-if="tab === 'members'" class="search-wrap" style="width:210px">
            <Icon name="search" :size="15" />
            <input class="input" v-model="q" placeholder="搜索用户名 / 上级 / 角色" />
          </div>
          <template v-if="tab === 'members'">
            <select class="select" style="width:110px" v-model="fRole">
              <option value="">全部角色</option>
              <option v-for="r in ['owner','admin','operator','viewer']" :key="r" :value="r">{{ ROLE_LABELS[r] }}</option>
            </select>
            <select class="select" style="width:104px" v-model="fStatus">
              <option value="">全部状态</option>
              <option value="active">正常</option>
              <option value="disabled">已停用</option>
            </select>
            <label class="row small" style="gap:6px;align-items:center;cursor:pointer">
              <input type="checkbox" v-model="fOnline" style="accent-color:#38bdf8" /> 仅在线
            </label>
          </template>
          <div v-if="tab === 'members'" class="seg">
            <button :class="{ active: view === 'tree' }" @click="view = 'tree'">树形</button>
            <button :class="{ active: view === 'flat' }" @click="view = 'flat'">平铺</button>
          </div>
          <button class="btn btn-ghost btn-sm" @click="tab === 'perf' ? loadPerf() : load()"><Icon name="refresh" :size="14" /> 刷新</button>
        </div>
      </div>
      <div v-if="tab === 'members' && selected.length" class="batch-bar">
        <span class="small">已选 <b>{{ selected.length }}</b> 个成员</span>
        <button class="btn btn-xs" @click="openBatch('disable')">批量停用</button>
        <button class="btn btn-xs" @click="openBatch('enable')">批量启用</button>
        <button class="btn btn-ghost btn-xs" @click="openBatch('app_scope')">设置应用范围</button>
        <button class="btn btn-ghost btn-xs" @click="openBatch('sub_quota')">设置下级名额</button>
        <button class="btn btn-ghost btn-xs" @click="openBatch('template')">套用模板</button>
        <button v-if="isOwner" class="btn btn-ghost btn-xs" @click="openBatch('parent')">调整上级</button>
        <button class="btn btn-ghost btn-xs" @click="selected = []">取消选择</button>
      </div>
    </div>

    <!-- 成员列表 -->
    <div v-if="tab === 'members'" class="card" style="padding:14px 16px">
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th style="width:34px"><input type="checkbox" :checked="allChecked" @change="toggleAll" /></th>
              <th>用户名</th><th>角色</th><th class="hide-sm">上级</th><th class="hide-sm">应用范围</th>
              <th>功能权限</th><th>两步验证</th><th>状态</th><th class="hide-sm">最近登录</th><th class="hide-sm">可开下级</th>
              <th style="text-align:right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td colspan="11"><div class="loading-row"><span class="spinner"></span> 加载中…</div></td></tr>
            <tr v-else-if="!paged.length"><td colspan="11"><div class="empty">没有匹配的成员</div></td></tr>
            <template v-else>
              <tr v-for="u in paged" :key="u.id">
                <td><input type="checkbox" :checked="selected.includes(u.id)" @change="toggleSelect(u.id)" /></td>
                <td>
                  <div class="row" :style="{ paddingLeft: indentPx(u.depth) }" style="gap:6px">
                    <button v-if="hasChildren(u)" class="tree-toggle" type="button" @click="toggleCollapse(u.id)">
                      <Icon name="chevron" :size="13" :style="{ transform: collapsed.includes(u.id) ? 'rotate(-90deg)' : 'none' }" />
                    </button>
                    <span v-else class="tree-spacer"></span>
                    <span class="online-dot" :class="{ on: u.online > 0 }" :title="u.online > 0 ? '在线 ' + u.online + ' 个会话' : '离线'"></span>
                    <div class="avatar" style="width:28px;height:28px;font-size:12px">{{ u.username.slice(0, 1).toUpperCase() }}</div>
                    <div>
                      <div class="strong">{{ u.username }} <span v-if="auth.user && u.id === auth.user.id" class="badge plain info" style="margin-left:4px">当前账号</span></div>
                    </div>
                  </div>
                </td>
                <td><span class="badge plain purple">{{ ROLE_LABELS[u.role] || u.role }}</span></td>
                <td class="hide-sm small muted nowrap">{{ u.parent_name || '—' }}</td>
                <td class="hide-sm small muted nowrap">{{ appNames(u) }}</td>
                <td><span class="badge" :class="u.role === 'owner' ? 'ok' : (u.perms_custom ? 'warn' : 'muted')">{{ permSummary(u) }}</span></td>
                <td>
                  <span class="badge" :class="u.totp_enabled ? 'ok' : (u.totp_required ? 'bad' : 'muted')">
                    {{ u.totp_enabled ? '已开启' : (u.totp_required ? '强制未绑定' : '未开启') }}
                  </span>
                </td>
                <td><span class="badge" :class="u.disabled ? 'bad' : 'ok'">{{ u.disabled ? '已停用' : '正常' }}</span></td>
                <td class="hide-sm small muted nowrap">{{ u.last_login_at ? fmtTS(u.last_login_at) : '从未登录' }}</td>
                <td class="hide-sm"><span class="small muted nowrap">{{ subSummary(u) }}</span></td>
                <td>
                  <div class="actions act-cell" style="justify-content:flex-end;flex-wrap:wrap">
                    <button class="btn btn-ghost btn-xs" @click="openEdit(u)"><Icon name="edit" :size="12" /> 编辑</button>
                    <button class="btn btn-ghost btn-xs" @click="openAudit(u)"><Icon name="clock" :size="12" /> 记录</button>
                    <span class="act-wide">
                      <button class="btn btn-ghost btn-xs" @click="openSessions(u)"><Icon name="globe" :size="12" /> 会话</button>
                      <button class="btn btn-ghost btn-xs" @click="openHandover(u)"><Icon name="refresh" :size="12" /> 交接</button>
                      <button v-if="!(auth.user && u.id === auth.user.id)" class="btn btn-danger btn-xs" @click="remove(u)"><Icon name="trash" :size="12" /></button>
                    </span>
                    <span class="act-more">
                      <button class="btn btn-ghost btn-xs" @click.stop="toggleMore(u.id)">更多 <Icon name="chevron" :size="12" /></button>
                      <div v-if="moreOpenId === u.id" class="more-menu">
                        <button class="more-item" @click="moreOpenId = 0; openSessions(u)"><Icon name="globe" :size="12" /> 在线会话</button>
                        <button class="more-item" @click="moreOpenId = 0; openHandover(u)"><Icon name="refresh" :size="12" /> 离职交接</button>
                        <button v-if="!(auth.user && u.id === auth.user.id)" class="more-item danger" @click="moreOpenId = 0; remove(u)"><Icon name="trash" :size="12" /> 删除成员</button>
                      </div>
                    </span>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap">
        <span class="small muted">共 {{ filteredRows.length }} 位成员{{ noPaging ? '' : ' · 第 ' + page + ' / ' + totalPages + ' 页' }}</span>
        <div v-if="!noPaging" class="row" style="gap:8px">
          <button class="btn btn-ghost btn-xs" :disabled="page <= 1" @click="page--">上一页</button>
          <button class="btn btn-ghost btn-xs" :disabled="page >= totalPages" @click="page++">下一页</button>
        </div>
      </div>
    </div>

    <!-- 业绩排行 -->
    <div v-else class="card" style="padding:14px 16px">
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:10px;align-items:center">
        <select class="select" style="width:120px" v-model="perfRange">
          <option value="today">今天</option>
          <option value="7d">近 7 天</option>
          <option value="30d">近 30 天</option>
          <option value="all">全部时间</option>
        </select>
        <select class="select" style="width:150px" v-model="perfAppId">
          <option value="">全部应用</option>
          <option v-for="a in apps" :key="a.app_id" :value="a.app_id">{{ a.name }}</option>
        </select>
        <button class="btn btn-ghost btn-sm" @click="exportPerf"><Icon name="download" :size="14" /> 导出 CSV</button>
        <span class="badge info plain">总发卡 {{ perf.totals.cards || 0 }}</span>
        <span class="badge ok plain">已激活 {{ perf.totals.used || 0 }}</span>
        <span class="badge warn plain">{{ perf.range_label || '今天' }}新增 {{ perf.totals.today || 0 }}</span>
        <span class="badge muted plain">活跃设备 {{ perf.totals.devices || 0 }}</span>
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr><th>排名</th><th>成员</th><th>角色</th><th class="hide-sm">上级</th><th>发卡数</th><th>已激活</th><th>激活率</th><th>{{ perf.range_label || '今天' }}新增</th><th class="hide-sm">批次</th><th class="hide-sm">活跃设备</th><th class="hide-sm">下级</th><th>在线</th><th class="hide-sm">最近登录</th></tr>
          </thead>
          <tbody>
            <tr v-if="perfLoading"><td colspan="13"><div class="loading-row"><span class="spinner"></span> 统计中…</div></td></tr>
            <tr v-else-if="!perf.items.length"><td colspan="13"><div class="empty">暂无业绩数据</div></td></tr>
            <template v-else>
              <tr v-for="(p, i) in perf.items" :key="p.id">
                <td><span class="rank" :class="{ top: i < 3 }">{{ i + 1 }}</span></td>
                <td><span class="strong">{{ p.username }}</span> <span v-if="auth.user && p.id === auth.user.id" class="badge plain info">我</span></td>
                <td><span class="badge plain purple">{{ ROLE_LABELS[p.role] || p.role }}</span></td>
                <td class="hide-sm small muted">{{ p.parent_name || '—' }}</td>
                <td class="strong">{{ p.cards }}</td>
                <td>{{ p.used }}</td>
                <td><span class="badge" :class="p.active_rate > 60 ? 'ok' : (p.active_rate > 0 ? 'warn' : 'muted')">{{ p.active_rate.toFixed(1) }}%</span></td>
                <td>{{ p.today }}</td>
                <td class="hide-sm small muted">{{ p.batches }} / {{ p.batch_cards }}</td>
                <td class="hide-sm">{{ p.devices }}</td>
                <td class="hide-sm">{{ p.children }}</td>
                <td><span class="badge" :class="p.online ? 'ok' : 'muted'">{{ p.online ? '在线' : '离线' }}</span></td>
                <td class="hide-sm small muted nowrap">{{ p.last_login_at ? fmtTS(p.last_login_at) : '从未登录' }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 新增/编辑成员 -->
    <Modal v-model="modalOpen" :title="form.id ? '编辑成员' : '新增成员'" width="620px">
      <div v-if="!isOwner" class="hint small" style="margin-bottom:10px">
        你只能管理自己及下级账号：可选角色不能高于你自己，功能权限与应用范围也必须是你的子集。
      </div>
      <div class="form-sec">
        <button type="button" class="sec-head" @click="secOpen.base = !secOpen.base">
          <span>基础信息</span>
          <Icon name="chevron" :size="14" :style="{ transform: secOpen.base ? 'none' : 'rotate(-90deg)' }" />
        </button>
        <div v-show="secOpen.base" class="form-grid">
          <div class="field">
            <label>用户名 <span class="req">*</span></label>
            <input class="input" v-model="form.username" :disabled="!!form.id" maxlength="32" placeholder="2-32 位字母/数字/下划线" />
          </div>
          <div class="field">
            <label>角色</label>
            <select class="select" v-model="form.role" :disabled="editingSelf">
              <option v-for="r in roleOptions" :key="r" :value="r">{{ ROLE_LABELS[r] }}（{{ r }}）</option>
            </select>
          </div>
          <div class="field">
            <label>上级</label>
            <select class="select" v-model.number="form.parentId" :disabled="!isOwner || editingSelf">
              <option :value="0">直属于所有者</option>
              <option v-for="u in parentOptions" :key="u.id" :value="u.id">{{ u.username }}（{{ ROLE_LABELS[u.role] || u.role }}）</option>
            </select>
            <span class="form-hint">{{ isOwner ? '选择后该成员由所选账号管理' : '你的下级账号自动挂在你自己名下' }}</span>
          </div>
          <div class="field">
            <label>可开下级数量</label>
            <input class="input" type="number" min="0" :max="isOwner ? 20 : (me.sub_quota || 0)" v-model.number="form.subQuota" />
            <span class="form-hint">{{ isOwner ? '0 表示不允许再开下级；上级账号可继续分配名额' : '不能超过你自己的剩余名额（' + (me.sub_quota || 0) + '）' }}</span>
          </div>
          <div class="field full">
            <label>{{ form.id ? '重置密码' : '初始密码' }} <span v-if="!form.id" class="req">*</span></label>
            <input class="input" type="password" v-model="form.password" autocomplete="new-password" :placeholder="form.id ? '留空表示不修改密码' : '至少 10 位'" />
            <span class="form-hint">修改密码后该成员的已有登录会话会被强制下线</span>
          </div>
        </div>
      </div>

      <div class="form-sec">
        <button type="button" class="sec-head" @click="secOpen.perm = !secOpen.perm">
          <span>功能权限与应用范围</span>
          <Icon name="chevron" :size="14" :style="{ transform: secOpen.perm ? 'none' : 'rotate(-90deg)' }" />
        </button>
        <div v-show="secOpen.perm" class="form-grid">
          <div v-if="form.role !== 'owner'" class="field full">
            <label>套用权限模板</label>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <select class="select grow" v-model="form.templateKey" @change="applyTemplate(form.templateKey)">
                <option value="">选择模板一键套用（可选）</option>
                <option v-for="t in usableTemplates" :key="t.key" :value="t.key">{{ t.name }} · {{ ROLE_LABELS[t.role] }} · {{ (t.perms || []).length }} 项权限</option>
              </select>
              <button type="button" class="btn btn-ghost btn-sm" @click="openTemplates">管理模板</button>
            </div>
            <span class="form-hint">模板会填充角色、功能权限与应用范围，仍可继续手工微调</span>
          </div>
          <div class="field full">
            <label class="row" style="justify-content:space-between">
              <span>功能权限</span>
              <span class="row" style="gap:8px;align-items:center">
                <span class="small muted">{{ form.role === 'owner' ? '全部模块' : (form.permsCustom ? '自定义' : '跟随角色默认') }}</span>
                <span v-if="form.role !== 'owner'" class="switch">
                  <input type="checkbox" v-model="form.permsCustom" :disabled="editingSelf" />
                  <i></i>
                </span>
              </span>
            </label>
            <span class="form-hint">
              {{ form.role === 'owner'
                ? '所有者固定拥有全部功能权限，如需限制请先改为其他角色'
                : '打开开关后可逐个勾选该成员能访问的功能模块；角色仍决定模块内的操作深度（只读 / 运营 / 配置）' }}
            </span>
            <div v-if="form.role !== 'owner'" class="perm-grid" :class="{ locked: !form.permsCustom || editingSelf }">
              <div v-for="g in groups" :key="g.label" class="perm-group">
                <div class="perm-group-title">{{ g.label }}</div>
                <label v-for="m in g.items" :key="m.key" class="perm-item" :class="{ on: form.perms.includes(m.key) }">
                  <input type="checkbox" :value="m.key" v-model="form.perms" :disabled="!form.permsCustom || editingSelf || (ownModules && !ownModules.includes(m.key))" />
                  <span>{{ m.label }}</span>
                </label>
              </div>
            </div>
            <div v-if="form.permsCustom && form.role !== 'owner' && !editingSelf" class="row" style="gap:8px;margin-top:8px">
              <button type="button" class="btn btn-ghost btn-xs" @click="form.perms = defaultModules(form.role)">恢复角色默认</button>
              <button type="button" class="btn btn-ghost btn-xs" @click="form.perms = []">全部清空</button>
            </div>
            <span v-if="editingSelf" class="form-hint">不能修改自己的权限，避免把自己锁在门外</span>
          </div>
          <div class="field full">
            <label class="row" style="justify-content:space-between">
              <span>可操作应用</span>
              <span class="row" style="gap:8px;align-items:center">
                <span class="small muted">{{ form.role === 'owner' ? '全部应用' : (form.appScopeOn ? '指定应用' : '全部应用') }}</span>
                <span v-if="form.role !== 'owner'" class="switch">
                  <input type="checkbox" v-model="form.appScopeOn" :disabled="editingSelf" />
                  <i></i>
                </span>
              </span>
            </label>
            <span class="form-hint">
              {{ form.role === 'owner' ? '所有者固定可操作全部应用' : '开启后该账号只能看到、发放所勾选应用的卡密与数据，未勾选的应用不会出现在列表里' }}
            </span>
            <div v-if="form.role !== 'owner' && form.appScopeOn" class="perm-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));max-height:180px">
              <label v-for="a in apps" :key="a.app_id" class="perm-item" :class="{ on: form.appScope.includes(a.app_id) }">
                <input type="checkbox" :value="a.app_id" v-model="form.appScope" :disabled="editingSelf" />
                <span>{{ a.name }}<span class="small muted"> · {{ a.app_id }}</span></span>
              </label>
              <div v-if="!apps.length" class="small muted">暂无可选应用</div>
            </div>
            <span v-if="editingSelf" class="form-hint">不能修改自己的应用范围</span>
          </div>
        </div>
      </div>

      <div class="form-sec">
        <button type="button" class="sec-head" @click="secOpen.sec = !secOpen.sec">
          <span>安全与登录</span>
          <Icon name="chevron" :size="14" :style="{ transform: secOpen.sec ? 'none' : 'rotate(-90deg)' }" />
        </button>
        <div v-show="secOpen.sec" class="form-grid">
          <div class="field full">
            <label class="row" style="justify-content:space-between">
              <span>强制开启两步验证</span>
              <span class="switch"><input type="checkbox" v-model="form.totpRequired" :disabled="!isOwner || editingSelf" /><i></i></span>
            </label>
            <span class="form-hint">开启后该成员必须先绑定 TOTP 才能使用后台功能；仅所有者可调整</span>
          </div>
          <div class="field full">
            <label>登录 IP 白名单</label>
            <input class="input" v-model="form.ipAllow" :disabled="!isOwner || editingSelf" placeholder="留空表示不限制，例如：1.2.3.4, 10.0.0.0/24" />
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center">
              <span class="small muted">当前 IP：{{ clientIp || '获取中…' }}</span>
              <button v-if="isOwner && !editingSelf" type="button" class="btn btn-ghost btn-xs" :disabled="!clientIp" @click="addMyIp">加入当前 IP</button>
            </div>
            <span class="form-hint">支持多个 IP 或网段（CIDR），逗号分隔；不在名单内的 IP 无法登录该账号。给本人或所有者设置时必须包含当前 IP，避免锁死账号</span>
          </div>
          <div v-if="form.id && !editingSelf" class="field full">
            <label class="row" style="justify-content:space-between">
              <span>保存后强制该成员重新登录</span>
              <span class="switch"><input type="checkbox" v-model="form.forceRelogin" /><i></i></span>
            </label>
            <span class="form-hint">勾选后该成员当前会话立即失效，重新登录后新权限才会生效</span>
          </div>
          <div class="field full">
            <label class="row" style="justify-content:space-between">
              <span>停用账号</span>
              <span class="switch"><input type="checkbox" v-model="form.disabled" :disabled="editingSelf" /><i></i></span>
            </label>
          </div>
        </div>
      </div>
      <div v-if="err" style="color:#fca5a5;font-size:12.5px;margin-top:10px">{{ err }}</div>
      <template #footer>
        <button class="btn btn-ghost" @click="modalOpen = false">取消</button>
        <button class="btn" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存成员' }}</button>
      </template>
    </Modal>

    <!-- 离职交接 -->
    <Modal v-model="handoverOpen" title="离职交接" width="480px">
      <div class="hint">把「{{ handoverForm.fromName }}」名下卡密与批次的创建人转移给另一位成员。交接后这些数据会归到接收人名下，业绩与数据范围都会随之变化。</div>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
        <span class="badge info plain">待交接卡密 {{ handoverLoading ? '统计中…' : (handoverPreview ? handoverPreview.cards : '—') }}</span>
        <span class="badge muted plain">待交接批次 {{ handoverLoading ? '统计中…' : (handoverPreview ? handoverPreview.batches : '—') }}</span>
      </div>
      <div class="field" style="margin-top:12px">
        <label>接收成员</label>
        <select class="select" v-model.number="handoverForm.toId">
          <option :value="0">请选择接收成员</option>
          <option v-for="u in handoverTargets" :key="u.id" :value="u.id">{{ u.username }}（{{ ROLE_LABELS[u.role] || u.role }}）</option>
        </select>
      </div>
      <div class="field" style="margin-top:12px">
        <label class="row" style="justify-content:space-between">
          <span>顺便停用原成员</span>
          <span class="switch"><input type="checkbox" v-model="handoverForm.disableFrom" /><i></i></span>
        </label>
        <span class="form-hint">勾选后交接完成会同时停用「{{ handoverForm.fromName }}」并踢下线，适合已离职的成员</span>
      </div>
      <div class="hint small muted" style="margin-top:10px">建议先交接再停用或删除成员，避免历史卡密失去归属。</div>
      <template #footer>
        <button class="btn btn-ghost" @click="handoverOpen = false">取消</button>
        <button class="btn" :disabled="busy" @click="doHandover">{{ busy ? '交接中…' : '确认交接' }}</button>
      </template>
    </Modal>

    <!-- 批量设置 -->
    <Modal v-model="batchOpen" title="批量设置" width="500px">
      <div class="hint">将对已选中的 <b>{{ selected.length }}</b> 个成员生效，无权限或受保护的账号会自动跳过。</div>
      <div class="field" style="margin-top:12px">
        <label>操作类型</label>
        <select class="select" v-model="batchForm.action">
          <option value="disable">批量停用账号</option>
          <option value="enable">批量启用账号</option>
          <option value="app_scope">批量设置可操作应用</option>
          <option value="sub_quota">批量设置可开下级数量</option>
          <option value="template">批量套用权限模板</option>
          <option v-if="isOwner" value="parent">批量调整上级归属</option>
        </select>
      </div>
      <div v-if="batchForm.action === 'template'" class="field">
        <label>选择权限模板</label>
        <select class="select" v-model="batchForm.template">
          <option value="">请选择模板</option>
          <option v-for="t in usableTemplates" :key="t.key" :value="t.key">{{ t.name }} · {{ ROLE_LABELS[t.role] }} · {{ (t.perms || []).length }} 项权限</option>
        </select>
        <span class="form-hint">套用后会用模板的角色、功能权限与应用范围覆盖这些成员，并强制其重新登录</span>
      </div>
      <div v-if="batchForm.action === 'parent'" class="field">
        <label>新的上级</label>
        <select class="select" v-model.number="batchForm.parentId">
          <option :value="0">直属于所有者</option>
          <option v-for="u in items" :key="u.id" :value="u.id">{{ u.username }}（{{ ROLE_LABELS[u.role] || u.role }}）</option>
        </select>
        <span class="form-hint">仅有所有者可批量调整上级归属，不能把成员挂到它自己的下级下面</span>
      </div>
      <div v-if="batchForm.action === 'app_scope'" class="perm-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));max-height:220px">
        <label v-for="a in apps" :key="a.app_id" class="perm-item" :class="{ on: batchForm.appScope.includes(a.app_id) }">
          <input type="checkbox" :value="a.app_id" v-model="batchForm.appScope" />
          <span>{{ a.name }}<span class="small muted"> · {{ a.app_id }}</span></span>
        </label>
        <div v-if="!apps.length" class="small muted">暂无可选应用</div>
        <div v-if="!batchForm.appScope.length" class="small muted" style="grid-column:1/-1">不勾选任何应用表示「全部应用」</div>
      </div>
      <div v-if="batchForm.action === 'sub_quota'" class="field">
        <label>可开下级数量（0~20）</label>
        <input class="input" type="number" min="0" :max="isOwner ? 20 : (me.sub_quota || 0)" v-model.number="batchForm.subQuota" />
        <span class="form-hint">用于给一批带团队的成员统一下发下级名额</span>
      </div>
      <template #footer>
        <button class="btn btn-ghost" @click="batchOpen = false">取消</button>
        <button class="btn" :disabled="batchBusy" @click="doBatch">{{ batchBusy ? '处理中…' : '确认执行' }}</button>
      </template>
    </Modal>

    <!-- 权限模板管理 -->
    <Modal v-model="tplOpen" title="权限模板" width="760px">
      <div class="hint">在新增、编辑或批量操作成员时可直接套用模板，一键填充角色、功能权限与应用范围。</div>
      <div v-for="(t, i) in tplForm.items" :key="t.key" class="tpl-card">
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
          <input class="input" style="max-width:150px" v-model="t.name" placeholder="模板名称" />
          <select class="select" style="max-width:140px" v-model="t.role">
            <option v-for="r in templateRoles" :key="r" :value="r">{{ ROLE_LABELS[r] }}</option>
          </select>
          <input class="input grow" v-model="t.desc" placeholder="说明（可选）" />
          <button type="button" class="btn btn-danger btn-xs" @click="tplForm.items.splice(i, 1)"><Icon name="trash" :size="12" /></button>
        </div>
        <div class="perm-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));max-height:150px">
          <label v-for="m in allModules" :key="m.key" class="perm-item" :class="{ on: (t.perms || []).includes(m.key) }">
            <input type="checkbox" :value="m.key" v-model="t.perms" :disabled="ownModules && !ownModules.includes(m.key)" />
            <span>{{ m.label }}</span>
          </label>
        </div>
        <div class="small muted" style="margin-top:8px">可操作应用（不勾选表示全部应用）</div>
        <div class="perm-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));max-height:110px">
          <label v-for="a in apps" :key="a.app_id" class="perm-item" :class="{ on: (t.app_scope || []).includes(a.app_id) }">
            <input type="checkbox" :value="a.app_id" v-model="t.app_scope" />
            <span>{{ a.name }}</span>
          </label>
          <div v-if="!apps.length" class="small muted">暂无可选应用</div>
        </div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" style="margin-top:10px" @click="addTpl"><Icon name="plus" :size="13" /> 新增模板</button>
      <template #footer>
        <button class="btn btn-ghost" @click="restoreDefaultTemplates">恢复默认</button>
        <button class="btn btn-ghost" @click="tplOpen = false">取消</button>
        <button class="btn" :disabled="tplBusy" @click="saveTemplates">{{ tplBusy ? '保存中…' : '保存模板' }}</button>
      </template>
    </Modal>

    <!-- 变更记录 / 登录历史 -->
    <Teleport to="body">
      <div v-if="auditOpen" class="drawer-mask" @click.self="auditOpen = false"></div>
      <aside v-if="auditOpen" class="drawer">
        <div class="drawer-head">
          <div class="modal-title">{{ auditTarget?.username }} · 记录</div>
          <button class="modal-close" type="button" @click="auditOpen = false"><Icon name="close" :size="18" /></button>
        </div>
        <div class="drawer-body">
          <div class="seg" style="margin-bottom:14px">
            <button :class="{ active: auditTab === 'changes' }" @click="switchAuditTab('changes')">变更记录</button>
            <button :class="{ active: auditTab === 'logins' }" @click="switchAuditTab('logins')">登录历史</button>
          </div>
          <div v-if="auditLoading" class="loading-row"><span class="spinner"></span> 加载中…</div>
          <template v-else>
            <div v-if="auditTab === 'changes'">
              <div v-if="!auditItems.length" class="empty">暂无变更记录</div>
              <div v-for="a in auditItems" :key="a.id" class="audit-item">
                <div class="row" style="justify-content:space-between;gap:8px">
                  <span class="badge plain info">{{ actionLabel(a.action) }}</span>
                  <span class="small muted">{{ fmtTS(a.created_at) }}</span>
                </div>
                <div class="small muted" style="margin:6px 0">操作人：{{ a.operator || '—' }}{{ a.ip ? ' · ' + a.ip : '' }}</div>
                <div v-for="(c, idx) in a.changes" :key="idx" class="audit-change">
                  <span class="audit-k">{{ c.label }}</span>
                  <div class="small">
                    <span class="audit-old">{{ displayAudit(c.field, c.before) || '空' }}</span>
                    <span class="muted"> → </span>
                    <span class="audit-new">{{ displayAudit(c.field, c.after) || '空' }}</span>
                  </div>
                </div>
                <div v-if="!a.changes.length" class="small muted">无字段变化</div>
              </div>
              <button v-if="auditHasMore" class="btn btn-ghost btn-sm" style="width:100%" :disabled="auditLoading" @click="loadMoreAudit">{{ auditLoading ? '加载中…' : '加载更多记录' }}</button>
            </div>
            <div v-else>
              <div v-if="!loginItems.length" class="empty">暂无登录记录</div>
              <div v-for="(l, idx) in loginItems" :key="idx" class="audit-item">
                <div class="row" style="justify-content:space-between;gap:8px">
                  <span class="badge" :class="l.ok ? 'ok' : 'bad'">{{ l.ok ? '登录成功' : '登录失败' }}</span>
                  <span class="small muted">{{ fmtTS(l.created_at) }}</span>
                </div>
                <div class="small" style="margin-top:4px">{{ l.ip || '—' }} · {{ l.reason }}</div>
                <div class="small muted" style="word-break:break-all">{{ l.ua }}</div>
              </div>
            </div>
          </template>
        </div>
      </aside>
    </Teleport>

    <!-- 在线会话 -->
    <Teleport to="body">
      <div v-if="sessOpen" class="drawer-mask" @click.self="sessOpen = false"></div>
      <aside v-if="sessOpen" class="drawer">
        <div class="drawer-head">
          <div class="modal-title">{{ sessTarget?.username }} · 在线会话</div>
          <button class="modal-close" type="button" @click="sessOpen = false"><Icon name="close" :size="18" /></button>
        </div>
        <div class="drawer-body">
          <div class="row" style="justify-content:space-between;gap:8px;margin-bottom:12px">
            <span class="small muted">共 {{ sessItems.length }} 个会话，其中在线 {{ sessItems.filter((s) => s.online).length }} 个</span>
            <button class="btn btn-danger btn-sm" :disabled="!sessItems.length || kickBusy" @click="kick">{{ kickBusy ? '处理中…' : '全部强制下线' }}</button>
          </div>
          <div v-if="sessLoading" class="loading-row"><span class="spinner"></span> 加载中…</div>
          <template v-else>
            <div v-if="!sessItems.length" class="empty">当前没有有效会话</div>
            <div v-for="(s, idx) in sessItems" :key="idx" class="audit-item">
              <div class="row" style="justify-content:space-between;gap:8px">
                <span class="badge" :class="s.online ? 'plain ok' : 'muted'">{{ s.online ? '在线' : '离线' }}</span>
                <span class="small muted">{{ fmtTS(s.created_at) }}</span>
              </div>
              <div class="small" style="margin-top:4px">IP：{{ s.ip || '—' }}</div>
              <div class="small muted" style="word-break:break-all">{{ s.ua }}</div>
              <div class="small muted">最近活跃 {{ fmtTS(s.last_seen_at) }} · 有效期至 {{ fmtTS(s.expires_at) }}</div>
            </div>
          </template>
        </div>
      </aside>
    </Teleport>
  </div>
</template>

<style scoped>
.perm-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
  margin-top: 10px;
  max-height: 320px;
  overflow-y: auto;
  padding: 10px 12px;
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.35);
}
.perm-grid.locked {
  opacity: 0.55;
}
.perm-group-title {
  font-size: 11.5px;
  letter-spacing: 0.4px;
  color: #94a3b8;
  margin-bottom: 6px;
}
.perm-item {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  padding: 4px 6px;
  border-radius: 7px;
  cursor: pointer;
  color: #cbd5e1;
  transition: background 0.15s ease, color 0.15s ease;
}
.perm-item:hover {
  background: rgba(56, 189, 248, 0.08);
}
.perm-item.on {
  color: #e2e8f0;
  background: rgba(56, 189, 248, 0.1);
}
.perm-item input {
  accent-color: #38bdf8;
}
.perm-grid.locked .perm-item {
  cursor: not-allowed;
}
.batch-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 12px;
  background: rgba(37, 99, 235, 0.08);
  border: 1px solid rgba(37, 99, 235, 0.18);
}
.tree-toggle {
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  padding: 2px;
  border-radius: 6px;
  display: inline-flex;
  flex-shrink: 0;
}
.tree-toggle:hover {
  background: rgba(12, 27, 51, 0.06);
  color: var(--ink);
}
.tree-spacer {
  width: 17px;
  flex-shrink: 0;
}
.online-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #cbd5e1;
  flex-shrink: 0;
  box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.16);
}
.online-dot.on {
  background: #10b981;
  box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.18);
}
.rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 11.5px;
  font-weight: 700;
  color: #526480;
  background: rgba(100, 116, 139, 0.12);
}
.rank.top {
  color: #fff;
  background: linear-gradient(135deg, #60a5fa, #2563eb);
}
.tpl-card {
  border: 1px solid rgba(12, 27, 51, 0.1);
  border-radius: 14px;
  padding: 12px;
  margin-top: 12px;
  background: rgba(241, 247, 255, 0.6);
}
.audit-item {
  border: 1px solid rgba(12, 27, 51, 0.08);
  border-radius: 12px;
  padding: 11px 12px;
  margin-bottom: 10px;
  background: rgba(241, 247, 255, 0.65);
}
.audit-change {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(12, 27, 51, 0.08);
}
.audit-k {
  font-size: 11px;
  color: #64748b;
}
.audit-old {
  color: #94a3b8;
  text-decoration: line-through;
}
.audit-new {
  color: #1d4ed8;
  font-weight: 600;
}
.form-sec {
  border: 1px solid rgba(12, 27, 51, 0.08);
  border-radius: 12px;
  margin-bottom: 10px;
  overflow: hidden;
}
.sec-head {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  background: rgba(241, 247, 255, 0.7);
  border: 0;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.sec-head:hover {
  background: rgba(226, 238, 252, 0.9);
}
.form-sec .form-grid {
  padding: 12px;
}
.act-wide {
  display: contents;
}
.act-more {
  display: none;
  position: relative;
}
.more-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 20;
  min-width: 132px;
  padding: 6px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid rgba(12, 27, 51, 0.1);
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.more-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border: 0;
  background: transparent;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
  white-space: nowrap;
}
.more-item:hover {
  background: rgba(56, 189, 248, 0.1);
}
.more-item.danger {
  color: #dc2626;
}
@media (max-width: 760px) {
  .act-wide {
    display: none;
  }
  .act-more {
    display: inline-block;
  }
  .form-sec .form-grid {
    padding: 10px 8px;
  }
}
</style>
