import { Router } from 'express';
import { getExpiryLoss } from '../controllers/reportController.js';
import { validate } from '../middleware/validate.js';
import { expiryLossQuerySchema } from '../validators/report.js';

const router = Router();

router.get('/expiry-loss', validate(expiryLossQuerySchema, 'query'), getExpiryLoss);

export default router;
