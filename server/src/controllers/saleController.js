import { createSale, returnSale } from '../services/saleService.js';

export async function postSale(request, response) {
  const sale = await createSale(request.validated.body);
  response.status(201).json({ sale });
}

export async function postSaleReturn(request, response) {
  const sale = await returnSale(request.validated.params.id);
  response.status(200).json({ sale });
}
