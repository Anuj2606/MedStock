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

async function getDraftAndMedicine(id) {
  const draft = await RestockDraft.findById(id);
  if (!draft) {
    throw createServiceError(404, 'RESTOCK_DRAFT_NOT_FOUND', 'Restock draft not found');
  }

  const medicine = await Medicine.findById(draft.medicineId);
  if (!medicine) {
    throw createServiceError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found');
  }
  return { draft, medicine };
}

function assertDraftCanBeSent(draft) {
  if (draft.status === 'sent') {
    throw createServiceError(409, 'DRAFT_ALREADY_SENT', 'Restock draft has already been sent');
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

export async function createRestockDraft(data) {
  const medicine = await Medicine.findById(data.medicineId);
  if (!medicine) {
    throw createServiceError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found');
  }

  const draft = await RestockDraft.create({
    ...data,
    message: draftMessage(medicine, data.quantity),
  });
  return draft;
}

export async function getRestockDraft(id) {
  const draft = await RestockDraft.findById(id);
  if (!draft) {
    throw createServiceError(404, 'RESTOCK_DRAFT_NOT_FOUND', 'Restock draft not found');
  }
  return draft;
}

export async function updateRestockDraft(id, { message }) {
  const draft = await RestockDraft.findById(id);
  if (!draft) {
    throw createServiceError(404, 'RESTOCK_DRAFT_NOT_FOUND', 'Restock draft not found');
  }
  if (draft.status === 'sent') {
    throw createServiceError(409, 'DRAFT_ALREADY_SENT', 'Sent restock drafts cannot be edited');
  }

  draft.message = message;
  await draft.save();
  return draft;
}

export async function sendRestockDraft(id, { opened = false }) {
  const { draft, medicine } = await getDraftAndMedicine(id);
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

    await sendRestockEmail({
      to: medicine.supplierEmail,
      subject: `Restock request: ${medicine.name}`,
      text: draft.message,
    });
    draft.status = 'sent';
    draft.sentAt = new Date();
    await draft.save();
    return { draft, link: null, requiresOpenConfirmation: false };
  }

  const link = whatsappLink(medicine.supplierPhone, draft.message);
  if (!opened) {
    return { draft, link, requiresOpenConfirmation: true };
  }

  draft.status = 'sent';
  draft.sentAt = new Date();
  await draft.save();
  return { draft, link, requiresOpenConfirmation: false };
}
