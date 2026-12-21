import { Router } from 'express';
import {
  getAssistantConversation,
  getAssistantConversations,
  getAssistantSuggestions,
  postAssistantMessage,
} from '../controllers/assistantController.js';
import { validate } from '../middleware/validate.js';
import { assistantChatSchema, assistantConversationIdSchema } from '../validators/assistant.js';

const router = Router();

router.get('/suggestions', getAssistantSuggestions);
router.get('/conversations', getAssistantConversations);
router.get('/conversations/:id', validate(assistantConversationIdSchema, 'params'), getAssistantConversation);
router.post('/chat', validate(assistantChatSchema), postAssistantMessage);

export default router;
