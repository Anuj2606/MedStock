import { AssistantConversation } from '../models/AssistantConversation.js';
import { chatWithAssistant, getPredefinedQueries } from '../services/assistantService.js';

function notFoundError() {
  const error = new Error('Assistant conversation not found');
  error.statusCode = 404;
  error.code = 'NOT_FOUND';
  return error;
}

export async function getAssistantConversations(request, response) {
  const conversations = await AssistantConversation.find({ userId: request.user.id })
    .sort({ updatedAt: -1 })
    .select('title updatedAt createdAt')
    .lean();
  response.status(200).json({ conversations });
}

export async function getAssistantConversation(request, response) {
  const conversation = await AssistantConversation.findOne({
    _id: request.validated.params.id,
    userId: request.user.id,
  });
  if (!conversation) throw notFoundError();
  response.status(200).json({ conversation });
}

export async function postAssistantMessage(request, response) {
  const { conversationId, messages } = request.validated.body;
  const userMessage = messages.at(-1);
  const conversation = conversationId
    ? await AssistantConversation.findOne({ _id: conversationId, userId: request.user.id })
    : new AssistantConversation({
      userId: request.user.id,
      title: userMessage.content.slice(0, 80),
    });

  if (!conversation) throw notFoundError();

  const previousMessages = conversation.messages
    .slice(-11)
    .map(({ role, content }) => ({ role, content }));
  const result = await chatWithAssistant([...previousMessages, userMessage], request.user.id);

  const assistantMessage = {
    role: 'assistant',
    content: result.reply,
    createdDrafts: result.createdDrafts,
    sources: result.sources,
    followUps: result.followUps,
  };
  if (conversation.isNew) {
    conversation.messages.push(userMessage, assistantMessage);
    await conversation.save();
  } else {
    const update = await AssistantConversation.updateOne(
      { _id: conversation._id, userId: request.user.id },
      { $push: { messages: { $each: [userMessage, assistantMessage] } } },
    );
    if (update.modifiedCount !== 1) throw notFoundError();
  }

  response.status(200).json({ ...result, conversationId: conversation.id });
}

export function getAssistantSuggestions(_request, response) {
  response.status(200).json({ queries: getPredefinedQueries() });
}
