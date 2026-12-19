import app from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';

try {
  await connectDatabase();
  app.listen(env.PORT, () => {
    console.log(`MedStock API listening on port ${env.PORT}`);
  });
} catch (error) {
  console.error('Failed to start MedStock API:', error);
  process.exitCode = 1;
}
