import { useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { token } = await api(mode === 'signup' ? '/auth/signup' : '/auth/login', {
        method: 'POST',
        body: mode === 'signup' ? { name, email, password } : { email, password },
      });
      onLogin(token);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }

  function toggleMode() {
    setMode((current) => (current === 'login' ? 'signup' : 'login'));
    setError(null);
  }

  const signingUp = mode === 'signup';

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-xl font-bold text-leaf">M</div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-leaf">MedStock</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">
            {signingUp ? 'Create your account' : 'Welcome back'}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {signingUp ? 'Sign up to manage pharmacy stock and expiry dates.' : 'Sign in to manage pharmacy stock and expiry dates.'}
          </p>
        </div>
        <form className="space-y-5" onSubmit={submit}>
          {signingUp && (
            <Field
              label="Name"
              type="text"
              autoComplete="name"
              maxLength="100"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          <Field
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Field
            label="Password"
            type="password"
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            minLength={signingUp ? 6 : undefined}
            maxLength={signingUp ? 72 : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {signingUp && <p className="-mt-3 text-xs text-muted">Use at least 6 characters.</p>}
          <ErrorMessage error={error} />
          <button className="button-primary w-full" type="submit" disabled={loading}>
            {loading ? signingUp ? 'Creating account…' : 'Signing in…' : signingUp ? 'Sign up' : 'Log in'}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-muted">
          {signingUp ? 'Already have an account?' : 'New to MedStock?'}{' '}
          <button
            className="font-semibold text-leaf underline-offset-2 hover:underline"
            type="button"
            onClick={toggleMode}
            disabled={loading}
          >
            {signingUp ? 'Log in' : 'Sign up'}
          </button>
        </p>
      </section>
    </main>
  );
}
