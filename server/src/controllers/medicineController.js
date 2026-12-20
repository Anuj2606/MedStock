import {
  createMedicine,
  deleteMedicine,
  listMedicines,
  suggestMedicines,
  suggestNextBatch,
  updateMedicine,
} from '../services/medicineService.js';

export async function getMedicineSuggestions(request, response) {
  const suggestions = await suggestMedicines(
    request.validated.query.q,
    request.user.id,
  );
  response.status(200).json({ suggestions });
}

export async function getNextMedicineBatch(request, response) {
  const { name, year } = request.validated.query;
  const batchNo = await suggestNextBatch(name, year, request.user.id);
  response.status(200).json({ batchNo });
}

export async function getMedicines(request, response) {
  const medicines = await listMedicines(request.validated.query.filter, request.user.id);
  response.status(200).json({ medicines });
}

export async function postMedicine(request, response) {
  const medicine = await createMedicine(request.validated.body, request.user.id);
  response.status(201).json({ medicine });
}

export async function putMedicine(request, response) {
  const medicine = await updateMedicine(
    request.validated.params.id,
    request.validated.body,
    request.user.id,
  );
  response.status(200).json({ medicine });
}

export async function removeMedicine(request, response) {
  const medicine = await deleteMedicine(request.validated.params.id, request.user.id);
  response.status(200).json({ medicine });
}
