import { useCallback, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import Spinner from '../components/Spinner.jsx';
import { fieldErrorsFromApi, isBlank, useFormErrors } from '../utils/forms.js';

export default function Login({ onLogin }) {
  const [mode, setMode] = useState(() =>
    new URLSearchParams(window.location.search).get('forgot') === '1' ? 'forgot' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [credentialFieldsEnabled, setCredentialFieldsEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');

  const signingUp = mode === 'signup';
  const requestingReset = mode === 'forgot';

  function selectMode(nextMode) {
    if (loading) return;
    setMode(nextMode);
    clearErrors();
    setError(null);
    setNotice('');
  }

  const validate = useCallback((values) => {
    const found = {};
    if (signingUp && isBlank(values.name)) found.name = 'Enter your full name.';
    if (isBlank(values.email)) found.email = 'Enter your email address.';
    else if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) found.email = 'Enter a valid email address, like name@example.com.';
    if (!requestingReset) {
      if (!values.password) found.password = 'Enter your password.';
      else if (signingUp && values.password.length < 6) found.password = 'Use at least 6 characters.';
    }
    return found;
  }, [signingUp, requestingReset]);
  const { errors, setErrors, validateAll, checkField, clearErrors } = useFormErrors(validate);
  const values = { name, email, password };

  function changed(setter, field) {
    return (event) => {
      setter(event.target.value);
      if (errors[field]) checkField(field, { ...values, [field]: event.target.value });
    };
  }

  async function submit(event) {
    event.preventDefault();
    if (!validateAll(values, event.currentTarget)) return;
    setLoading(true);
    setError(null);
    setNotice('');
    try {
      if (requestingReset) {
        const result = await api('/auth/forgot-password', {
          method: 'POST',
          body: { email },
        });
        setNotice(result.message);
        return;
      }

      const { token } = await api(signingUp ? '/auth/signup' : '/auth/login', {
        method: 'POST',
        body: signingUp ? { name, email, password } : { email, password },
      });
      onLogin(token);
    } catch (requestError) {
      const serverFields = fieldErrorsFromApi(requestError);
      if (Object.keys(serverFields).length > 0) setErrors(serverFields);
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
          hidden={requestingReset}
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
            {requestingReset
              ? 'Reset your password'
              : signingUp ? 'Create owner account' : 'Welcome back'}
          </h1>
          <p className="mt-0.5 font-body text-body-md text-on-surface-variant">
            {requestingReset
              ? 'Enter the email associated with your account to receive a reset link.'
              : signingUp
                ? 'Create an account to manage stock, sales, and restocks.'
                : 'Sign in to manage stock, sales, and restocks.'}
          </p>
        </div>

        <form className="flex flex-col gap-3" onSubmit={submit} autoComplete="off" noValidate>
          {signingUp && !requestingReset && (
            <Field
              label="Full name"
              name="name"
              error={errors.name}
              onBlur={() => checkField('name', values)}
              type="text"
              autoComplete="name"
              maxLength="100"
              placeholder="e.g. Rajesh Sharma"
              value={name}
              onChange={changed(setName, 'name')}
            />
          )}
          <Field
            label="Email"
            name="email"
            error={errors.email}
            onBlur={() => checkField('email', values)}
            type="email"
            autoComplete="off"
            placeholder="Enter email"
            readOnly={!credentialFieldsEnabled}
            onFocus={() => setCredentialFieldsEnabled(true)}
            value={email}
            onChange={changed(setEmail, 'email')}
          />
          {!requestingReset && (
            <PasswordInput
              label="Password"
              name="password"
              error={errors.password}
              onBlur={() => checkField('password', values)}
              autoComplete="off"
              placeholder="Enter password"
              readOnly={!credentialFieldsEnabled}
              onFocus={() => setCredentialFieldsEnabled(true)}
              minLength={signingUp ? 6 : undefined}
              maxLength={signingUp ? 72 : undefined}
              hint={signingUp ? 'Use at least 6 characters.' : undefined}
              value={password}
              onChange={changed(setPassword, 'password')}
            />
          )}

          <ErrorMessage error={error} />
          {notice && (
            <p
              className="rounded-md border border-success/30 bg-success-container px-3 py-2 font-label text-label-sm text-on-success-container"
              role="status"
            >
              {notice}
            </p>
          )}

          <button className="button-primary mt-1 w-full" type="submit" disabled={loading}>
            {loading && <Spinner />}
            {loading
              ? requestingReset
                ? 'Sending request…'
                : signingUp ? 'Creating account…' : 'Signing in…'
              : requestingReset
                ? 'Send reset link'
                : signingUp ? 'Sign up' : 'Log in'}
          </button>
        </form>

        <div className="mt-3 text-center font-body text-body-md">
          {requestingReset ? (
            <button
              className="rounded px-1 text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              type="button"
              onClick={() => selectMode('login')}
              disabled={loading}
            >
              Back to log in
            </button>
          ) : !signingUp && (
            <button
              className="rounded px-1 text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              type="button"
              onClick={() => selectMode('forgot')}
              disabled={loading}
            >
              Forgot password?
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
