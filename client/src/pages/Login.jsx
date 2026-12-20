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

  const signingUp = mode === 'signup';

  function selectMode(nextMode) {
    if (loading) return;
    setMode(nextMode);
    setError(null);
  }

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { token } = await api(signingUp ? '/auth/signup' : '/auth/login', {
        method: 'POST',
        body: signingUp ? { name, email, password } : { email, password },
      });
      onLogin(token);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex h-dvh items-center justify-center overflow-hidden bg-background px-4">
      <section className="w-full max-w-md rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-on-primary shadow-sm">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              local_pharmacy
            </span>
          </div>
          <div className="leading-tight">
            <p className="font-headline text-title-md text-on-surface">MedStock</p>
            <p className="font-body text-label-sm text-on-surface-variant">
              Pharmacy stock &amp; expiry tracker
            </p>
          </div>
        </div>

        <div
          className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-surface-container p-1"
          role="tablist"
          aria-label="Authentication mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!signingUp}
            disabled={loading}
            onClick={() => selectMode('login')}
            className={!signingUp
              ? 'rounded-md bg-surface-container-lowest px-3 py-1.5 font-label text-label-lg text-on-surface shadow-sm transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
              : 'rounded-md px-3 py-1.5 font-label text-label-lg text-on-surface-variant transition-colors duration-state-change hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={signingUp}
            disabled={loading}
            onClick={() => selectMode('signup')}
            className={signingUp
              ? 'rounded-md bg-surface-container-lowest px-3 py-1.5 font-label text-label-lg text-on-surface shadow-sm transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
              : 'rounded-md px-3 py-1.5 font-label text-label-lg text-on-surface-variant transition-colors duration-state-change hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
          >
            Sign up
          </button>
        </div>

        <div className="mb-4">
          <h1 className="font-headline text-[24px] font-bold leading-8 tracking-[-0.25px] text-on-surface">
            {signingUp ? 'Create owner account' : 'Welcome back'}
          </h1>
          <p className="mt-0.5 font-body text-body-md text-on-surface-variant">
            {signingUp
              ? 'Create an account to manage stock, sales, and restocks.'
              : 'Sign in to manage stock, sales, and restocks.'}
          </p>
        </div>

        <form className="flex flex-col gap-3" onSubmit={submit}>
          {signingUp && (
            <Field
              label="Full name"
              type="text"
              autoComplete="name"
              maxLength="100"
              placeholder="e.g. Rajesh Sharma"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          <Field
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="owner@medstock.in"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Field
            label="Password"
            type="password"
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            placeholder="••••••••"
            minLength={signingUp ? 6 : undefined}
            maxLength={signingUp ? 72 : undefined}
            hint={signingUp ? 'Use at least 6 characters.' : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />

          <ErrorMessage error={error} />

          <button className="button-primary mt-1 w-full" type="submit" disabled={loading}>
            {loading
              ? signingUp ? 'Creating account…' : 'Signing in…'
              : signingUp ? 'Sign up' : 'Log in'}
          </button>
        </form>
      </section>
    </main>
  );
}
