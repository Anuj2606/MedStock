import { Router } from 'express';
import {
  postRestockDraft,
  postSendRestockDraft,
} from '../controllers/restockController.js';
import { validate } from '../middleware/validate.js';
import {
  createRestockDraftSchema,
  restockDraftIdSchema,
  sendRestockDraftSchema,
} from '../validators/restock.js';

const router = Router();

router.post('/drafts', validate(createRestockDraftSchema), postRestockDraft);
router.post(
  '/drafts/:id/send',
  validate(restockDraftIdSchema, 'params'),
  validate(sendRestockDraftSchema),
  postSendRestockDraft,
);

export default router;
