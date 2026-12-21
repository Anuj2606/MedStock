import mongoose from 'mongoose';
import { invalidateOnWrite } from '../rag/invalidate.js';

const allocationSchema = new mongoose.Schema(
  {
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const batchDetailSchema = new mongoose.Schema(
  {
    batchNo: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const saleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    medicineName: { type: String, trim: true },
    batchDetails: { type: [batchDetailSchema], default: [] },
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    quantity: { type: Number, required: true, min: 1 },
    soldAt: { type: Date, required: true, default: Date.now },
    status: {
      type: String,
      enum: ['sold', 'returned'],
      required: true,
      default: 'sold',
    },
    soldBy: { type: String, required: true, default: 'owner', trim: true },
    allocations: {
      type: [allocationSchema],
      required: true,
      validate: {
        validator: (allocations) => allocations.length > 0,
        message: 'A sale must include at least one batch allocation',
      },
    },
  },
  { timestamps: true },
);

saleSchema.plugin(invalidateOnWrite);
export const Sale = mongoose.model('Sale', saleSchema);
