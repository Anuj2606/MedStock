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

async function getDraftAndMedicine(id, userId) {
  const draft = await RestockDraft.findOne({ _id: id, userId });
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

async function markDraftSent(draft, userId) {
  const sentAt = new Date();
  const updatedDraft = await RestockDraft.findOneAndUpdate(
    { _id: draft._id, userId, status: 'drafted' },
    { $set: { status: 'sent', sentAt } },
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

    await sendRestockEmail({
      to: medicine.supplierEmail,
      subject: `Restock request: ${medicine.name}`,
      text: draft.message,
    });
    const sentDraft = await markDraftSent(draft, userId);
    return { draft: sentDraft, link: null, requiresOpenConfirmation: false };
  }

  const link = whatsappLink(medicine.supplierPhone, draft.message);
  if (!opened) {
    return { draft, link, requiresOpenConfirmation: true };
  }

  const sentDraft = await markDraftSent(draft, userId);
  return { draft: sentDraft, link, requiresOpenConfirmation: false };
}
