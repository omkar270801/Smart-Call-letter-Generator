import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { authApi } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';

export function LoginPage() {
  const [username, setUsername] = useState('admin@iimmumbai.ac.in');
  const [password, setPassword] = useState('admin123');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaCode, setCaptchaCode] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const setUser = useAppStore((s) => s.setUser);

  const refreshCaptcha = async () => {
    try {
      const res = await authApi.getCaptcha(captchaId || undefined);
      setCaptchaId(res.data.captchaId);
      setCaptchaCode(res.data.captchaCode);
      setCaptchaInput('');
    } catch {
      setError('Unable to load CAPTCHA. Please try again.');
    }
  };

  useEffect(() => {
    void refreshCaptcha();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await authApi.login(username, password, captchaId, captchaInput);
      sessionStorage.setItem('token', res.data.token);
      setUser(res.data.user);
      navigate('/');
    } catch (err: any) {
      const serverMessage = err?.response?.data?.message;
      setError(serverMessage || 'Invalid credentials. Default: admin@iimmumbai.ac.in / admin123');
      if (serverMessage === 'Invalid CAPTCHA') {
        await refreshCaptcha();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/5 via-background to-primary/10 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <img
            src="/images/iim-logo.jpeg"
            alt="IIM Mumbai logo"
            className="mx-auto mb-4 h-24 w-auto object-contain"
          />
          <CardTitle className="text-2xl">Smart Call Letter Generator</CardTitle>
          <CardDescription>Admin login for IIM Mumbai HR Department</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input id="username" type="text" value={username} onChange={(e) => setUsername(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="captcha-input">Captcha Code</Label>
              <div className="flex items-center gap-2">
                <span className="min-w-[7rem] rounded-md border bg-muted px-3 py-2 text-center font-mono text-lg font-semibold tracking-widest" aria-label="CAPTCHA code">
                  {captchaCode || '------'}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => void refreshCaptcha()}
                  aria-label="Refresh CAPTCHA"
                  title="Refresh CAPTCHA"
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
              <Input
                id="captcha-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                pattern="[0-9]{6}"
                value={captchaInput}
                onChange={(e) => setCaptchaInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                aria-describedby={error ? 'login-error' : undefined}
              />
            </div>
            {error && <p id="login-error" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
