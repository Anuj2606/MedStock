import mongoose from 'mongoose';
import { Medicine } from '../models/Medicine.js';
import { Sale } from '../models/Sale.js';
import { dateOnlyToDate, getTodayInIST, isPastDateInIST } from '../utils/date.js';

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

export async function createSale(data) {
  const session = await mongoose.startSession();
  let sale;

  try {
    await session.withTransaction(async () => {
      let selectedBatch;
      if (data.medicineId) {
        selectedBatch = await Medicine.findById(data.medicineId).session(session);
        if (!selectedBatch) {
          throw createServiceError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found');
        }
        if (isPastDateInIST(selectedBatch.expiryDate)) {
          throw createServiceError(400, 'EXPIRED_BATCH', 'Cannot sell an expired batch');
        }
      }

      const name = selectedBatch ? selectedBatch.name : data.name;
      const batches = await Medicine.find({ name })
        .sort({ expiryDate: 1, _id: 1 })
        .session(session);
      if (batches.length === 0) {
        throw createServiceError(404, 'MEDICINE_NOT_FOUND', 'Medicine not found');
      }

      const today = dateOnlyToDate(getTodayInIST());
      const eligibleBatches = batches.filter(
        (batch) => batch.expiryDate >= today && batch.quantity > 0,
      );
      const availableQuantity = eligibleBatches.reduce(
        (total, batch) => total + batch.quantity,
        0,
      );
      if (data.quantity > availableQuantity) {
        throw createServiceError(
          400,
          'INSUFFICIENT_STOCK',
          'Requested quantity exceeds available non-expired stock',
        );
      }

      let remaining = data.quantity;
      const allocations = [];
      const batchDetails = [];
      for (const batch of eligibleBatches) {
        if (remaining === 0) break;

        const quantity = Math.min(batch.quantity, remaining);
        const result = await Medicine.updateOne(
          { _id: batch._id, quantity: { $gte: quantity } },
          { $inc: { quantity: -quantity } },
          { session },
        );
        if (result.modifiedCount !== 1) {
          throw createServiceError(
            400,
            'INSUFFICIENT_STOCK',
            'Available stock changed before the sale could be completed',
          );
        }

        allocations.push({ medicineId: batch._id, quantity });
        batchDetails.push({ batchNo: batch.batchNo, quantity });
        remaining -= quantity;
      }

      if (remaining > 0) {
        throw createServiceError(
          400,
          'INSUFFICIENT_STOCK',
          'Requested quantity exceeds available non-expired stock',
        );
      }

      [sale] = await Sale.create(
        [
          {
            medicineName: name,
            batchDetails,
            medicineId: allocations[0].medicineId,
            quantity: data.quantity,
            soldBy: data.soldBy ?? 'owner',
            allocations,
          },
        ],
        { session },
      );
    });

    return sale;
  } finally {
    await session.endSession();
  }
}

export async function listSales() {
  const sales = await Sale.find()
    .sort({ soldAt: -1, _id: -1 })
    .populate('medicineId', 'name batchNo')
    .populate('allocations.medicineId', 'batchNo')
    .lean();

  return sales.map((sale) => ({
    ...sale,
    medicineName: sale.medicineName ?? sale.medicineId?.name,
    batchDetails: sale.batchDetails?.length
      ? sale.batchDetails
      : sale.allocations.map(({ medicineId, quantity }) => ({
        batchNo: medicineId?.batchNo ?? 'Deleted batch',
        quantity,
      })),
  }));
}

export async function returnSale(id) {
  const session = await mongoose.startSession();
  let sale;

  try {
    await session.withTransaction(async () => {
      sale = await Sale.findById(id).session(session);
      if (!sale) {
        throw createServiceError(404, 'SALE_NOT_FOUND', 'Sale not found');
      }
      if (sale.status === 'returned') {
        throw createServiceError(409, 'SALE_ALREADY_RETURNED', 'Sale has already been returned');
      }

      for (const allocation of sale.allocations) {
        const result = await Medicine.updateOne(
          { _id: allocation.medicineId },
          { $inc: { quantity: allocation.quantity } },
          { session },
        );
        if (result.modifiedCount !== 1) {
          throw createServiceError(
            409,
            'MEDICINE_BATCH_NOT_FOUND',
            'A batch from this sale no longer exists',
          );
        }
      }

      sale.status = 'returned';
      await sale.save({ session });
    });

    return sale;
  } finally {
    await session.endSession();
  }
}
