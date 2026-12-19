import { Router } from 'express';
import { postLogin } from '../controllers/authController.js';
import { validate } from '../middleware/validate.js';
import { loginSchema } from '../validators/auth.js';

const router = Router();

router.post('/login', validate(loginSchema), postLogin);

export default router;
