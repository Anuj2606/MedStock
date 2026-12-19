import { Router } from 'express';
import {
  getMedicines,
  postMedicine,
  putMedicine,
  removeMedicine,
} from '../controllers/medicineController.js';
import { validate } from '../middleware/validate.js';
import {
  createMedicineSchema,
  medicineFilterSchema,
  medicineIdSchema,
  updateMedicineSchema,
} from '../validators/medicine.js';

const router = Router();

router.get('/', validate(medicineFilterSchema, 'query'), getMedicines);
router.post('/', validate(createMedicineSchema), postMedicine);
router.put('/:id', validate(medicineIdSchema, 'params'), validate(updateMedicineSchema), putMedicine);
router.delete('/:id', validate(medicineIdSchema, 'params'), removeMedicine);

export default router;
