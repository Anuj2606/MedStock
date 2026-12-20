import { Router } from 'express';
import {
  getSupplierOrderDetails,
  postSupplierOrderDispatch,
} from '../controllers/supplierController.js';
import { validate } from '../middleware/validate.js';
import {
  supplierDispatchSchema,
  supplierOrderTokenSchema,
} from '../validators/restock.js';

const router = Router();

router.get('/orders', validate(supplierOrderTokenSchema, 'query'), getSupplierOrderDetails);
router.post('/orders/dispatch', validate(supplierDispatchSchema), postSupplierOrderDispatch);

export default router;
