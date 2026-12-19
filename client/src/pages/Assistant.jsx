import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function Assistant({ token, onOpenDraft }) {
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef(null);
  const speechSupported = typeof window !== 'undefined' && Boolean(getSpeechRecognition());

  useEffect(() => {
    let active = true;

    async function loadLatestConversation() {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const result = await api('/assistant/conversations', { token });
        if (!active) return;
        setConversations(result.conversations);
        const latest = result.conversations[0];
        if (latest) {
          const detail = await api(`/assistant/conversations/${latest._id}`, { token });
          if (!active) return;
          setConversationId(detail.conversation._id);
          setMessages(detail.conversation.messages);
        } else {
          setConversationId('');
          setMessages([]);
        }
      } catch (requestError) {
        if (active) setHistoryError(requestError);
      } finally {
        if (active) setHistoryLoading(false);
      }
    }

    loadLatestConversation();
    return () => {
      active = false;
      recognitionRef.current?.abort();
    };
  }, [token]);

  async function refreshHistory() {
    try {
      const result = await api('/assistant/conversations', { token });
      setConversations(result.conversations);
      setHistoryError(null);
    } catch (requestError) {
      setHistoryError(requestError);
    }
  }

  async function openConversation(id) {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await api(`/assistant/conversations/${id}`, { token });
      setConversationId(result.conversation._id);
      setMessages(result.conversation.messages);
      setHistoryOpen(false);
    } catch (requestError) {
      setHistoryError(requestError);
    } finally {
      setHistoryLoading(false);
    }
  }

  function startNewChat() {
    setConversationId('');
    setMessages([]);
    setInput('');
    setError(null);
    setHistoryError(null);
    setHistoryOpen(false);
  }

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
          ...(conversationId ? { conversationId } : {}),
          messages: conversation.slice(-12).map(({ role, content: messageContent }) => ({
            role,
            content: messageContent,
          })),
        },
      });
      setConversationId(result.conversationId);
      await refreshHistory();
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
          Chat history is saved in MedStock. Messages and relevant inventory fields are sent to Google Gemini for processing. Do not enter patient or personal data.
        </p>
      </div>

      <ErrorMessage error={error} />
      <ErrorMessage error={historyError} />
      {error?.code === 'LLM_NOT_CONFIGURED' && (
        <p className="text-sm text-muted">Configure LLM_API_KEY in server/.env to enable chat. Keep the key private.</p>
      )}

      <article className="surface-card max-w-4xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              className="button-secondary inline-flex items-center gap-2"
              type="button"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 12a9 9 0 1 0 2.64-6.36L3 8" />
                <path d="M3 3v5h5m4-1v5l3 2" />
              </svg>
              History
            </button>
            <button className="button-secondary" type="button" onClick={startNewChat} disabled={sending}>
              New chat
            </button>
          </div>
          {historyLoading && <span className="text-xs text-muted" role="status">Loading chats…</span>}
        </div>

        {historyOpen && (
          <div className="mb-4 rounded-xl border border-slate-200 p-3">
            <h2 className="mb-2 text-sm font-semibold text-ink">Saved chats</h2>
            {conversations.length === 0 ? (
              <p className="py-2 text-sm text-muted">No saved chats yet.</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto">
                {conversations.map((conversation) => (
                  <li key={conversation._id}>
                    <button
                      className={conversation._id === conversationId
                        ? 'w-full rounded-lg bg-mint px-3 py-2 text-left text-sm text-ink'
                        : 'w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-canvas'}
                      type="button"
                      onClick={() => openConversation(conversation._id)}
                    >
                      <span className="block truncate font-medium">{conversation.title}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {new Date(conversation.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mb-5 max-h-[28rem] space-y-3 overflow-y-auto" aria-live="polite" aria-relevant="additions">
          {historyLoading && messages.length === 0 ? (
            <p className="py-6 text-sm text-muted">Loading saved conversation…</p>
          ) : messages.length === 0 ? (
            <p className="py-6 text-sm text-muted">
              Try “Which medicines expire in the next 30 days?” or “Show me the low-stock batches.”
            </p>
          ) : null}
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
              disabled={sending || historyLoading}
              required
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button className="button-primary" type="submit" disabled={sending || historyLoading || !input.trim()}>
              {sending ? 'Sending…' : 'Send'}
            </button>
            <button
              className="button-secondary"
              type="button"
              onClick={toggleVoiceInput}
              disabled={!speechSupported || sending || historyLoading}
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
