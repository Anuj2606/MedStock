import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import { formatIstTimestamp } from '../utils/batchStatus.js';

const supplierOrderUrl = new URL(window.location.href);
const supplierOrderToken = supplierOrderUrl.searchParams.get('token') || '';
if (
  supplierOrderUrl.pathname.replace(/\/+$/, '') === '/supplier/order'
  && supplierOrderUrl.searchParams.has('token')
) {
  supplierOrderUrl.searchParams.delete('token');
  const remainingQuery = supplierOrderUrl.searchParams.toString();
  window.history.replaceState(
    {},
    '',
    `${supplierOrderUrl.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${supplierOrderUrl.hash}`,
  );
}

function formatOrderDate(value) {
  return value ? formatIstTimestamp(value) : '—';
}

export default function SupplierOrder() {
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(supplierOrderToken));
  const [dispatching, setDispatching] = useState(false);
  const [dispatched, setDispatched] = useState(false);
  const [error, setError] = useState(!supplierOrderToken);
  const loaded = useRef(false);

  useEffect(() => {
    if (!supplierOrderToken || loaded.current) return;
    loaded.current = true;

    api(`/supplier/orders?token=${encodeURIComponent(supplierOrderToken)}`)
      .then(({ order: supplierOrder }) => setOrder(supplierOrder))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  async function markDispatched() {
    setDispatching(true);
    setError(false);
    try {
      await api('/supplier/orders/dispatch', {
        method: 'POST',
        body: { token: supplierOrderToken },
      });
      setDispatched(true);
    } catch {
      setError(true);
    } finally {
      setDispatching(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-6">
      <section className="w-full max-w-lg rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-sm">
        <h1 className="font-headline text-[24px] font-bold leading-8 text-on-surface">
          Supplier order
        </h1>
        {loading ? (
          <SkeletonRows rows={4} label="Loading order details…" />
        ) : error && !order ? (
          <p className="mt-4 font-body text-body-md text-on-surface-variant" role="alert">
            This order is unavailable. The link may be invalid, expired, or already used.
          </p>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-surface-container-low p-4 font-body text-body-md">
              {(Array.isArray(order.lines) && order.lines.length > 0
                ? order.lines
                : [{ medicineName: order.medicineName, batchNo: order.batchNo, quantity: order.quantity }]
              ).map((line, index) => (
                <Fragment key={`${line.batchNo}-${index}`}>
                  <dt className="text-on-surface-variant">Medicine</dt>
                  <dd className="text-right font-medium text-on-surface">{line.medicineName}</dd>
                  <dt className="text-on-surface-variant">Batch</dt>
                  <dd className="text-right font-medium text-on-surface">{line.batchNo}</dd>
                  <dt className="text-on-surface-variant">Quantity</dt>
                  <dd className="text-right font-medium text-on-surface">{line.quantity}</dd>
                </Fragment>
              ))}
              <dt className="text-on-surface-variant">Order date</dt>
              <dd className="text-right font-medium text-on-surface">
                {formatOrderDate(order.orderDate)}
              </dd>
            </dl>
            {dispatched ? (
              <p className="mt-4 rounded-md border border-success/30 bg-success-container px-3 py-2 font-label text-label-sm text-on-success-container" role="status">
                Thank you, dispatch recorded.
              </p>
            ) : (
              <>
                {error && (
                  <ErrorMessage
                    error={{ message: 'We could not confirm dispatch. Please try again.' }}
                  />
                )}
                <button
                  type="button"
                  className="button-primary mt-4 w-full"
                  onClick={markDispatched}
                  disabled={dispatching}
                >
                  {dispatching && <Spinner />}
                  {dispatching ? 'Marking dispatched…' : 'Mark as dispatched'}
                </button>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
