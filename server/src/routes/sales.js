import { Router } from 'express';
import { getSales, postSale, postSaleReturn } from '../controllers/saleController.js';
import { validate } from '../middleware/validate.js';
import { saleIdParamsSchema, createSaleSchema } from '../validators/sale.js';

const router = Router();

router.get('/', getSales);
router.post('/', validate(createSaleSchema), postSale);
router.post('/:id/return', validate(saleIdParamsSchema, 'params'), postSaleReturn);

export default router;
