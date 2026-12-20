import {
  createMedicine,
  deleteMedicine,
  listMedicines,
  updateMedicine,
} from '../services/medicineService.js';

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
