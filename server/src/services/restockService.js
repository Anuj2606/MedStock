import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { Medicine } from '../models/Medicine.js';
import { RestockDraft } from '../models/RestockDraft.js';
import { sendRestockEmail } from './emailService.js';

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function draftMessage(medicine, quantity) {
  const supplier = medicine.supplierName || 'Supplier';
  return `Hello ${supplier},\n\nPlease restock ${medicine.name} (batch ${medicine.batchNo}) with ${quantity} units.\n\nThank you,\nMedStock`;
}

function assertCanTransition(order, eventStatus) {
  const allowed = {
    created: order.status === 'drafted' && order.events.length === 0,
    sent: order.status === 'drafted',
    dispatched: order.status === 'sent',
    cancelled: order.status === 'drafted',
  };
  if (!allowed[eventStatus]) {
    const alreadyDispatched = order.status === 'dispatched';
    throw createServiceError(
      409,
      alreadyDispatched ? 'ORDER_ALREADY_DISPATCHED' : 'INVALID_ORDER_STATUS',
      alreadyDispatched
        ? 'Dispatched orders cannot change status'
        : 'This order cannot change to the requested status',
    );
  }
}

export async function appendEvent(order, status, by) {
  assertCanTransition(order, status);
  const at = new Date();
  order.status = status === 'created' ? 'drafted' : status;
  order.events.push({
    status,
    at,
    by,
    note: {
      created: 'Draft created',
      sent: 'Restock order sent',
      dispatched: 'Order marked as dispatched',
      cancelled: 'Restock order cancelled',
    }[status],
  });
  return order.save();
}

function assertDrafted(order) {
  if (order.status === 'dispatched') {
    throw createServiceError(409, 'ORDER_ALREADY_DISPATCHED', 'Dispatched orders cannot change status');
  }
  if (order.status !== 'drafted') {
    throw createServiceError(409, 'ORDER_NOT_DRAFTED', 'Only drafted orders can be changed');
  }
}

function whatsappLink(phone, message) {
  if (!phone) {
    throw createServiceError(
      400,
      'SUPPLIER_PHONE_REQUIRED',
      'A supplier phone number is required for WhatsApp',
    );
  }

  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw createServiceError(
      400,
      'INVALID_SUPPLIER_PHONE',
      'Supplier phone number must include 8 to 15 digits',
    );
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export async function createRestockDraft(data, userId) {
  const medicine = await Medicine.findOne({ _id: data.medicineId, userId });
  if (!medicine) {
    throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
  }

  const order = new RestockDraft({
    ...data,
    userId,
    medicineName: medicine.name,
    batchNo: medicine.batchNo,
    supplierName: medicine.supplierName || 'Supplier',
    supplierEmail: medicine.supplierEmail,
    lines: [{
      medicineId: medicine._id,
      medicineName: medicine.name,
      batchNo: medicine.batchNo,
      quantity: data.quantity,
    }],
    message: draftMessage(medicine, data.quantity),
  });
  await appendEvent(order, 'created', 'owner');
  return order;
}

export async function getRestockDraft(id, userId) {
  const order = await RestockDraft.findOne({ _id: id, userId });
  if (!order) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  return order;
}

export async function updateRestockDraft(id, { message }, userId) {
  const order = await RestockDraft.findOne({ _id: id, userId });
  if (!order) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  assertDrafted(order);
  order.message = message;
  return order.save();
}

export async function cancelRestockDraft(id, userId) {
  const order = await RestockDraft.findOne({ _id: id, userId });
  if (!order) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  assertDrafted(order);
  return appendEvent(order, 'cancelled', 'owner');
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export async function sendRestockDraft(id, { opened = false }, userId) {
  const order = await RestockDraft.findOne({ _id: id, userId });
  if (!order) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  assertDrafted(order);

  if (order.channel === 'email') {
    if (opened) {
      throw createServiceError(
        400,
        'INVALID_SEND_CONFIRMATION',
        'The opened confirmation is only valid for WhatsApp drafts',
      );
    }
    if (!order.supplierEmail) {
      throw createServiceError(
        400,
        'SUPPLIER_EMAIL_REQUIRED',
        'A supplier email address is required',
      );
    }

    const rawDispatchToken = randomBytes(32).toString('hex');
    const supplierOrderUrl = `${env.CLIENT_ORIGIN.replace(/\/$/, '')}/supplier/order?token=${encodeURIComponent(rawDispatchToken)}`;
    const safeSupplierOrderUrl = escapeHtml(supplierOrderUrl);
    const htmlMessage = escapeHtml(order.message).replace(/\r?\n/g, '<br>');

    await sendRestockEmail({
      to: order.supplierEmail,
      subject: `Restock request: ${order.medicineName}`,
      text: `${order.message}\n\nTrack or confirm this order: ${supplierOrderUrl}`,
      html: `<p>${htmlMessage}</p><p>Track or confirm this order: <a href="${safeSupplierOrderUrl}">${safeSupplierOrderUrl}</a></p>`,
    });

    order.dispatchTokenHash = createHash('sha256').update(rawDispatchToken).digest('hex');
    order.dispatchTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    order.sentAt = new Date();
    const sentOrder = await appendEvent(order, 'sent', 'owner');
    return { draft: sentOrder, link: null, requiresOpenConfirmation: false };
  }

  const medicine = await Medicine.findOne({ _id: order.medicineId, userId });
  if (!medicine) {
    throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
  }
  const link = whatsappLink(medicine.supplierPhone, order.message);
  if (!opened) {
    return { draft: order, link, requiresOpenConfirmation: true };
  }

  order.sentAt = new Date();
  const sentOrder = await appendEvent(order, 'sent', 'owner');
  return { draft: sentOrder, link, requiresOpenConfirmation: false };
}

export async function getRestockOrders(userId) {
  const orders = await RestockDraft.find({ userId })
    .select(
      'medicineId medicineName batchNo quantity supplierName lines status sentAt dispatchedAt events createdAt',
    )
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const legacyMedicineIds = orders
    .filter((order) => !Array.isArray(order.lines) || order.lines.length === 0)
    .map((order) => order.medicineId)
    .filter(Boolean);
  const medicines = legacyMedicineIds.length > 0
    ? await Medicine.find({ userId, _id: { $in: legacyMedicineIds } })
      .select('name batchNo supplierName')
      .lean()
    : [];
  const medicineById = new Map(
    medicines.map((medicine) => [medicine._id.toString(), medicine]),
  );

  return orders.map((order) => {
    const medicine = order.medicineId
      ? medicineById.get(order.medicineId.toString())
      : null;
    const lines = Array.isArray(order.lines) && order.lines.length > 0
      ? order.lines
      : [{
        medicineId: order.medicineId,
        medicineName: order.medicineName || medicine?.name || 'Medicine unavailable',
        batchNo: order.batchNo || medicine?.batchNo || '—',
        quantity: order.quantity,
      }];
    const events = Array.isArray(order.events) && order.events.length > 0
      ? order.events
      : [
        {
          status: 'created',
          at: order.createdAt,
          by: 'owner',
          note: 'Draft created',
        },
        ...(order.sentAt ? [{
          status: 'sent',
          at: order.sentAt,
          by: 'owner',
          note: 'Restock order sent',
        }] : []),
        ...(order.status === 'dispatched' ? [{
          status: 'dispatched',
          at: order.dispatchedAt || order.sentAt || order.createdAt,
          by: 'system',
          note: 'Legacy dispatch recorded',
        }] : []),
      ];

    return {
      ...order,
      supplierName: order.supplierName || medicine?.supplierName || 'Supplier',
      lines,
      events,
    };
  });
}

function supplierOrderUnavailable() {
  return createServiceError(404, 'SUPPLIER_ORDER_NOT_FOUND', 'Order unavailable');
}

export async function getSupplierOrder(token) {
  const dispatchTokenHash = createHash('sha256').update(token).digest('hex');
  const order = await RestockDraft.findOne({
    dispatchTokenHash,
    dispatchTokenExpiresAt: { $gt: new Date() },
    status: 'sent',
  }).select('lines sentAt status');
  if (!order) throw supplierOrderUnavailable();

  return {
    lines: order.lines.map(({ medicineName, batchNo, quantity }) => ({
      medicineName,
      batchNo,
      quantity,
    })),
    medicineName: order.lines[0].medicineName,
    batchNo: order.lines[0].batchNo,
    quantity: order.lines[0].quantity,
    orderDate: order.sentAt,
    status: order.status,
  };
}

function orderAlreadyDispatched() {
  return createServiceError(409, 'ORDER_ALREADY_DISPATCHED', 'Order has already been dispatched');
}

export async function dispatchSupplierOrder(token) {
  const dispatchTokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const order = await RestockDraft.findOne({
    dispatchTokenHash,
    dispatchTokenExpiresAt: { $gt: now },
    status: 'sent',
  }).select('+dispatchTokenHash +dispatchTokenExpiresAt');

  if (!order) {
    const alreadyDispatched = await RestockDraft.exists({
      dispatchTokenReplayHash: dispatchTokenHash,
      dispatchTokenReplayExpiresAt: { $gt: now },
      status: 'dispatched',
    });
    if (alreadyDispatched) throw orderAlreadyDispatched();
    throw supplierOrderUnavailable();
  }

  order.dispatchedAt = now;
  order.dispatchTokenReplayHash = order.dispatchTokenHash;
  order.dispatchTokenReplayExpiresAt = order.dispatchTokenExpiresAt;
  order.dispatchTokenHash = undefined;
  order.dispatchTokenExpiresAt = undefined;
  const dispatchedOrder = await appendEvent(order, 'dispatched', 'supplier');
  return { status: dispatchedOrder.status };
}
