import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage, Loading } from '../components/Feedback.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import Spinner from '../components/Spinner.jsx';
import { useToast } from '../components/Toast.jsx';
import { friendlyMessage } from '../utils/errors.js';
import { fieldErrorsFromApi, isBlank, useFormErrors } from '../utils/forms.js';

function validateProfile(values) {
  const found = {};
  if (isBlank(values.name)) found.name = 'Enter your full name.';
  if (isBlank(values.email)) found.email = 'Enter your email address.';
  else if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) found.email = 'Enter a valid email address, like name@example.com.';
  return found;
}

function validatePassword(values) {
  const found = {};
  if (!values.currentPassword) found.currentPassword = 'Enter your current password.';
  if (!values.newPassword) found.newPassword = 'Enter a new password.';
  else if (values.newPassword.length < 8) found.newPassword = 'Use at least 8 characters.';
  return found;
}

export default function Account({ token, onTokenChange }) {
  const toast = useToast();
  const profileForm = useFormErrors(validateProfile);
  const passwordForm = useFormErrors(validatePassword);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [profileError, setProfileError] = useState(null);
  const [passwordError, setPasswordError] = useState(null);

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
    if (!profileForm.validateAll({ name, email }, event.currentTarget)) return;
    setSavingProfile(true);
    setProfileError(null);
    try {
      const { user } = await api('/auth/me', {
        token,
        method: 'PATCH',
        body: { name, email },
      });
      setName(user.name);
      setEmail(user.email);
      toast.success('Account details updated.');
    } catch (requestError) {
      profileForm.setErrors(fieldErrorsFromApi(requestError));
      setProfileError(requestError);
      toast.error(friendlyMessage(requestError));
    } finally {
      setSavingProfile(false);
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    if (!passwordForm.validateAll({ currentPassword, newPassword }, event.currentTarget)) return;
    setChangingPassword(true);
    setPasswordError(null);
    try {
      const result = await api('/auth/password', {
        token,
        method: 'PATCH',
        body: { currentPassword, newPassword },
      });
      // Other devices are signed out; keep this one signed in with the fresh token.
      if (result.token) onTokenChange?.(result.token);
      setCurrentPassword('');
      setNewPassword('');
      toast.success('Password changed successfully.');
    } catch (requestError) {
      passwordForm.setErrors(fieldErrorsFromApi(requestError));
      setPasswordError(requestError);
      toast.error(friendlyMessage(requestError));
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
            <form className="mt-4 flex flex-col gap-4" onSubmit={updateProfile} noValidate>
              <Field
                label="Full name"
                name="name"
                type="text"
                autoComplete="name"
                maxLength="100"
                error={profileForm.errors.name}
                onBlur={() => profileForm.checkField('name', { name, email })}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (profileForm.errors.name) profileForm.checkField('name', { name: event.target.value, email });
                }}
                disabled={savingProfile}
              />
              <Field
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                error={profileForm.errors.email}
                onBlur={() => profileForm.checkField('email', { name, email })}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (profileForm.errors.email) profileForm.checkField('email', { name, email: event.target.value });
                }}
                disabled={savingProfile}
              />
              <ErrorMessage error={profileError} quiet />
              <div>
                <button className="button-primary" type="submit" disabled={savingProfile}>
                  {savingProfile && <Spinner />}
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
          <form className="mt-4 flex flex-col gap-4" onSubmit={updatePassword} noValidate>
            <PasswordInput
              label="Current password"
              name="currentPassword"
              autoComplete="current-password"
              error={passwordForm.errors.currentPassword}
              onBlur={() => passwordForm.checkField('currentPassword', { currentPassword, newPassword })}
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
                if (passwordForm.errors.currentPassword) passwordForm.checkField('currentPassword', { currentPassword: event.target.value, newPassword });
              }}
              disabled={changingPassword}
            />
            <PasswordInput
              label="New password"
              name="newPassword"
              autoComplete="new-password"
              error={passwordForm.errors.newPassword}
              onBlur={() => passwordForm.checkField('newPassword', { currentPassword, newPassword })}
              hint="Use at least 8 characters."
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                if (passwordForm.errors.newPassword) passwordForm.checkField('newPassword', { currentPassword, newPassword: event.target.value });
              }}
              disabled={changingPassword}
            />
            <ErrorMessage error={passwordError} quiet />
            <div>
              <button className="button-primary" type="submit" disabled={changingPassword}>
                {changingPassword && <Spinner />}
                {changingPassword ? 'Changing password…' : 'Change password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
