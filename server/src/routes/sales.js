import { Router } from 'express';
import { postSale, postSaleReturn } from '../controllers/saleController.js';
import { validate } from '../middleware/validate.js';
import { saleIdParamsSchema, createSaleSchema } from '../validators/sale.js';

const router = Router();

router.post('/', validate(createSaleSchema), postSale);
router.post('/:id/return', validate(saleIdParamsSchema, 'params'), postSaleReturn);

export default router;
