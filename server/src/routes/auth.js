import { Router } from 'express';
import {
  getProfile,
  patchPassword,
  patchProfile,
  postLogin,
  postSignup,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  changePasswordSchema,
  loginSchema,
  signupSchema,
  updateProfileSchema,
} from '../validators/auth.js';

const router = Router();

router.post('/signup', validate(signupSchema), postSignup);
router.post('/login', validate(loginSchema), postLogin);
router.get('/me', authenticate, getProfile);
router.patch('/me', authenticate, validate(updateProfileSchema), patchProfile);
router.patch('/password', authenticate, validate(changePasswordSchema), patchPassword);

export default router;
