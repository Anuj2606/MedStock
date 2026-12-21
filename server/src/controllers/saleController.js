import {
  createSale,
  exportSalesCsv,
  listSales,
  returnSale,
} from '../services/saleService.js';

export async function getSales(request, response) {
  const sales = await listSales(request.user.id);
  response.status(200).json({ sales });
}

export async function getSalesExport(request, response) {
  const csv = await exportSalesCsv(request.user.id, request.validated.query);
  response
    .status(200)
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', 'attachment; filename="sales.csv"')
    .send(csv);
}

export async function postSale(request, response) {
  const sale = await createSale(request.validated.body, request.user.id);
  response.status(201).json({ sale });
}

export async function postSaleReturn(request, response) {
  const sale = await returnSale(request.validated.params.id, request.user.id);
  response.status(200).json({ sale });
}
