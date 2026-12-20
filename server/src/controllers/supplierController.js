import { dispatchSupplierOrder, getSupplierOrder } from '../services/restockService.js';

export async function getSupplierOrderDetails(request, response) {
  const order = await getSupplierOrder(request.validated.query.token);
  response.status(200).json({ order });
}

export async function postSupplierOrderDispatch(request, response) {
  await dispatchSupplierOrder(request.validated.body.token);
  response.status(200).json({ message: 'Order marked as dispatched.' });
}
