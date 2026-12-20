import mongoose from 'mongoose';

const restockHistorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    draftId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RestockDraft',
      required: true,
    },
    supplierName: { type: String, required: true },
    supplierEmail: { type: String },
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    medicineName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    status: { type: String, enum: ['sent', 'dispatched'], required: true },
    sentAt: { type: Date, required: true },
    dispatchedAt: { type: Date },
  },
  { versionKey: false },
);

restockHistorySchema.index({ userId: 1, draftId: 1 }, { unique: true });
restockHistorySchema.index({ userId: 1, sentAt: -1 });

export const RestockHistory = mongoose.model('RestockHistory', restockHistorySchema);
