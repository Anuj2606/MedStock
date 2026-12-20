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

export async function createMedicine(data, userId) {
  assertFutureExpiry(data.expiryDate);

  try {
    return await Medicine.create({ ...data, userId });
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
    const updatedMedicine = await Medicine.findOneAndUpdate(
      { _id: id, userId },
      { $set: updates },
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
