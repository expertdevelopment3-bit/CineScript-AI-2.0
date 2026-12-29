import { useEffect, useState } from 'react';
import { Clapperboard, RefreshCw, WifiOff } from 'lucide-react';
import { ApiError, createStudioApi } from '../../api/client';
import { useEditorStore } from '../../store/editor-store';
import { Button } from '../ui/button';
import { Input, Label, Panel } from '../ui/controls';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { apiBaseUrl, setApiBaseUrl, authToken, currentUser, setAuth } = useEditorStore();
  const [status, setStatus] = useState<'checking' | 'disconnected' | 'unauthenticated' | 'authenticated'>('checking');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [email, setEmail] = useState('owner@cinescript.local');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const checkBackendAndSession = async () => {
    setStatus('checking');
    setErrorMsg(null);
    const api = createStudioApi(apiBaseUrl);
    try {
      await api.getHealth();
    } catch (err) {
      setStatus('disconnected');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach backend');
      return;
    }

    try {
      const res = await api.me();
      setAuth(authToken, res.user);
      setStatus('authenticated');
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        setStatus('disconnected');
        setErrorMsg(err.message);
      } else {
        setStatus('unauthenticated');
      }
    }
  };

  useEffect(() => {
    checkBackendAndSession();
  }, [apiBaseUrl]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const api = createStudioApi(apiBaseUrl);
      const res = await api.login(email, password);
      setAuth(res.token, res.user);
      setStatus('authenticated');
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        setStatus('disconnected');
      }
      setErrorMsg(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#0b0c0e] text-[#f1f2f4] flex items-center justify-center p-6">
        <div className="text-sm text-[#8f96a3]">Connecting to CineScript AI 2.0 backend...</div>
      </div>
    );
  }

  if (status === 'disconnected') {
    return (
      <div className="min-h-screen bg-[#0b0c0e] text-[#f1f2f4] flex items-center justify-center p-6">
        <Panel className="max-w-md w-full p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-[#2b1318] border border-[#591c27] text-[#fb7185]">
              <WifiOff className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#f1f2f4]">Backend disconnected</h1>
              <p className="text-xs text-[#8f96a3]">
                The NestJS API is unreachable. Static mock fallback is disabled.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded border border-[#591c27] bg-[#241014] p-3 text-xs text-[#fda4af]">
              {errorMsg}
            </div>
          )}

          <div>
            <Label htmlFor="gate-api-url">Backend API Base URL</Label>
            <Input
              id="gate-api-url"
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <Button className="w-full" onClick={checkBackendAndSession}>
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </Button>
        </Panel>
      </div>
    );
  }

  if (status === 'unauthenticated' || !currentUser) {
    return (
      <div className="min-h-screen bg-[#0b0c0e] text-[#f1f2f4] flex items-center justify-center p-6">
        <Panel className="max-w-md w-full p-6 space-y-5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-[#c81e37] text-white">
              <Clapperboard className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-semibold text-[#f1f2f4]">CineScript AI 2.0</h1>
              <p className="text-xs text-[#8f96a3]">Owner sign-in required</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <Label htmlFor="login-email">Owner Email</Label>
              <Input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="login-pass">Password</Label>
              <Input
                id="login-pass"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {errorMsg && (
              <div className="rounded border border-[#591c27] bg-[#241014] p-2.5 text-xs text-[#fda4af]">
                {errorMsg}
              </div>
            )}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </Panel>
      </div>
    );
  }

  return <>{children}</>;
}
