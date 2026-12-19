import { chatWithAssistant } from '../services/assistantService.js';

export async function postAssistantMessage(request, response) {
  const result = await chatWithAssistant(request.validated.body.messages);
  response.status(200).json(result);
}
