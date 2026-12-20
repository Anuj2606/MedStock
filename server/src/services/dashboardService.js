import { dateOnlyToDate, getTodayInIST } from '../utils/date.js';
import { listMedicines } from './medicineService.js';

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

export async function getDashboard(userId) {
  const [expired, expiring, lowStock] = await Promise.all([
    listMedicines('expired', userId),
    listMedicines('expiring', userId),
    listMedicines('low', userId),
  ]);
  const today = dateOnlyToDate(getTodayInIST());
  const expiringWithActions = expiring.map((medicine) => {
    const daysLeft = Math.round((medicine.expiryDate.getTime() - today.getTime()) / DAY_IN_MILLISECONDS);
    return {
      ...medicine.toObject(),
      daysLeft,
      actionNeeded: medicine.quantity === 0
        ? 'No stock remaining'
        : daysLeft <= 7
          ? 'Prioritize sale or return'
          : 'Plan stock rotation',
    };
  });

  return {
    counts: {
      expired: expired.length,
      expiring: expiringWithActions.length,
      lowStock: lowStock.length,
    },
    lists: { expired, expiring: expiringWithActions, lowStock },
  };
}
