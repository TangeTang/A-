import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Play, FileText, Copy, X, CheckCircle2, AlertCircle, Ban, Power } from 'lucide-react';
import { usePageHeader } from '../components/page-header';
import {
  getCloudFunctions,
  getCloudFunction,
  createCloudFunction,
  updateCloudFunction,
  deleteCloudFunction,
  testCloudFunction,
  getCloudFunctionLogs,
  getApps,
  type CloudFunctionPayload,
} from '../api';
import type { CloudFunction, CloudFunctionLog, CloudFnTestResult, App } from '../types';

const DEFAULT_CODE = `// 云函数模板：以 module.exports = async (ctx) => {...} 导出
module.exports = async (ctx) => {
  // ctx.input            调用方传入的参数
  // ctx.app              { appId, appName } 当前调用应用
  // ctx.fn               { fnKey, name } 当前函数
  // ctx.query.card(code) 只读查询卡密
  // ctx.query.app(appId) 只读查询应用
  // ctx.http.get(url)    出站网络请求
  // ctx.http.post(url, body)
  // ctx.log(...)         输出日志
  return { echo: ctx.input, time: Date.now() };
};
`;

const labelClass = 'block text-xs font-medium text-gray-500 mb-1.5';
const inputClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary-light';

function statusBadge(status: string) {
  if (status === 'ok') return <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">成功</span>;
  if (status === 'timeout') return <span className="inline-block rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-medium text-orange-700">超时</span>;
  return <span className="inline-block rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">错误</span>;
}

export default function CloudFunctions() {
  usePageHeader({
    title: '云函数',
    subtitle: '云端代码托管 · 客户端签名调用 · 支持只读查询与出站网络',
    right: (
      <button
        onClick={() => openCreate()}
        className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        新建云函数
      </button>
    ),
  });

  const [data, setData] = useState<CloudFunction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // 创建/编辑
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CloudFunction | null>(null);
  const [form, setForm] = useState<CloudFunctionPayload>({ name: '', description: '', appId: '', code: DEFAULT_CODE, timeoutMs: 5000, status: 1 });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [apps, setApps] = useState<App[]>([]);

  // 测试
  const [testFn, setTestFn] = useState<CloudFunction | null>(null);
  const [testArgs, setTestArgs] = useState('{\n  "a": 1,\n  "b": 2\n}');
  const [testResult, setTestResult] = useState<CloudFnTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');

  // 日志
  const [logFn, setLogFn] = useState<CloudFunction | null>(null);
  const [logs, setLogs] = useState<CloudFunctionLog[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [logPage, setLogPage] = useState(1);
  const [logsLoading, setLogsLoading] = useState(false);

  const load = useCallback(async (p = page, kw = keyword) => {
    setLoading(true);
    setError('');
    try {
      const res = await getCloudFunctions(p, pageSize, kw);
      setData(res.data);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, keyword]);

  useEffect(() => {
    load(page, keyword);
  }, [page, keyword, load]);

  useEffect(() => {
    if (modalOpen) {
      getApps(1, 100, {}).then((res) => setApps(res.data)).catch(() => setApps([]));
    }
  }, [modalOpen]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', description: '', appId: '', code: DEFAULT_CODE, timeoutMs: 5000, status: 1 });
    setCreatedKey(null);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (fn: CloudFunction) => {
    setEditing(fn);
    setCreatedKey(null);
    setFormError('');
    getCloudFunction(fn.id)
      .then((detail) => {
        setForm({
          name: detail.name,
          description: detail.description || '',
          appId: detail.appId,
          code: detail.code,
          timeoutMs: detail.timeoutMs,
          status: detail.status,
        });
        setModalOpen(true);
      })
      .catch((err) => setFormError(err instanceof Error ? err.message : '加载详情失败'));
  };

  const handleSave = async () => {
    setFormError('');
    if (!form.name.trim()) return setFormError('请输入函数名称');
    if (!form.appId) return setFormError('请选择绑定应用');
    if (!form.code.trim() || form.code.trim().length < 10) return setFormError('函数代码过短');
    setSaving(true);
    try {
      if (editing) {
        await updateCloudFunction(editing.id, form);
        setModalOpen(false);
        setSuccess('云函数已更新');
        load();
      } else {
        const res = await createCloudFunction(form);
        setCreatedKey(res.fnKey);
        setSuccess('云函数创建成功');
        load();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (fn: CloudFunction) => {
    try {
      await updateCloudFunction(fn.id, { status: fn.status === 1 ? 0 : 1 });
      setSuccess(fn.status === 1 ? `云函数「${fn.name}」已禁用` : `云函数「${fn.name}」已启用`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleDelete = async (fn: CloudFunction) => {
    if (!confirm(`确定要删除云函数「${fn.name}」吗？删除后客户端将无法调用。`)) return;
    try {
      await deleteCloudFunction(fn.id);
      setSuccess('云函数已删除');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  };

  const openTest = (fn: CloudFunction) => {
    setTestFn(fn);
    setTestArgs('{\n  "a": 1,\n  "b": 2\n}');
    setTestResult(null);
    setTestError('');
  };

  const handleTest = async () => {
    if (!testFn) return;
    setTestError('');
    let args: unknown = {};
    try {
      args = testArgs.trim() ? JSON.parse(testArgs) : {};
    } catch {
      return setTestError('参数不是合法的 JSON');
    }
    setTesting(true);
    try {
      const res = await testCloudFunction(testFn.id, args);
      setTestResult(res);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '测试失败');
    } finally {
      setTesting(false);
    }
  };

  const openLogs = async (fn: CloudFunction) => {
    setLogFn(fn);
    setLogPage(1);
    setLogsLoading(true);
    try {
      const res = await getCloudFunctionLogs(fn.id, 1, 20);
      setLogs(res.data);
      setLogTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载日志失败');
    } finally {
      setLogsLoading(false);
    }
  };

  const loadMoreLogs = async () => {
    if (!logFn) return;
    const next = logPage + 1;
    setLogsLoading(true);
    try {
      const res = await getCloudFunctionLogs(logFn.id, next, 20);
      setLogs((prev) => [...prev, ...res.data]);
      setLogPage(next);
    } catch {
      /* ignore */
    } finally {
      setLogsLoading(false);
    }
  };

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => setSuccess('已复制到剪贴板'));

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={16} />
          {error}
          <button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-600">
            <X size={14} />
          </button>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <CheckCircle2 size={16} />
          {success}
          <button onClick={() => setSuccess('')} className="ml-auto text-emerald-400 hover:text-emerald-600">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 工具栏 */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={keyword}
          onChange={(e) => {
            setKeyword(e.target.value);
            setPage(1);
          }}
          placeholder="搜索名称 / 调用标识"
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary-light sm:w-64"
        />
        <span className="text-sm text-gray-400">共 {total} 个云函数</span>
      </div>

      {/* 列表 */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="overflow-x-auto">
        <table className="w-full min-w-max text-left text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-xs text-gray-500">
            <tr>
              <th className="px-4 py-3 font-medium">名称</th>
              <th className="px-4 py-3 font-medium">调用标识</th>
              <th className="px-4 py-3 font-medium">绑定应用</th>
              <th className="px-4 py-3 font-medium">超时</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">调用次数</th>
              <th className="px-4 py-3 font-medium">最近调用</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-gray-400">加载中...</td></tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-16 text-center">
                  <div className="text-gray-400">暂无云函数</div>
                  <button onClick={openCreate} className="mt-3 text-sm font-medium text-primary hover:underline">
                    点击创建第一个云函数
                  </button>
                </td>
              </tr>
            ) : (
              data.map((fn) => (
                <tr key={fn.id} className="transition-colors hover:bg-gray-50/60">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{fn.name}</div>
                    {fn.description && <div className="mt-0.5 max-w-[220px] truncate text-xs text-gray-400">{fn.description}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <code className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-600">{fn.fnKey}</code>
                    <button onClick={() => copy(fn.fnKey)} className="ml-1.5 text-gray-300 hover:text-gray-500" title="复制">
                      <Copy size={13} />
                    </button>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{fn.appName || fn.appId?.slice(0, 8) + '...'}</td>
                  <td className="px-4 py-3 text-gray-600">{fn.timeoutMs / 1000}s</td>
                  <td className="px-4 py-3">
                    {fn.status === 1 ? (
                      <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">启用</span>
                    ) : (
                      <span className="inline-block rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500">禁用</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-600">{fn.callCount}</td>
                  <td className="px-4 py-3 text-xs text-gray-400">{fn.lastCalledAt ? new Date(fn.lastCalledAt).toLocaleString() : '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openTest(fn)} className="rounded-lg p-2 text-gray-400 hover:bg-primary-light hover:text-primary" title="测试执行">
                        <Play size={15} />
                      </button>
                      <button onClick={() => openLogs(fn)} className="rounded-lg p-2 text-gray-400 hover:bg-primary-light hover:text-primary" title="调用日志">
                        <FileText size={15} />
                      </button>
                      <button onClick={() => openEdit(fn)} className="rounded-lg p-2 text-gray-400 hover:bg-primary-light hover:text-primary" title="编辑">
                        <Pencil size={15} />
                      </button>
                      <button onClick={() => handleToggle(fn)} className="rounded-lg p-2 text-gray-400 hover:bg-amber-50 hover:text-amber-600" title={fn.status === 1 ? '禁用' : '启用'}>
                        {fn.status === 1 ? <Ban size={15} /> : <Power size={15} />}
                      </button>
                      <button onClick={() => handleDelete(fn)} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600" title="删除">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
        {/* 分页 */}
        {total > pageSize && (
          <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3">
            <span className="text-xs text-gray-400">第 {page} / {Math.ceil(total / pageSize)} 页</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 disabled:opacity-40 hover:bg-gray-50">上一页</button>
              <button disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage(page + 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 disabled:opacity-40 hover:bg-gray-50">下一页</button>
            </div>
          </div>
        )}
      </div>

      {/* 创建/编辑弹窗 */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">{editing ? '编辑云函数' : '新建云函数'}</h2>
              <button onClick={() => setModalOpen(false)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>

            {createdKey && (
              <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-sm font-medium text-emerald-800">云函数创建成功！调用标识（调用接口时使用）：</p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="flex-1 rounded-lg bg-white border border-emerald-200 px-3 py-2 font-mono text-sm">{createdKey}</code>
                  <button onClick={() => copy(createdKey)} className="rounded-lg border border-emerald-300 p-2 text-emerald-600 hover:bg-emerald-100" title="复制">
                    <Copy size={15} />
                  </button>
                </div>
                <p className="mt-2 text-xs text-emerald-600">客户端需通过绑定应用的 AppID/AppSecret 签名后调用，请将调用标识告知客户端开发者。</p>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {formError && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{formError}</div>}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>函数名称 *</label>
                <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：价格计算" />
              </div>
              <div>
                <label className={labelClass}>绑定应用 *（调用时用该应用的密钥签名）</label>
                <select className={inputClass} value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })}>
                  <option value="">请选择应用</option>
                  {apps.map((a) => (
                    <option key={a.id} value={a.appId}>{a.name}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>说明</label>
                <input className={inputClass} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="函数用途说明（可选）" />
              </div>
              <div>
                <label className={labelClass}>超时时间（毫秒）</label>
                <select className={inputClass} value={form.timeoutMs} onChange={(e) => setForm({ ...form, timeoutMs: Number(e.target.value) })}>
                  <option value={1000}>1 秒</option>
                  <option value={3000}>3 秒</option>
                  <option value={5000}>5 秒</option>
                  <option value={10000}>10 秒</option>
                  <option value={30000}>30 秒</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>状态</label>
                <select className={inputClass} value={form.status} onChange={(e) => setForm({ ...form, status: Number(e.target.value) })}>
                  <option value={1}>启用</option>
                  <option value={0}>禁用</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>函数代码 *</label>
                <textarea
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab') {
                      e.preventDefault();
                      const el = e.target as HTMLTextAreaElement;
                      const { selectionStart, selectionEnd, value } = el;
                      const next = value.slice(0, selectionStart) + '  ' + value.slice(selectionEnd);
                      setForm({ ...form, code: next });
                      requestAnimationFrame(() => {
                        el.selectionStart = el.selectionEnd = selectionStart + 2;
                      });
                    }
                  }}
                  spellCheck={false}
                  className="h-64 w-full rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-xs leading-relaxed text-gray-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary-light"
                />
                <p className="mt-1 text-xs text-gray-400">
                  以 <code className="rounded bg-gray-100 px-1">module.exports = async (ctx) =&gt; {"{...}"}</code> 导出；可用 ctx.input / ctx.query / ctx.http / ctx.log
                </p>
              </div>
            </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setModalOpen(false)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">取消</button>
              <button onClick={handleSave} disabled={saving} className="rounded-lg bg-primary px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60">
                {saving ? '保存中...' : editing ? '保存修改' : '创建'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 测试弹窗 */}
      {testFn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">测试执行：{testFn.name}</h2>
              <button onClick={() => setTestFn(null)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>
            <label className={labelClass}>参数（JSON）</label>
            <textarea
              value={testArgs}
              onChange={(e) => setTestArgs(e.target.value)}
              spellCheck={false}
              className="h-36 w-full rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-xs text-gray-800 outline-none focus:border-primary"
            />
            {testError && <div className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{testError}</div>}
            <button onClick={handleTest} disabled={testing} className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-60">
              <Play size={15} />
              {testing ? '执行中...' : '执行'}
            </button>
            {testResult && (
              <div className="mt-4">
                <div className="mb-2 flex items-center gap-2">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${testResult.code === 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                    {testResult.code === 0 ? '执行成功' : String(testResult.code)}
                  </span>
                  {testResult.message && <span className="text-xs text-red-500">{testResult.message}</span>}
                </div>
                <pre className="max-h-56 overflow-auto rounded-lg border border-gray-200 bg-gray-900 p-3 font-mono text-xs leading-relaxed text-emerald-300">
                  {JSON.stringify(testResult.data ?? null, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 日志弹窗 */}
      {logFn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">调用日志：{logFn.name}</h2>
              <button onClick={() => setLogFn(null)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>
            <div className="flex-1 space-y-2 overflow-auto">
              {logsLoading && logs.length === 0 ? (
                <div className="py-10 text-center text-gray-400">加载中...</div>
              ) : logs.length === 0 ? (
                <div className="py-10 text-center text-gray-400">暂无调用记录</div>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50/50 px-3 py-2.5">
                    <div className="mt-0.5">{statusBadge(log.status)}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <span className="font-mono">{log.appId ? log.appId.slice(0, 8) + '...' : '—'}</span>
                        <span className="text-gray-300">·</span>
                        <span>{log.latencyMs}ms</span>
                        <span className="text-gray-300">·</span>
                        <span>{new Date(log.createdAt).toLocaleString()}</span>
                      </div>
                      {log.errorMsg && <div className="mt-1 break-all font-mono text-xs text-red-500">{log.errorMsg}</div>}
                    </div>
                  </div>
                ))
              )}
            </div>
            {logs.length < logTotal && (
              <button onClick={loadMoreLogs} disabled={logsLoading} className="mt-3 w-full rounded-lg border border-gray-200 py-2 text-sm text-gray-500 hover:bg-gray-50 disabled:opacity-50">
                {logsLoading ? '加载中...' : `加载更多（${logs.length}/${logTotal}）`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
