import { Router } from 'express';
import {
  getRestockDraftById,
  getRestockHistoryList,
  postDispatchRestockDraft,
  postRestockDraft,
  postSendRestockDraft,
  putRestockDraft,
} from '../controllers/restockController.js';
import { validate } from '../middleware/validate.js';
import {
  createRestockDraftSchema,
  dispatchRestockDraftSchema,
  restockDraftIdSchema,
  sendRestockDraftSchema,
  updateRestockDraftSchema,
} from '../validators/restock.js';

const router = Router();

router.post('/drafts', validate(createRestockDraftSchema), postRestockDraft);
router.get('/history', getRestockHistoryList);
router.get(
  '/drafts/:id',
  validate(restockDraftIdSchema, 'params'),
  getRestockDraftById,
);
router.put(
  '/drafts/:id',
  validate(restockDraftIdSchema, 'params'),
  validate(updateRestockDraftSchema),
  putRestockDraft,
);
router.post(
  '/drafts/:id/send',
  validate(restockDraftIdSchema, 'params'),
  validate(sendRestockDraftSchema),
  postSendRestockDraft,
);
router.post(
  '/drafts/:id/dispatch',
  validate(restockDraftIdSchema, 'params'),
  validate(dispatchRestockDraftSchema),
  postDispatchRestockDraft,
);

export default router;
