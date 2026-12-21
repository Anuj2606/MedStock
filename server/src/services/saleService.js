import mongoose from 'mongoose';
import { Medicine } from '../models/Medicine.js';
import { Sale } from '../models/Sale.js';
import {
  addDaysToDateOnly,
  dateOnlyToDate,
  dateOnlyToIstDate,
  getTodayInIST,
  isPastDateInIST,
} from '../utils/date.js';

/** Medicine names match regardless of upper/lower case ("paracetamol 500 MG" is "Paracetamol 500 mg"). */
function nameMatches(name) {
  return { $regex: `^${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' };
}

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

export async function createSale(data, userId) {
  const session = await mongoose.startSession();
  let sale;

  try {
    await session.withTransaction(async () => {
      let selectedBatch;
      if (data.medicineId) {
        selectedBatch = await Medicine.findOne({
          _id: data.medicineId,
          userId,
        }).session(session);
        if (!selectedBatch) {
          throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
        }
        if (isPastDateInIST(selectedBatch.expiryDate)) {
          throw createServiceError(400, 'EXPIRED_BATCH', 'Cannot sell an expired batch');
        }
      }

      const name = selectedBatch ? selectedBatch.name : data.name;
      const batches = await Medicine.find({ name: nameMatches(name), userId })
        .sort({ expiryDate: 1, _id: 1 })
        .session(session);
      if (batches.length === 0) {
        throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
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
          { _id: batch._id, userId, quantity: { $gte: quantity } },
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
            userId,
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

export async function listSales(userId, { from, to } = {}) {
  const filter = { userId };
  if (from || to) {
    filter.soldAt = {};
    if (from) filter.soldAt.$gte = dateOnlyToIstDate(from);
    if (to) filter.soldAt.$lt = dateOnlyToIstDate(addDaysToDateOnly(to, 1));
  }

  const sales = await Sale.find(filter)
    .sort({ soldAt: -1, _id: -1 })
    .populate({ path: 'medicineId', select: 'name batchNo', match: { userId } })
    .populate({ path: 'allocations.medicineId', select: 'batchNo', match: { userId } })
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

function escapeCsvField(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[,"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatIstTimestamp(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

export async function exportSalesCsv(userId, dateRange) {
  const sales = await listSales(userId, dateRange);
  const rows = [
    ['saleId', 'soldAt (IST)', 'medicineName', 'batchNumbers', 'quantity', 'status', 'soldBy'],
    ...sales.map((sale) => [
      sale._id,
      formatIstTimestamp(sale.soldAt),
      sale.medicineName ?? sale.medicineId?.name,
      sale.batchDetails?.map(({ batchNo }) => batchNo).join(', '),
      sale.quantity,
      sale.status,
      sale.soldBy,
    ]),
  ];
  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n') + '\r\n';
}

export async function returnSale(id, userId) {
  const session = await mongoose.startSession();
  let sale;

  try {
    await session.withTransaction(async () => {
      sale = await Sale.findOne({ _id: id, userId }).session(session);
      if (!sale) {
        throw createServiceError(404, 'NOT_FOUND', 'Sale not found');
      }
      if (sale.status === 'returned') {
        throw createServiceError(409, 'SALE_ALREADY_RETURNED', 'Sale has already been returned');
      }

      for (const allocation of sale.allocations) {
        const result = await Medicine.updateOne(
          { _id: allocation.medicineId, userId },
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

      const result = await Sale.updateOne(
        { _id: sale._id, userId, status: 'sold' },
        { $set: { status: 'returned' } },
        { session },
      );
      if (result.modifiedCount !== 1) {
        throw createServiceError(404, 'NOT_FOUND', 'Sale not found');
      }
      sale.status = 'returned';
    });

    return sale;
  } finally {
    await session.endSession();
  }
}
