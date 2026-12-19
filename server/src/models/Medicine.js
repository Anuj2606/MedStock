import mongoose from 'mongoose';

const medicineSchema = new mongoose.Schema(
  {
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

medicineSchema.index({ name: 1, batchNo: 1 }, { unique: true });

export const Medicine = mongoose.model('Medicine', medicineSchema);
