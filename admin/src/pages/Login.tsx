import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Loader, ShieldCheck } from 'lucide-react';
import { login, setToken } from '../api';
import ChangePasswordModal from '../components/ChangePasswordModal';
import { useAuth } from '../auth';

export default function Login() {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forceChange, setForceChange] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setError('请输入账号');
      return;
    }
    if (!password) {
      setError('请输入密码');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await login(username.trim(), password);
      setToken(res.token);
      if (res.admin.mustChangePassword === 1) {
        // 首次登录，强制修改密码
        setLoginPassword(password);
        setForceChange(true);
      } else {
        await refresh();
        navigate('/');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查账号密码或后端服务');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'block w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors';

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 p-4">
      <div className="w-full max-w-md">
        <div className="rounded-2xl bg-white p-8 shadow-2xl">
          {/* Header */}
          <div className="mb-8 text-center">
            <img src="/favicon.svg" alt="A盾" className="mx-auto mb-4 h-20 w-20 rounded-2xl shadow-lg" />
            <h1 className="text-2xl font-bold text-gray-900">A盾卡密管理系统</h1>
            <p className="mt-2 text-sm text-gray-500">A级防护，一盾守密</p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">账号</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="输入您的账号"
                className={inputClass}
                autoFocus
                autoComplete="username"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">密码</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入您的密码"
                className={inputClass}
                autoComplete="current-password"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading && <Loader size={16} className="animate-spin" />}
              {loading ? '验证中...' : '登 录'}
            </button>
          </form>

          <div className="mt-6 flex items-start gap-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-500">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-primary" />
            <span>请使用平台开通的账号登录。首次登录后请及时修改密码，保障账号安全。</span>
          </div>
        </div>
      </div>

      {/* 首次登录强制改密 */}
      <ChangePasswordModal
        open={forceChange}
        onClose={() => {}}
        initialOldPassword={loginPassword}
        onSuccess={async () => {
          await refresh();
          navigate('/');
        }}
      />
    </div>
  );
}
