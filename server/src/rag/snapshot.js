import { Medicine } from '../models/Medicine.js';
import { RestockDraft } from '../models/RestockDraft.js';
import { Sale } from '../models/Sale.js';
import { addDaysToDateOnly, getTodayInIST } from '../utils/date.js';
import { getDataVersion, TtlCache } from './cache.js';

const SALES_WINDOW_DAYS = 180;
const snapshotCache = new TtlCache({ max: 50, ttlMs: 60_000 });

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toIstDate(value) {
  return istDateFormatter.format(new Date(value));
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

/**
 * Everything Doosey knows about one owner's shop, loaded once and shared by all
 * intents and the retriever. Supplier contact details are deliberately never loaded.
 */
function buildSnapshot({ medicines, sales, orders }) {
  const today = getTodayInIST();
  const batches = medicines.map((medicine) => {
    const expiry = medicine.expiryDate.toISOString().slice(0, 10);
    const daysLeft = daysBetween(today, expiry);
    return {
      id: medicine._id.toString(),
      name: medicine.name,
      batchNo: medicine.batchNo,
      quantity: medicine.quantity,
      reorderLevel: medicine.reorderLevel ?? 10,
      price: medicine.price || 0,
      supplierName: medicine.supplierName || '',
      expiry,
      daysLeft,
      expired: daysLeft < 0,
      low: medicine.quantity <= (medicine.reorderLevel ?? 10),
    };
  });

  const byName = new Map();
  for (const batch of batches) {
    const key = batch.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, { name: batch.name, batches: [] });
    byName.get(key).batches.push(batch);
  }

  const batchNameById = new Map(batches.map((batch) => [batch.id, batch.name]));
  const soldSales = sales.map((sale) => ({
    id: sale._id.toString(),
    name: sale.medicineName || batchNameById.get(String(sale.medicineId)) || 'Unknown medicine',
    quantity: sale.quantity,
    status: sale.status,
    soldBy: sale.soldBy,
    day: toIstDate(sale.soldAt),
    soldAt: sale.soldAt,
    batchNos: (sale.batchDetails || []).map((detail) => detail.batchNo),
  }));

  const windowStart = addDaysToDateOnly(today, -30);
  const velocity = new Map();
  for (const sale of soldSales) {
    if (sale.status !== 'sold' || sale.day < windowStart) continue;
    const key = sale.name.toLowerCase();
    velocity.set(key, (velocity.get(key) || 0) + sale.quantity);
  }

  return {
    today,
    batches,
    byName,
    sales: soldSales,
    orders: orders.map((order) => {
      // Older orders have no supplier or lines, only a medicine id and quantity.
      const batch = batches.find((candidate) => candidate.id === String(order.medicineId));
      const lines = (order.lines || []).length > 0
        ? order.lines.map((line) => ({ medicineName: line.medicineName, batchNo: line.batchNo, quantity: line.quantity }))
        : [{ medicineName: order.medicineName || batch?.name || 'a medicine', batchNo: order.batchNo || batch?.batchNo || '', quantity: order.quantity }];
      return {
      id: order._id.toString(),
      supplierName: order.supplierName || batch?.supplierName || 'Unknown supplier',
      status: order.status,
      channel: order.channel,
      lines,
      createdDay: order.createdAt ? toIstDate(order.createdAt) : null,
      sentDay: order.sentAt ? toIstDate(order.sentAt) : null,
      dispatchedDay: order.dispatchedAt ? toIstDate(order.dispatchedAt) : null,
      };
    }),
    /** Units sold per day over the last 30 days, net of returns. */
    dailyVelocity: (name) => (velocity.get(name.toLowerCase()) || 0) / 30,
  };
}

export async function loadSnapshot(userId) {
  const key = `${userId}|${getDataVersion(userId)}|${getTodayInIST()}`;
  const cached = snapshotCache.get(key);
  if (cached) return cached;

  const since = new Date(Date.now() - SALES_WINDOW_DAYS * 86_400_000);
  const [medicines, sales, orders] = await Promise.all([
    Medicine.find({ userId })
      .select('name batchNo quantity reorderLevel expiryDate price supplierName')
      .lean(),
    Sale.find({ userId, soldAt: { $gte: since } })
      .select('medicineId medicineName quantity soldAt status soldBy batchDetails')
      .sort({ soldAt: -1 })
      .limit(5000)
      .lean(),
    RestockDraft.find({ userId })
      .select('medicineId medicineName batchNo quantity channel supplierName status lines createdAt sentAt dispatchedAt')
      .sort({ createdAt: -1 })
      .limit(300)
      .lean(),
  ]);

  const snapshot = buildSnapshot({ medicines, sales, orders });
  snapshotCache.set(key, snapshot);
  return snapshot;
}

export function clearSnapshotCache() {
  snapshotCache.clear();
}
