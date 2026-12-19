import { useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { token } = await api('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      onLogin(token);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-mint text-xl font-bold text-leaf">M</div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-leaf">MedStock</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Welcome back</h1>
          <p className="mt-2 text-sm text-muted">Sign in to manage pharmacy stock and expiry dates.</p>
        </div>
        <form className="space-y-5" onSubmit={submit}>
          <Field
            label="Email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <ErrorMessage error={error} />
          <button className="button-primary w-full" type="submit" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  );
}
