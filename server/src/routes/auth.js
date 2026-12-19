import { Router } from 'express';
import { postLogin, postSignup } from '../controllers/authController.js';
import { validate } from '../middleware/validate.js';
import { loginSchema, signupSchema } from '../validators/auth.js';

const router = Router();

router.post('/signup', validate(signupSchema), postSignup);
router.post('/login', validate(loginSchema), postLogin);

export default router;
