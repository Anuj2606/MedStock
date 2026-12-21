import { Router } from 'express';
import {
  cancelRestockDraft,
  getRestockDraftById,
  getRestockOrdersList,
  postRestockDraft,
  postSendRestockDraft,
  putRestockDraft,
} from '../controllers/restockController.js';
import { validate } from '../middleware/validate.js';
import {
  cancelRestockDraftSchema,
  createRestockDraftSchema,
  restockDraftIdSchema,
  sendRestockDraftSchema,
  updateRestockDraftSchema,
} from '../validators/restock.js';

const router = Router();

router.post('/drafts', validate(createRestockDraftSchema), postRestockDraft);
router.get('/orders', getRestockOrdersList);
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
  '/drafts/:id/cancel',
  validate(restockDraftIdSchema, 'params'),
  validate(cancelRestockDraftSchema),
  cancelRestockDraft,
);

export default router;
