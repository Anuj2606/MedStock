import { Router } from 'express';
import { postAssistantMessage } from '../controllers/assistantController.js';
import { validate } from '../middleware/validate.js';
import { assistantChatSchema } from '../validators/assistant.js';

const router = Router();

router.post('/chat', validate(assistantChatSchema), postAssistantMessage);

export default router;
