import mongoose from 'mongoose';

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
    quantity: { type: Number, required: true, min: 1 },
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    message: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ['drafted', 'sent', 'dispatched'],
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
  },
  { versionKey: false },
);

export const RestockDraft = mongoose.model('RestockDraft', restockDraftSchema);
