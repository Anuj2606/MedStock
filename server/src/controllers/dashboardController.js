import { getDashboard } from '../services/dashboardService.js';

export async function getDashboardData(request, response) {
  response.status(200).json(await getDashboard(request.user.id));
}
