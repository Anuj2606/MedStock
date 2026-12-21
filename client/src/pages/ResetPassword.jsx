import { useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import Spinner from '../components/Spinner.jsx';
import { fieldErrorsFromApi, useFormErrors } from '../utils/forms.js';

const resetUrl = new URL(window.location.href);
const resetToken = resetUrl.searchParams.get('token') || '';
if (
  resetUrl.pathname.replace(/\/+$/, '') === '/reset-password'
  && resetUrl.searchParams.has('token')
) {
  resetUrl.searchParams.delete('token');
  const remainingQuery = resetUrl.searchParams.toString();
  window.history.replaceState(
    {},
    '',
    `${resetUrl.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${resetUrl.hash}`,
  );
}

function validate(values) {
  if (!values.newPassword) return { newPassword: 'Enter a new password.' };
  if (values.newPassword.length < 6) return { newPassword: 'Use at least 6 characters.' };
  return {};
}

export default function ResetPassword() {
  const { errors, setErrors, validateAll, checkField } = useFormErrors(validate);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [complete, setComplete] = useState(false);
  const [invalidToken, setInvalidToken] = useState(!resetToken);

  async function submit(event) {
    event.preventDefault();
    if (!validateAll({ newPassword }, event.currentTarget)) return;
    setLoading(true);
    setError(null);
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword },
      });
      localStorage.removeItem('medstock-token');
      setComplete(true);
    } catch (requestError) {
      if (requestError.code === 'INVALID_OR_EXPIRED_RESET_TOKEN') {
        setInvalidToken(true);
      } else {
        setErrors(fieldErrorsFromApi(requestError));
        setError(requestError);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-6">
      <section className="w-full max-w-md rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm">
        <h1 className="font-headline text-[24px] font-bold leading-8 text-on-surface">
          Reset your password
        </h1>

        {complete ? (
          <div className="mt-4 flex flex-col gap-4">
            <p className="font-body text-body-md text-on-surface-variant" role="status">
              Your password has been reset successfully.
            </p>
            <a className="button-primary text-center" href="/">
              Back to log in
            </a>
          </div>
        ) : invalidToken ? (
          <div className="mt-4 flex flex-col gap-4">
            <p className="font-body text-body-md text-on-surface-variant" role="alert">
              This password reset link is invalid, missing, or has expired.
            </p>
            <button
              className="button-primary w-full"
              type="button"
              onClick={() => window.location.assign('/?forgot=1')}
            >
              Request a new reset link
            </button>
          </div>
        ) : (
          <form className="mt-4 flex flex-col gap-4" onSubmit={submit} noValidate>
            <p className="font-body text-body-md text-on-surface-variant">
              Choose a new password for your account.
            </p>
            <PasswordInput
              label="New password"
              name="newPassword"
              autoComplete="new-password"
              maxLength="72"
              error={errors.newPassword}
              onBlur={() => checkField('newPassword', { newPassword })}
              hint="Use at least 6 characters."
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                if (errors.newPassword) checkField('newPassword', { newPassword: event.target.value });
              }}
              disabled={loading}
            />
            <ErrorMessage error={error} />
            <button className="button-primary w-full" type="submit" disabled={loading}>
              {loading && <Spinner />}
              {loading ? 'Resetting password…' : 'Reset password'}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
