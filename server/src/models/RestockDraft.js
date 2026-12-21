import mongoose from 'mongoose';
import { invalidateOnWrite } from '../rag/invalidate.js';

const restockLineSchema = new mongoose.Schema(
  {
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    medicineName: { type: String, required: true },
    batchNo: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const restockEventSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['created', 'sent', 'dispatched', 'cancelled'],
      required: true,
    },
    at: { type: Date, required: true },
    by: { type: String, enum: ['owner', 'system', 'supplier'], required: true },
    note: { type: String, default: '' },
  },
  { _id: false },
);

const restockDraftSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    medicineName: { type: String, required: true },
    batchNo: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    supplierName: { type: String, required: true },
    supplierEmail: { type: String },
    lines: { type: [restockLineSchema], required: true },
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['drafted', 'sent', 'dispatched', 'cancelled'],
      required: true,
      default: 'drafted',
    },
    createdAt: { type: Date, required: true, default: Date.now },
    sentAt: { type: Date },
    dispatchedAt: { type: Date },
    dispatchTokenHash: { type: String, select: false },
    dispatchTokenExpiresAt: { type: Date, select: false },
    dispatchTokenReplayHash: { type: String, select: false },
    dispatchTokenReplayExpiresAt: { type: Date, select: false },
    events: { type: [restockEventSchema], default: [] },
  },
  {
    versionKey: false,
    toJSON: {
      transform(document, result) {
        delete result.dispatchTokenHash;
        delete result.dispatchTokenExpiresAt;
        delete result.dispatchTokenReplayHash;
        delete result.dispatchTokenReplayExpiresAt;
        return result;
      },
    },
  },
);

restockDraftSchema.plugin(invalidateOnWrite);
export const RestockDraft = mongoose.model('RestockDraft', restockDraftSchema);
