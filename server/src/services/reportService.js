import { Medicine } from '../models/Medicine.js';
import {
  addDaysToDateOnly,
  dateOnlyToDate,
  getTodayInIST,
} from '../utils/date.js';

export async function getExpiryLossReport({ from, to }, userId) {
  const todayStart = dateOnlyToDate(getTodayInIST());
  const expiryDate = { $lt: todayStart };
  if (from) expiryDate.$gte = dateOnlyToDate(from);
  if (to) {
    const rangeEnd = dateOnlyToDate(addDaysToDateOnly(to, 1));
    if (rangeEnd < todayStart) expiryDate.$lt = rangeEnd;
  }

  const batches = await Medicine.find({ userId, expiryDate, quantity: { $gt: 0 } })
    .select('name batchNo quantity price')
    .sort({ expiryDate: -1, name: 1, batchNo: 1 })
    .lean();
  const rows = batches.map((batch) => {
    const hasPrice = typeof batch.price === 'number' && batch.price > 0;
    return {
      medicineName: batch.name,
      batchNo: batch.batchNo,
      expiredQuantity: batch.quantity,
      price: hasPrice ? batch.price : null,
      lossValue: hasPrice ? batch.quantity * batch.price : null,
    };
  });
  const priceMissing = rows.some((row) => row.price === null);

  return {
    rows,
    totals: {
      expiredQuantity: rows.reduce((total, row) => total + row.expiredQuantity, 0),
      lossValue: priceMissing
        ? null
        : rows.reduce((total, row) => total + row.lossValue, 0),
    },
    priceMissing,
  };
}
