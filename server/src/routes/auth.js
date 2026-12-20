import { Router } from 'express';
import {
  getProfile,
  patchPassword,
  patchProfile,
  postForgotPassword,
  postLogin,
  postResetPassword,
  postSignup,
} from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
  updateProfileSchema,
} from '../validators/auth.js';

const router = Router();

router.post('/signup', validate(signupSchema), postSignup);
router.post('/login', validate(loginSchema), postLogin);
router.post('/forgot-password', validate(forgotPasswordSchema), postForgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), postResetPassword);
router.get('/me', authenticate, getProfile);
router.patch('/me', authenticate, validate(updateProfileSchema), patchProfile);
router.patch('/password', authenticate, validate(changePasswordSchema), patchPassword);

export default router;
