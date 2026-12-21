import mongoose from 'mongoose';
import { invalidateOnWrite } from '../rag/invalidate.js';

const medicineSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    batchNo: { type: String, required: true, trim: true },
    quantity: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Quantity must be an integer',
      },
    },
    price: { type: Number, min: 0, default: 0 },
    expiryDate: { type: Date, required: true },
    reorderLevel: {
      type: Number,
      min: 0,
      default: 10,
      validate: {
        validator: Number.isInteger,
        message: 'Reorder level must be an integer',
      },
    },
    supplierName: { type: String, trim: true },
    supplierPhone: { type: String, trim: true },
    supplierEmail: { type: String, trim: true },
  },
  { timestamps: true },
);

medicineSchema.index({ userId: 1, name: 1, batchNo: 1 }, { unique: true });

medicineSchema.plugin(invalidateOnWrite);
export const Medicine = mongoose.model('Medicine', medicineSchema);
