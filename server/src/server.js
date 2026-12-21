import app from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';

if (process.env.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/.test(env.CLIENT_ORIGIN)) {
  console.warn(
    'CLIENT_ORIGIN points at localhost. Password reset and supplier links in emails will not work for other devices until it is set to the deployed client URL.',
  );
}

try {
  await connectDatabase();
  app.listen(env.PORT, () => {
    console.log(`MedStock API listening on port ${env.PORT}`);
  });
} catch (error) {
  console.error('Failed to start MedStock API:', error);
  process.exitCode = 1;
}
