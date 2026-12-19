import { listMedicines } from './medicineService.js';

export async function getDashboard() {
  const [expired, expiring, lowStock] = await Promise.all([
    listMedicines('expired'),
    listMedicines('expiring'),
    listMedicines('low'),
  ]);

  return {
    counts: {
      expired: expired.length,
      expiring: expiring.length,
      lowStock: lowStock.length,
    },
    lists: { expired, expiring, lowStock },
  };
}
