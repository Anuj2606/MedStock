import {
  cancelRestockDraft as cancelRestockDraftService,
  createRestockDraft,
  getRestockOrders,
  getRestockDraft,
  sendRestockDraft,
  updateRestockDraft,
} from '../services/restockService.js';

export async function getRestockDraftById(request, response) {
  const draft = await getRestockDraft(request.validated.params.id, request.user.id);
  response.status(200).json({ draft });
}

export async function postRestockDraft(request, response) {
  const draft = await createRestockDraft(request.validated.body, request.user.id);
  response.status(201).json({ draft, message: draft.message });
}

export async function postSendRestockDraft(request, response) {
  const result = await sendRestockDraft(
    request.validated.params.id,
    request.validated.body,
    request.user.id,
  );
  response.status(200).json(result);
}

export async function getRestockOrdersList(request, response) {
  const orders = await getRestockOrders(request.user.id);
  response.status(200).json({ orders });
}

export async function putRestockDraft(request, response) {
  const draft = await updateRestockDraft(
    request.validated.params.id,
    request.validated.body,
    request.user.id,
  );
  response.status(200).json({ draft });
}

export async function cancelRestockDraft(request, response) {
  const order = await cancelRestockDraftService(
    request.validated.params.id,
    request.user.id,
  );
  response.status(200).json({ draft: order });
}
