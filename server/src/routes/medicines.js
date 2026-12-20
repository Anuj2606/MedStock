import { Router } from 'express';
import {
  getMedicines,
  getMedicineSuggestions,
  getNextMedicineBatch,
  postMedicine,
  putMedicine,
  removeMedicine,
} from '../controllers/medicineController.js';
import { validate } from '../middleware/validate.js';
import {
  createMedicineSchema,
  medicineFilterSchema,
  medicineIdSchema,
  medicineSuggestionQuerySchema,
  nextMedicineBatchQuerySchema,
  updateMedicineSchema,
} from '../validators/medicine.js';

const router = Router();

router.get('/suggest', validate(medicineSuggestionQuerySchema, 'query'), getMedicineSuggestions);
router.get('/next-batch', validate(nextMedicineBatchQuerySchema, 'query'), getNextMedicineBatch);
router.get('/', validate(medicineFilterSchema, 'query'), getMedicines);
router.post('/', validate(createMedicineSchema), postMedicine);
router.put('/:id', validate(medicineIdSchema, 'params'), validate(updateMedicineSchema), putMedicine);
router.delete('/:id', validate(medicineIdSchema, 'params'), removeMedicine);

export default router;
