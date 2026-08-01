import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { LogoMark, Wordmark } from '../components/Logo';
import './AuthPage.css';

export function AuthPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Set on a successful registration — the account still needs email
  // verification + admin approval, so this replaces the form instead of
  // navigating anywhere.
  const [registeredMessage, setRegisteredMessage] = useState<string | null>(null);
  const { login, register, sessionExpired } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        navigate('/dashboard');
      } else {
        const message = await register(email, password);
        setRegisteredMessage(message);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  }

  function backToSignIn() {
    setRegisteredMessage(null);
    setMode('login');
    setPassword('');
  }

  if (registeredMessage) {
    return (
      <div className="auth-page">
        <div className="auth-card card">
          <div className="auth-brand">
            <span className="sidebar-brand-mark">
              <LogoMark />
            </span>
            <span className="auth-brand-name">
              <Wordmark />
            </span>
          </div>
          <h1 className="auth-title">Check your email</h1>
          <p className="auth-subtitle">{registeredMessage}</p>
          <p className="auth-subtitle">
            Once you verify your email, an admin will review your request — you'll be able to sign in after
            it's approved.
          </p>
          <button className="btn btn-primary auth-submit" onClick={backToSignIn}>
            Back to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-card card">
        <div className="auth-brand">
          <span className="sidebar-brand-mark">
            <LogoMark />
          </span>
          <span className="auth-brand-name">
            <Wordmark />
          </span>
        </div>
        <h1 className="auth-title">{mode === 'login' ? 'Sign in' : 'Create your account'}</h1>
        <p className="auth-subtitle">
          {mode === 'login' ? 'Connect and manage your data sources.' : 'Start connecting your SQL Server data.'}
        </p>

        {error ? (
          <div className="banner banner-error">{error}</div>
        ) : (
          sessionExpired && (
            <div className="banner banner-error">Your session expired — please sign in again.</div>
          )
        )}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>
          <button className="btn btn-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="auth-switch">
          {mode === 'login' ? (
            <>
              Don&apos;t have an account?{' '}
              <button className="link-btn" onClick={() => setMode('register')}>
                Register
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button className="link-btn" onClick={() => setMode('login')}>
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
