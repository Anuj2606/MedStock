import { useId } from 'react';
import { formatIstTimestamp } from '../utils/batchStatus.js';
import {
  EVENT_ACTOR_LABEL,
  EVENT_LABEL,
  ORDER_STATUS_LABEL,
  orderBadgeVariant,
} from '../utils/orders.js';
import Modal from './Modal.jsx';
import StatusBadge from './StatusBadge.jsx';

function when(value) {
  return value ? formatIstTimestamp(value) : '—';
}

export default function OrderDetailModal({ order, onClose, onCancelOrder }) {
  const titleId = useId();
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const events = Array.isArray(order.events) ? order.events : [];

  return (
    <Modal titleId={titleId} title={`Order for ${order.supplierName}`} onClose={onClose} widthClass="max-w-2xl">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 font-body text-body-md sm:grid-cols-2">
        <div>
          <dt className="font-label text-label-sm text-on-surface-variant">Supplier</dt>
          <dd className="text-on-surface">{order.supplierName}</dd>
        </div>
        <div>
          <dt className="font-label text-label-sm text-on-surface-variant">Status</dt>
          <dd className="mt-0.5">
            <StatusBadge variant={orderBadgeVariant(order.status)}>
              {ORDER_STATUS_LABEL[order.status] || order.status}
            </StatusBadge>
          </dd>
        </div>
        <div>
          <dt className="font-label text-label-sm text-on-surface-variant">Sent</dt>
          <dd className="font-mono text-mono-md tabular-nums text-on-surface">{when(order.sentAt)}</dd>
        </div>
        <div>
          <dt className="font-label text-label-sm text-on-surface-variant">Dispatched</dt>
          <dd className="font-mono text-mono-md tabular-nums text-on-surface">{when(order.dispatchedAt)}</dd>
        </div>
      </dl>

      <h3 className="mt-4 font-title text-title-md text-on-surface">Medicines</h3>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse text-left">
          <thead>
            <tr className="border-b border-outline-variant font-label text-label-sm text-on-surface-variant">
              <th scope="col" className="py-1.5 pr-3">Medicine</th>
              <th scope="col" className="py-1.5 pr-3">Batch</th>
              <th scope="col" className="py-1.5 text-right">Quantity</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr
                key={`${line.medicineId}-${line.batchNo}-${index}`}
                className="border-b border-surface-container-high font-body text-body-md text-on-surface"
              >
                <td className="py-1.5 pr-3">{line.medicineName}</td>
                <td className="py-1.5 pr-3 font-mono text-mono-md">{line.batchNo}</td>
                <td className="py-1.5 text-right font-mono text-mono-md tabular-nums">{line.quantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-4 font-title text-title-md text-on-surface">Timeline</h3>
      {events.length === 0 ? (
        <p className="mt-1 font-body text-body-md text-on-surface-variant">No events recorded.</p>
      ) : (
        <ol className="mt-1 space-y-1.5">
          {events.map((event, index) => (
            <li
              key={`${event.status}-${event.at}-${index}`}
              className="rounded-md bg-surface-container-low px-3 py-1.5 font-body text-body-md text-on-surface"
            >
              <span className="font-label text-label-lg">
                {EVENT_LABEL[event.status] || event.status}
              </span>
              <span className="text-on-surface-variant">
                {' '}· {EVENT_ACTOR_LABEL[event.by] || event.by} ·{' '}
              </span>
              <span className="font-mono text-mono-sm tabular-nums">{when(event.at)}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-surface-container-high pt-3">
        {order.status === 'drafted' && (
          <button
            type="button"
            className="button-small-danger py-1.5"
            onClick={() => onCancelOrder(order)}
          >
            Cancel order
          </button>
        )}
        <button type="button" className="button-secondary" onClick={onClose} data-autofocus>
          Close
        </button>
      </div>
    </Modal>
  );
}
