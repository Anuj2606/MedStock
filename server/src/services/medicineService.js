import mongoose from 'mongoose';
import { Medicine } from '../models/Medicine.js';
import { addDaysToDateOnly, dateOnlyToDate, getTodayInIST, isPastDateInIST } from '../utils/date.js';

function createServiceError(statusCode, code, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function assertFutureExpiry(expiryDate) {
  if (isPastDateInIST(expiryDate)) {
    throw createServiceError(400, 'PAST_EXPIRY_DATE', 'Expiry date cannot be in the past');
  }
}

function normalizeDatabaseError(error) {
  if (error.code === 11000) {
    return createServiceError(409, 'DUPLICATE_BATCH', 'A batch with this name already exists');
  }
  return error;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listMedicines(filter, userId) {
  const today = getTodayInIST();
  const query = { userId };

  if (filter === 'expired') {
    query.expiryDate = { $lt: dateOnlyToDate(today) };
  } else if (filter === 'expiring') {
    query.expiryDate = {
      $gte: dateOnlyToDate(today),
      $lte: dateOnlyToDate(addDaysToDateOnly(today, 30)),
    };
  } else if (filter === 'low') {
    query.$expr = { $lte: ['$quantity', '$reorderLevel'] };
  }

  const sort = filter === 'expiring'
    ? { expiryDate: 1, name: 1, batchNo: 1 }
    : { name: 1, batchNo: 1 };
  return Medicine.find(query).sort(sort);
}

export async function suggestMedicines(query, userId) {
  const escapedQuery = escapeRegex(query);
  return Medicine.aggregate([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        name: { $regex: escapedQuery, $options: 'i' },
      },
    },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $group: {
        _id: { $toLower: '$name' },
        medicine: { $first: '$$ROOT' },
      },
    },
    {
      $addFields: {
        startsWithQuery: {
          $eq: [
            { $indexOfCP: [{ $toLower: '$medicine.name' }, query.toLowerCase()] },
            0,
          ],
        },
      },
    },
    { $sort: { startsWithQuery: -1, 'medicine.name': 1 } },
    { $limit: 8 },
    {
      $project: {
        _id: 0,
        name: '$medicine.name',
        supplierName: { $ifNull: ['$medicine.supplierName', null] },
        supplierPhone: { $ifNull: ['$medicine.supplierPhone', null] },
        supplierEmail: { $ifNull: ['$medicine.supplierEmail', null] },
        reorderLevel: { $ifNull: ['$medicine.reorderLevel', 10] },
      },
    },
  ]);
}

export async function suggestNextBatch(name, year, userId) {
  const code = name.trim().split(/\s+/)[0].replace(/[^a-z\d]/gi, '').slice(0, 3).toUpperCase() || 'MED';
  const prefix = `${code}-${year}-B`;
  const sequencePattern = new RegExp(`^${escapeRegex(prefix)}\\d+$`, 'i');
  const existingBatches = await Medicine.find({
    userId,
    batchNo: { $regex: sequencePattern },
  }).select('batchNo').lean();
  const occupied = new Set(existingBatches.map(({ batchNo }) => batchNo.toUpperCase()));

  let sequence = 1;
  while (occupied.has(`${prefix}${String(sequence).padStart(2, '0')}`.toUpperCase())) {
    sequence += 1;
  }
  return `${prefix}${String(sequence).padStart(2, '0')}`;
}

/** Reuse the stored spelling of a medicine name so "paracetamol 500 MG" joins "Paracetamol 500 mg" instead of splitting its stock. */
async function canonicalName(name, userId) {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  const existing = await Medicine.findOne({
    userId,
    name: { $regex: `^${escapeRegex(cleaned)}$`, $options: 'i' },
  }).select('name').lean();
  return existing ? existing.name : cleaned;
}

export async function createMedicine(data, userId) {
  assertFutureExpiry(data.expiryDate);

  try {
    return await Medicine.create({ ...data, name: await canonicalName(data.name, userId), userId });
  } catch (error) {
    throw normalizeDatabaseError(error);
  }
}

export async function updateMedicine(id, updates, userId) {
  const medicine = await Medicine.findOne({ _id: id, userId });
  if (!medicine) {
    throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
  }

  const expiryDate = updates.expiryDate ?? medicine.expiryDate;
  assertFutureExpiry(expiryDate);

  try {
    const changes = updates.name === undefined
      ? updates
      : { ...updates, name: await canonicalName(updates.name, userId) };
    const updatedMedicine = await Medicine.findOneAndUpdate(
      { _id: id, userId },
      { $set: changes },
      { new: true, runValidators: true },
    );
    if (!updatedMedicine) {
      throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
    }
    return updatedMedicine;
  } catch (error) {
    throw normalizeDatabaseError(error);
  }
}

export async function deleteMedicine(id, userId) {
  const medicine = await Medicine.findOneAndDelete({ _id: id, userId });
  if (!medicine) {
    throw createServiceError(404, 'NOT_FOUND', 'Medicine not found');
  }
  return medicine;
}
