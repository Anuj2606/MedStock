// Safe defaults so the tests run on any machine (including CI) without a .env file.
// A fake AI key also keeps the tests from ever using a real one.
process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/medstock-test';
process.env.JWT_SECRET ??= 'medstock-test-secret-that-is-long-enough';
process.env.LLM_API_KEY = 'test-api-key';
