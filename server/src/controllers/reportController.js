import { getExpiryLossReport } from '../services/reportService.js';

export async function getExpiryLoss(request, response) {
  const report = await getExpiryLossReport(request.validated.query, request.user.id);
  response.status(200).json(report);
}
