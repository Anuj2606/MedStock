import {
  createRestockDraft,
  dispatchRestockDraft,
  getRestockDraft,
  getRestockHistory,
  confirmRestockDispatch,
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

export async function postDispatchRestockDraft(request, response) {
  const result = await dispatchRestockDraft(
    request.validated.params.id,
    request.validated.body,
    request.user.id,
  );
  response.status(200).json(result);
}

export async function postConfirmRestockDispatch(request, response) {
  await confirmRestockDispatch(request.validated.body.token);
  response.status(200).json({ message: 'Dispatch confirmed successfully.' });
}

export async function getRestockHistoryList(request, response) {
  const history = await getRestockHistory(request.user.id);
  response.status(200).json({ history });
}

export async function putRestockDraft(request, response) {
  const draft = await updateRestockDraft(
    request.validated.params.id,
    request.validated.body,
    request.user.id,
  );
  response.status(200).json({ draft });
}
