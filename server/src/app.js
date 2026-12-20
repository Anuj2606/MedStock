import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authenticate } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import assistantRoutes from './routes/assistant.js';
import dashboardRoutes from './routes/dashboard.js';
import medicineRoutes from './routes/medicines.js';
import restockRoutes from './routes/restock.js';
import { postConfirmRestockDispatch } from './controllers/restockController.js';
import { validate } from './middleware/validate.js';
import { confirmDispatchSchema } from './validators/restock.js';
import saleRoutes from './routes/sales.js';
import supplierRoutes from './routes/supplier.js';

const app = express();

app.use(cors({ origin: env.CLIENT_ORIGIN }));
app.use(express.json());

app.get('/api/health', (request, response) => {
  response.status(200).json({ status: 'ok' });
});

app.use('/api/auth', authRoutes);
app.use('/api/assistant', authenticate, assistantRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);
app.use('/api/medicines', authenticate, medicineRoutes);
app.use('/api/supplier', supplierRoutes);
app.post(
  '/api/restock/confirm-dispatch',
  validate(confirmDispatchSchema),
  postConfirmRestockDispatch,
);
app.use('/api/restock', authenticate, restockRoutes);
app.use('/api/sales', authenticate, saleRoutes);

app.use((request, response) => {
  response.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
      details: null,
    },
  });
});

app.use(errorHandler);

export default app;
