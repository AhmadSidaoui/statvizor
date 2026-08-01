import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { LogoMark, Wordmark } from '../components/Logo';
import './AuthPage.css';

type State = { status: 'verifying' } | { status: 'done'; message: string } | { status: 'error'; message: string };

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [state, setState] = useState<State>({ status: 'verifying' });
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    if (!token) {
      setState({ status: 'error', message: 'This verification link is missing its token.' });
      return;
    }
    api
      .verifyEmail(token)
      .then((res) => setState({ status: 'done', message: res.message }))
      .catch((err) =>
        setState({
          status: 'error',
          message: err instanceof ApiError ? err.message : 'This verification link is invalid or has expired.',
        }),
      );
  }, [token]);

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
        <h1 className="auth-title">
          {state.status === 'verifying' ? 'Verifying…' : state.status === 'done' ? 'Email verified' : 'Verification failed'}
        </h1>
        {state.status !== 'verifying' && <p className="auth-subtitle">{state.message}</p>}
        {state.status !== 'verifying' && (
          <Link className="btn btn-primary auth-submit" to="/login">
            Back to sign in
          </Link>
        )}
      </div>
    </div>
  );
}
