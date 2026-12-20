import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';

function SuccessMessage({ children }) {
  if (!children) return null;
  return (
    <p
      className="rounded-md border border-success/30 bg-success-container px-3 py-2 font-label text-label-sm text-on-success-container"
      role="status"
    >
      {children}
    </p>
  );
}

export default function Account({ token }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [profileError, setProfileError] = useState(null);
  const [passwordError, setPasswordError] = useState(null);
  const [profileNotice, setProfileNotice] = useState('');
  const [passwordNotice, setPasswordNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setProfileError(null);
    api('/auth/me', { token })
      .then(({ user }) => {
        if (!active) return;
        setName(user.name);
        setEmail(user.email);
      })
      .catch((requestError) => {
        if (active) setProfileError(requestError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function updateProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileNotice('');
    try {
      const { user } = await api('/auth/me', {
        token,
        method: 'PATCH',
        body: { name, email },
      });
      setName(user.name);
      setEmail(user.email);
      setProfileNotice('Account details updated.');
    } catch (requestError) {
      setProfileError(requestError);
    } finally {
      setSavingProfile(false);
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordNotice('');
    try {
      await api('/auth/password', {
        token,
        method: 'PATCH',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordNotice('Password changed successfully.');
    } catch (requestError) {
      setPasswordError(requestError);
    } finally {
      setChangingPassword(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-6">
        <section>
          <h1 className="page-title">Account</h1>
          <p className="mt-1 font-body text-body-md text-on-surface-variant">
            Manage your account details and password.
          </p>
        </section>

        {loading ? (
          <Loading label="Loading account…" />
        ) : (
          <section className="surface-card">
            <h2 className="font-headline text-[18px] font-semibold text-on-surface">
              Account details
            </h2>
            <form className="mt-4 flex flex-col gap-4" onSubmit={updateProfile}>
              <Field
                label="Full name"
                type="text"
                autoComplete="name"
                maxLength="100"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={savingProfile}
              />
              <Field
                label="Email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={savingProfile}
              />
              <ErrorMessage error={profileError} />
              <SuccessMessage>{profileNotice}</SuccessMessage>
              <div>
                <button className="button-primary" type="submit" disabled={savingProfile}>
                  {savingProfile ? 'Saving…' : 'Save account details'}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="surface-card">
          <h2 className="font-headline text-[18px] font-semibold text-on-surface">
            Change password
          </h2>
          <form className="mt-4 flex flex-col gap-4" onSubmit={updatePassword}>
            <PasswordInput
              label="Current password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={changingPassword}
            />
            <PasswordInput
              label="New password"
              autoComplete="new-password"
              minLength="8"
              required
              hint="Use at least 8 characters."
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={changingPassword}
            />
            <ErrorMessage error={passwordError} />
            <SuccessMessage>{passwordNotice}</SuccessMessage>
            <div>
              <button className="button-primary" type="submit" disabled={changingPassword}>
                {changingPassword ? 'Changing password…' : 'Change password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
