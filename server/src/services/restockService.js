import { createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { Medicine } from '../models/Medicine.js';
import { RestockDraft } from '../models/RestockDraft.js';
import { RestockHistory } from '../models/RestockHistory.js';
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

async function getDraftAndMedicine(id, userId) {
  const draft = await RestockDraft.findOne({ _id: id, userId })
    .select('+dispatchTokenHash +dispatchTokenExpiresAt');
  if (!draft) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }

  const medicine = await Medicine.findOne({ _id: draft.medicineId, userId });
  if (!medicine) {
    throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
  }
  return { draft, medicine };
}

function assertDraftCanBeSent(draft) {
  if (draft.status === 'sent') {
    throw createServiceError(409, 'DRAFT_ALREADY_SENT', 'Restock draft has already been sent');
  }
}

function assertDraftCanBeDispatched(draft) {
  if (draft.status === 'dispatched') {
    throw createServiceError(
      409,
      'DRAFT_ALREADY_DISPATCHED',
      'Restock order has already been dispatched',
    );
  }
  if (draft.status !== 'sent') {
    throw createServiceError(
      400,
      'DRAFT_NOT_SENT',
      'Only sent restock drafts can be dispatched',
    );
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

  const draft = await RestockDraft.create({
    ...data,
    userId,
    message: draftMessage(medicine, data.quantity),
  });
  return draft;
}

export async function getRestockDraft(id, userId) {
  const draft = await RestockDraft.findOne({ _id: id, userId });
  if (!draft) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  return draft;
}

export async function updateRestockDraft(id, { message }, userId) {
  const draft = await RestockDraft.findOne({ _id: id, userId });
  if (!draft) {
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  if (draft.status === 'sent') {
    throw createServiceError(409, 'DRAFT_ALREADY_SENT', 'Sent restock drafts cannot be edited');
  }

  const updatedDraft = await RestockDraft.findOneAndUpdate(
    { _id: id, userId },
    { $set: { message } },
    { new: true, runValidators: true },
  );
  if (!updatedDraft) {
    const currentDraft = await RestockDraft.findOne({ _id: draft._id, userId });
    if (!currentDraft) {
      throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
    }
    if (currentDraft.status === 'sent') {
      throw createServiceError(409, 'DRAFT_ALREADY_SENT', 'Sent restock drafts cannot be edited');
    }
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  return updatedDraft;
}

async function markDraftSent(draft, userId, dispatchToken = null) {
  const sentAt = new Date();
  const updates = { status: 'sent', sentAt };
  if (dispatchToken) Object.assign(updates, dispatchToken);
  const updatedDraft = await RestockDraft.findOneAndUpdate(
    { _id: draft._id, userId, status: 'drafted' },
    { $set: updates },
    { new: true, runValidators: true },
  );
  if (!updatedDraft) {
    const currentDraft = await RestockDraft.findOne({ _id: draft._id, userId });
    if (!currentDraft) {
      throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
    }
    assertDraftCanBeSent(currentDraft);
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  return updatedDraft;
}

async function createSentHistory(draft, medicine, userId, sentAt) {
  return RestockHistory.create({
    userId,
    draftId: draft._id,
    supplierName: medicine.supplierName || 'Supplier',
    supplierEmail: medicine.supplierEmail,
    medicineId: medicine._id,
    medicineName: medicine.name,
    quantity: draft.quantity,
    channel: draft.channel,
    status: 'sent',
    sentAt,
  });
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
  const { draft, medicine } = await getDraftAndMedicine(id, userId);
  assertDraftCanBeSent(draft);

  if (draft.channel === 'email') {
    if (opened) {
      throw createServiceError(
        400,
        'INVALID_SEND_CONFIRMATION',
        'The opened confirmation is only valid for WhatsApp drafts',
      );
    }
    if (!medicine.supplierEmail) {
      throw createServiceError(
        400,
        'SUPPLIER_EMAIL_REQUIRED',
        'A supplier email address is required',
      );
    }

    const rawDispatchToken = randomBytes(32).toString('hex');
    const dispatchTokenHash = createHash('sha256').update(rawDispatchToken).digest('hex');
    const dispatchTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const clientOrigin = env.CLIENT_ORIGIN.replace(/\/$/, '');
    const supplierOrderUrl = `${clientOrigin}/supplier/order?token=${encodeURIComponent(rawDispatchToken)}`;
    const safeSupplierOrderUrl = escapeHtml(supplierOrderUrl);
    const htmlMessage = escapeHtml(draft.message).replace(/\r?\n/g, '<br>');
    await sendRestockEmail({
      to: medicine.supplierEmail,
      subject: `Restock request: ${medicine.name}`,
      text: `${draft.message}\n\nTrack or confirm this order: ${supplierOrderUrl}`,
      html: `<p>${htmlMessage}</p><p>Track or confirm this order: <a href="${safeSupplierOrderUrl}">${safeSupplierOrderUrl}</a></p>`,
    });
    const sentDraft = await markDraftSent(draft, userId, {
      dispatchTokenHash,
      dispatchTokenExpiresAt,
    });
    await createSentHistory(draft, medicine, userId, sentDraft.sentAt);
    return { draft: sentDraft, link: null, requiresOpenConfirmation: false };
  }

  const link = whatsappLink(medicine.supplierPhone, draft.message);
  if (!opened) {
    return { draft, link, requiresOpenConfirmation: true };
  }

  const sentDraft = await markDraftSent(draft, userId);
  await createSentHistory(draft, medicine, userId, sentDraft.sentAt);
  return { draft: sentDraft, link, requiresOpenConfirmation: false };
}

async function markDraftDispatched(draft, userId) {
  const dispatchedAt = new Date();
  const filter = { _id: draft._id, userId, status: 'sent' };
  const updates = { status: 'dispatched', dispatchedAt };
  if (draft.dispatchTokenHash) {
    filter.dispatchTokenHash = draft.dispatchTokenHash;
    updates.dispatchTokenReplayHash = createHash('sha256')
      .update(draft.dispatchTokenHash)
      .digest('hex');
    updates.dispatchTokenReplayExpiresAt = draft.dispatchTokenExpiresAt;
  }
  const updatedDraft = await RestockDraft.findOneAndUpdate(
    filter,
    {
      $set: updates,
      $unset: { dispatchTokenHash: 1, dispatchTokenExpiresAt: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updatedDraft) {
    const currentDraft = await RestockDraft.findOne({ _id: draft._id, userId });
    if (!currentDraft) {
      throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
    }
    assertDraftCanBeDispatched(currentDraft);
    throw createServiceError(404, 'NOT_FOUND', 'Restock draft not found');
  }
  await RestockHistory.findOneAndUpdate(
    { draftId: draft._id, userId, status: 'sent' },
    { $set: { status: 'dispatched', dispatchedAt } },
  );
  return updatedDraft;
}

function dispatchMessage(medicine, quantity) {
  return `Order dispatched: ${medicine.name}, quantity ${quantity}.`;
}

export async function dispatchRestockDraft(id, { opened = false }, userId) {
  const { draft, medicine } = await getDraftAndMedicine(id, userId);
  assertDraftCanBeDispatched(draft);

  const message = dispatchMessage(medicine, draft.quantity);
  if (draft.channel === 'email') {
    if (opened) {
      throw createServiceError(
        400,
        'INVALID_DISPATCH_CONFIRMATION',
        'The opened confirmation is only valid for WhatsApp drafts',
      );
    }
    if (!medicine.supplierEmail) {
      throw createServiceError(
        400,
        'SUPPLIER_EMAIL_REQUIRED',
        'A supplier email address is required',
      );
    }

    await sendRestockEmail({
      to: medicine.supplierEmail,
      subject: `Order dispatched: ${medicine.name}`,
      text: message,
    });
    const dispatchedDraft = await markDraftDispatched(draft, userId);
    return { draft: dispatchedDraft, link: null, requiresOpenConfirmation: false };
  }

  const link = whatsappLink(medicine.supplierPhone, message);
  if (!opened) {
    return { draft, link, requiresOpenConfirmation: true };
  }

  const dispatchedDraft = await markDraftDispatched(draft, userId);
  return { draft: dispatchedDraft, link, requiresOpenConfirmation: false };
}

function invalidDispatchToken() {
  return createServiceError(
    400,
    'INVALID_OR_EXPIRED_DISPATCH_TOKEN',
    'This dispatch confirmation is invalid, expired, or has already been used',
  );
}

export async function confirmRestockDispatch(token) {
  const dispatchTokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const draft = await RestockDraft.findOne({
    dispatchTokenHash,
    dispatchTokenExpiresAt: { $gt: now },
    status: 'sent',
  }).select('+dispatchTokenHash +dispatchTokenExpiresAt');
  if (!draft) throw invalidDispatchToken();

  const history = await RestockHistory.findOne({
    draftId: draft._id,
    userId: draft.userId,
    status: 'sent',
  });
  if (!history) throw invalidDispatchToken();

  const dispatchedAt = new Date();
  const dispatchTokenReplayHash = createHash('sha256')
    .update(dispatchTokenHash)
    .digest('hex');
  const updatedDraft = await RestockDraft.findOneAndUpdate(
    {
      _id: draft._id,
      userId: draft.userId,
      status: 'sent',
      dispatchTokenHash,
      dispatchTokenExpiresAt: { $gt: dispatchedAt },
    },
    {
      $set: {
        status: 'dispatched',
        dispatchedAt,
        dispatchTokenReplayHash,
        dispatchTokenReplayExpiresAt: draft.dispatchTokenExpiresAt,
      },
      $unset: { dispatchTokenHash: 1, dispatchTokenExpiresAt: 1 },
    },
    { new: true, runValidators: true },
  );
  if (!updatedDraft) throw invalidDispatchToken();

  const updatedHistory = await RestockHistory.findOneAndUpdate(
    { draftId: draft._id, userId: draft.userId, status: 'sent' },
    { $set: { status: 'dispatched', dispatchedAt } },
    { new: true },
  );
  if (!updatedHistory) throw invalidDispatchToken();
}

export async function getRestockHistory(userId) {
  const history = await RestockHistory.find({ userId })
    .sort({ sentAt: -1, _id: -1 })
    .lean();
  const pendingEmailDraftIds = history
    .filter((entry) => entry.status === 'sent' && entry.channel === 'email')
    .map((entry) => entry.draftId);
  if (pendingEmailDraftIds.length === 0) return history;

  const expiredDrafts = await RestockDraft.find({
    userId,
    _id: { $in: pendingEmailDraftIds },
    status: 'sent',
    dispatchTokenExpiresAt: { $lte: new Date() },
  }).select('_id').lean();
  const expiredDraftIds = new Set(expiredDrafts.map((draft) => draft._id.toString()));

  return history.map((entry) => (
    expiredDraftIds.has(entry.draftId.toString())
      ? { ...entry, status: 'expired' }
      : entry
  ));
}

function supplierOrderUnavailable() {
  return createServiceError(404, 'SUPPLIER_ORDER_NOT_FOUND', 'Order unavailable');
}

export async function getSupplierOrder(token) {
  const dispatchTokenHash = createHash('sha256').update(token).digest('hex');
  const draft = await RestockDraft.findOne({
    dispatchTokenHash,
    dispatchTokenExpiresAt: { $gt: new Date() },
    status: 'sent',
  }).select('_id userId medicineId quantity sentAt');
  if (!draft) throw supplierOrderUnavailable();

  const medicine = await Medicine.findOne({
    _id: draft.medicineId,
    userId: draft.userId,
  }).select('name batchNo');
  if (!medicine) throw supplierOrderUnavailable();

  return {
    medicineName: medicine.name,
    batchNo: medicine.batchNo,
    quantity: draft.quantity,
    orderDate: draft.sentAt,
  };
}

function orderAlreadyDispatched() {
  return createServiceError(409, 'ORDER_ALREADY_DISPATCHED', 'Order has already been dispatched');
}

export async function dispatchSupplierOrder(token) {
  const dispatchTokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const draft = await RestockDraft.findOne({
    dispatchTokenHash,
    dispatchTokenExpiresAt: { $gt: now },
    status: 'sent',
  }).select('+dispatchTokenHash +dispatchTokenExpiresAt');

  if (!draft) {
    const replayHash = createHash('sha256').update(dispatchTokenHash).digest('hex');
    const dispatchedDraft = await RestockDraft.exists({
      dispatchTokenReplayHash: replayHash,
      dispatchTokenReplayExpiresAt: { $gt: now },
      status: 'dispatched',
    });
    if (dispatchedDraft) throw orderAlreadyDispatched();
    throw supplierOrderUnavailable();
  }

  await markDraftDispatched(draft, draft.userId);
}
