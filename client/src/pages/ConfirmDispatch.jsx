import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';

const confirmUrl = new URL(window.location.href);
const dispatchToken = confirmUrl.searchParams.get('token') || '';
if (
  confirmUrl.pathname.replace(/\/+$/, '') === '/confirm-dispatch'
  && confirmUrl.searchParams.has('token')
) {
  confirmUrl.searchParams.delete('token');
  const remainingQuery = confirmUrl.searchParams.toString();
  window.history.replaceState(
    {},
    '',
    `${confirmUrl.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${confirmUrl.hash}`,
  );
}

export default function ConfirmDispatch() {
  const [status, setStatus] = useState(dispatchToken ? 'loading' : 'error');
  const started = useRef(false);

  useEffect(() => {
    if (!dispatchToken || started.current) return;
    started.current = true;

    api('/restock/confirm-dispatch', {
      method: 'POST',
      body: { token: dispatchToken },
    })
      .then(() => setStatus('success'))
      .catch(() => setStatus('error'));
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-6">
      <section className="w-full max-w-md rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm">
        <h1 className="font-headline text-[24px] font-bold leading-8 text-on-surface">
          Confirm dispatch
        </h1>
        {status === 'loading' ? (
          <p className="mt-4 font-body text-body-md text-on-surface-variant" role="status">
            Confirming dispatch…
          </p>
        ) : status === 'success' ? (
          <p className="mt-4 font-body text-body-md text-on-surface-variant" role="status">
            Dispatch confirmed. Thank you.
          </p>
        ) : (
          <p className="mt-4 font-body text-body-md text-on-surface-variant" role="alert">
            This dispatch confirmation is invalid, expired, or has already been used.
          </p>
        )}
      </section>
    </main>
  );
}
