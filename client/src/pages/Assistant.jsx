import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function Assistant({ token, onOpenDraft }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const speechSupported = typeof window !== 'undefined' && Boolean(getSpeechRecognition());

  useEffect(() => () => {
    recognitionRef.current?.abort();
  }, []);

  function toggleVoiceInput() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      setVoiceError('Voice input is not supported in this browser. You can type your message instead.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput((current) => `${current}${current.trim() ? ' ' : ''}${transcript}`);
      }
    };
    recognition.onerror = (event) => {
      setVoiceError(`Voice input failed (${event.error}). You can type your message instead.`);
      setListening(false);
      recognitionRef.current = null;
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    setVoiceError('');
    setListening(true);
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (startError) {
      setListening(false);
      recognitionRef.current = null;
      setVoiceError(`Could not start voice input: ${startError.message}`);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const content = input.trim();
    if (!content || sending) return;

    const userMessage = { role: 'user', content };
    const conversation = [...messages, userMessage];
    setMessages(conversation);
    setSending(true);
    setError(null);
    let draftToOpen = '';
    try {
      const result = await api('/assistant/chat', {
        token,
        method: 'POST',
        body: {
          messages: conversation.slice(-12).map(({ role, content: messageContent }) => ({
            role,
            content: messageContent,
          })),
        },
      });
      if (result.createdDrafts?.length === 1) {
        setInput('');
        draftToOpen = result.createdDrafts[0].draftId;
      } else {
        setMessages([
          ...conversation,
          {
            role: 'assistant',
            content: result.reply,
            createdDrafts: result.createdDrafts,
          },
        ]);
        setInput('');
      }
    } catch (requestError) {
      setMessages(messages);
      setError(requestError);
    } finally {
      setSending(false);
    }
    if (draftToOpen) onOpenDraft(draftToOpen);
  }

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-medium text-leaf">MedStock AI assistant</p>
        <h1 className="page-title">Doosey</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Hi, I’m Doosey. Ask me about expiring or low-stock batches. I can prepare a restock draft when you ask, but I can’t send messages.
        </p>
        <p className="mt-1 max-w-2xl text-xs text-muted">
          Chat messages and relevant inventory fields are sent to Google Gemini for processing. Do not enter patient or personal data.
        </p>
      </div>

      <ErrorMessage error={error} />
      {error?.code === 'LLM_NOT_CONFIGURED' && (
        <p className="text-sm text-muted">Configure LLM_API_KEY in server/.env to enable chat. Keep the key private.</p>
      )}

      <article className="surface-card max-w-4xl">
        <div className="mb-5 max-h-[28rem] space-y-3 overflow-y-auto" aria-live="polite" aria-relevant="additions">
          {messages.length === 0 && (
            <p className="py-6 text-sm text-muted">
              Try “Which medicines expire in the next 30 days?” or “Show me the low-stock batches.”
            </p>
          )}
          {messages.map((message, index) => (
            <div
              className={message.role === 'user'
                ? 'ml-8 rounded-xl bg-mint p-3 text-sm text-ink'
                : 'mr-8 rounded-xl bg-canvas p-3 text-sm text-ink'}
              key={`${message.role}-${index}`}
            >
              <p className="mb-1 text-xs font-semibold capitalize text-leaf">
                {message.role === 'assistant' ? 'Doosey' : 'You'}
              </p>
              <p className="whitespace-pre-wrap">{message.content}</p>
              {message.createdDrafts?.map((draft) => (
                <button
                  className="button-secondary mt-3"
                  type="button"
                  key={draft.draftId}
                  onClick={() => onOpenDraft(draft.draftId)}
                >
                  Review draft in Restock
                </button>
              ))}
            </div>
          ))}
          {sending && <p className="text-sm text-muted" role="status">Thinking…</p>}
        </div>

        <form className="space-y-3" onSubmit={sendMessage}>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-ink">Message</span>
            <textarea
              className="input-control min-h-24 resize-y"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={2000}
              placeholder="Ask about your inventory…"
              disabled={sending}
              required
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button className="button-primary" type="submit" disabled={sending || !input.trim()}>
              {sending ? 'Sending…' : 'Send'}
            </button>
            <button
              className="button-secondary"
              type="button"
              onClick={toggleVoiceInput}
              disabled={!speechSupported || sending}
              aria-pressed={listening}
            >
              {listening ? 'Stop voice input' : 'Use voice'}
            </button>
            {!speechSupported && (
              <span className="text-xs text-muted">Voice input is unavailable; typing still works.</span>
            )}
          </div>
          {voiceError && <p className="text-sm text-red-700" role="alert">{voiceError}</p>}
          {listening && <p className="text-sm text-leaf" role="status">Listening…</p>}
        </form>
      </article>
    </section>
  );
}
