import { Bm25Index } from './bm25.js';
import { formatDay, plural } from './format.js';

const indexCache = new WeakMap();

/** Turn the snapshot into small text documents (one per fact) for lexical retrieval. */
function buildDocuments(s) {
  const documents = [];
  for (const batch of s.batches) {
    const state = batch.expired ? 'expired' : batch.low ? 'low stock' : 'in stock';
    documents.push({
      id: `m:${batch.id}`,
      text: `${batch.name} batch ${batch.batchNo} ${state} supplier ${batch.supplierName} expires ${batch.expiry}`,
      render: `Medicine ${batch.name}, batch ${batch.batchNo}: ${plural(batch.quantity, 'unit')}, wants at least ${batch.reorderLevel} in stock, expires ${formatDay(batch.expiry)} (${batch.daysLeft} days), ${state}${batch.price ? `, price ${batch.price}` : ''}${batch.supplierName ? `, supplier ${batch.supplierName}` : ''}.`,
    });
  }
  const perMedicine = new Map();
  for (const sale of s.sales) {
    if (sale.status !== 'sold') continue;
    const entry = perMedicine.get(sale.name) || { units: 0, count: 0, last: sale.day };
    entry.units += sale.quantity;
    entry.count += 1;
    perMedicine.set(sale.name, entry);
  }
  for (const [name, entry] of perMedicine) {
    documents.push({
      id: `s:${name}`,
      text: `${name} sales sold sale history`,
      render: `Sales of ${name} (last 180 days): ${plural(entry.units, 'unit')} in ${plural(entry.count, 'sale')}, latest ${formatDay(entry.last)}.`,
    });
  }
  for (const order of s.orders) {
    const items = order.lines.map((line) => `${line.quantity} × ${line.medicineName}`).join(', ');
    documents.push({
      id: `o:${order.id}`,
      text: `restock order ${order.status} supplier ${order.supplierName} ${order.lines.map((line) => line.medicineName).join(' ')}`,
      render: `Restock order to ${order.supplierName}: ${items}, status ${order.status}.`,
    });
  }
  return documents;
}

/** BM25 retrieval over the owner's data. The index is rebuilt only when the snapshot changes. */
export function retrieve(query, snapshot, limit = 8) {
  let entry = indexCache.get(snapshot);
  if (!entry) {
    const documents = buildDocuments(snapshot);
    entry = { index: new Bm25Index(documents), byId: new Map(documents.map((document) => [document.id, document])) };
    indexCache.set(snapshot, entry);
  }
  return entry.index.search(query, limit).map(({ id, score }) => ({ id, score, text: entry.byId.get(id).render }));
}
