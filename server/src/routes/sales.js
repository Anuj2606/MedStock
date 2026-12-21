import { Router } from 'express';
import {
  getSales,
  getSalesExport,
  postSale,
  postSaleReturn,
} from '../controllers/saleController.js';
import { validate } from '../middleware/validate.js';
import {
  createSaleSchema,
  saleIdParamsSchema,
  salesExportQuerySchema,
} from '../validators/sale.js';

const router = Router();

router.get('/export.csv', validate(salesExportQuerySchema, 'query'), getSalesExport);
router.get('/', getSales);
router.post('/', validate(createSaleSchema), postSale);
router.post('/:id/return', validate(saleIdParamsSchema, 'params'), postSaleReturn);

export default router;
