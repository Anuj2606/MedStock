import { AssistantConversation } from '../models/AssistantConversation.js';
import { chatWithAssistant } from '../services/assistantService.js';

function notFoundError() {
  const error = new Error('Assistant conversation not found');
  error.statusCode = 404;
  error.code = 'CONVERSATION_NOT_FOUND';
  return error;
}

export async function getAssistantConversations(request, response) {
  const conversations = await AssistantConversation.find()
    .sort({ updatedAt: -1 })
    .select('title updatedAt createdAt')
    .lean();
  response.status(200).json({ conversations });
}

export async function getAssistantConversation(request, response) {
  const conversation = await AssistantConversation.findById(request.validated.params.id);
  if (!conversation) throw notFoundError();
  response.status(200).json({ conversation });
}

export async function postAssistantMessage(request, response) {
  const { conversationId, messages } = request.validated.body;
  const userMessage = messages.at(-1);
  const conversation = conversationId
    ? await AssistantConversation.findById(conversationId)
    : new AssistantConversation({ title: userMessage.content.slice(0, 80) });

  if (!conversation) throw notFoundError();

  const previousMessages = conversation.messages
    .slice(-11)
    .map(({ role, content }) => ({ role, content }));
  const result = await chatWithAssistant([...previousMessages, userMessage]);

  conversation.messages.push(userMessage);
  conversation.messages.push({
    role: 'assistant',
    content: result.reply,
    createdDrafts: result.createdDrafts,
  });
  await conversation.save();

  response.status(200).json({ ...result, conversationId: conversation.id });
}
