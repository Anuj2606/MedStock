import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { ErrorMessage } from '../components/Feedback.jsx';
import Pagination from '../components/Pagination.jsx';
import { formatIstTimestamp } from '../utils/batchStatus.js';

const CHAT_LIST_PAGE_SIZE = 4;

const quickPrompts = [
  {
    label: 'Expiring in 30 days',
    prompt: 'Which batches are expiring in the next 30 days?',
  },
  {
    label: 'Low-stock batches',
    prompt: 'List all low-stock medicines and their suppliers',
  },
  {
    label: 'Draft restock',
    prompt: 'Prepare an email restock draft for my lowest-stock medicine',
  },
];

function getSpeechRecognition() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function Assistant({ token, onOpenDraft }) {
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState([]);
  const [chatPage, setChatPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState(quickPrompts);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [voiceError, setVoiceError] = useState('');
  const [voiceLang, setVoiceLang] = useState(() => localStorage.getItem('medstock-voice-lang') || 'en');
  const [speakingIndex, setSpeakingIndex] = useState(-1);
  const recognitionRef = useRef(null);
  const inputRef = useRef(null);
  const threadEndRef = useRef(null);
  const speechSupported = typeof window !== 'undefined' && Boolean(getSpeechRecognition());

  useEffect(() => {
    let active = true;
    api('/assistant/suggestions', { token })
      .then((result) => {
        if (active && result.queries?.length) {
          setSuggestions(result.queries.map(({ id, label, query }) => ({ id, label, prompt: query })));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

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
      window.speechSynthesis?.cancel();
    };
  }, [token]);

  useEffect(() => {
    if (messages.length > 0) {
      threadEndRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [messages.length, sending]);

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
    } catch (requestError) {
      setHistoryError(requestError);
    } finally {
      setHistoryLoading(false);
    }
  }

  function startNewChat() {
    window.speechSynthesis?.cancel();
    setSpeakingIndex(-1);
    setConversationId('');
    setMessages([]);
    setInput('');
    setError(null);
    setHistoryError(null);
    inputRef.current?.focus();
  }

  function toggleVoiceLanguage() {
    const next = voiceLang === 'hi' ? 'en' : 'hi';
    setVoiceLang(next);
    localStorage.setItem('medstock-voice-lang', next);
  }

  function speakReply(index, text) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const wasSpeaking = speakingIndex === index;
    synth.cancel();
    if (wasSpeaking) {
      setSpeakingIndex(-1);
      return;
    }
    const spoken = text.replace(/•/g, '').replace(/\n+/g, '. ').replace(/\s+/g, ' ').trim();
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = /[\u0900-\u097F]/.test(spoken) ? 'hi-IN' : 'en-IN';
    const voice = synth.getVoices().find((candidate) => candidate.lang === utterance.lang)
      || synth.getVoices().find((candidate) => candidate.lang.startsWith(utterance.lang.slice(0, 2)));
    if (voice) utterance.voice = voice;
    utterance.onend = () => setSpeakingIndex((current) => (current === index ? -1 : current));
    utterance.onerror = utterance.onend;
    setSpeakingIndex(index);
    synth.speak(utterance);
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
    recognition.lang = voiceLang === 'hi' ? 'hi-IN' : 'en-IN';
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

  function sendMessage(event) {
    event.preventDefault();
    return sendText(input.trim());
  }

  async function sendText(content) {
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
            sources: result.sources,
            followUps: result.followUps,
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

  const chatTotalPages = Math.max(1, Math.ceil(conversations.length / CHAT_LIST_PAGE_SIZE));
  const safeChatPage = Math.min(chatPage, chatTotalPages);
  const visibleConversations = conversations.slice(
    (safeChatPage - 1) * CHAT_LIST_PAGE_SIZE,
    safeChatPage * CHAT_LIST_PAGE_SIZE,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Compact Page Header */}
      <section className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="page-title">Doosey</h1>
          <p className="hidden font-body text-body-md text-on-surface-variant sm:block">
            Ask about stock or prepare restock drafts.
          </p>
        </div>
        <button
          type="button"
          className="button-secondary shrink-0"
          onClick={startNewChat}
          disabled={sending}
        >
          <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
            add_comment
          </span>
          <span>New chat</span>
        </button>
      </section>

      <div className="shrink-0 space-y-2 empty:hidden">
        <ErrorMessage error={error} />
        <ErrorMessage error={historyError} />
        {error?.code === 'LLM_NOT_CONFIGURED' && (
          <p className="font-body text-label-sm text-on-surface-variant">
            Configure <code className="font-mono text-mono-sm">LLM_API_KEY</code> in{' '}
            <code className="font-mono text-mono-sm">server/.env</code> to enable chat.
          </p>
        )}
      </div>

      {/* Two-Column Assistant Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 items-stretch gap-3 overflow-hidden lg:grid-cols-12">
        {/* Saved Conversations Sidebar (4 cols) */}
        <aside className="flex min-h-0 flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-sm lg:col-span-4">
          <div className="flex min-h-0 flex-1 flex-col p-3">
            <div className="flex shrink-0 items-center justify-between px-1.5">
              <h2 className="font-title text-[15px] font-semibold text-on-surface">
                Saved chats
              </h2>
              {historyLoading && (
                <span className="font-mono text-[11px] text-on-surface-variant" role="status">
                  Loading…
                </span>
              )}
            </div>

            <ul className="mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
              {!conversationId && (
                <li>
                  <button
                    type="button"
                    onClick={startNewChat}
                    className="w-full rounded-md bg-primary-tint px-3 py-2 text-left transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <p className="font-label text-body-md font-bold text-on-primary-tint">
                      Welcome guide
                    </p>
                    <p className="font-mono text-[11px] text-on-surface-variant">Active</p>
                  </button>
                </li>
              )}

              {conversations.length === 0 && !historyLoading && (
                <li className="px-2 py-2 font-body text-body-md text-on-surface-variant">
                  No saved chats yet.
                </li>
              )}

              {visibleConversations.map((conversation) => {
                const active = conversation._id === conversationId;
                return (
                  <li key={conversation._id}>
                    <button
                      type="button"
                      onClick={() => openConversation(conversation._id)}
                      className={active
                        ? 'w-full rounded-md bg-primary-tint px-3 py-2 text-left transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
                        : 'w-full rounded-md px-3 py-2 text-left transition-colors duration-state-change hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'}
                    >
                      <p
                        className={`truncate font-label text-body-md font-bold ${
                          active ? 'text-on-primary-tint' : 'text-on-surface'
                        }`}
                      >
                        {conversation.title}
                      </p>
                      <p className="font-mono text-[11px] text-on-surface-variant">
                        {active ? 'Active' : formatIstTimestamp(conversation.updatedAt)}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <Pagination
            page={safeChatPage}
            totalPages={chatTotalPages}
            totalItems={conversations.length}
            itemLabel="chats"
            onChange={setChatPage}
          />

          <div className="shrink-0 border-t border-surface-container-high bg-surface-container-low px-3.5 py-2.5">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">
                lock
              </span>
              <p className="font-label text-label-sm text-on-surface">Drafts only</p>
            </div>
            <p className="mt-0.5 font-body text-[12px] text-on-surface-variant">
              Nothing is sent until you confirm in Restock.
            </p>
          </div>
        </aside>

        {/* Chat Thread & Composer (8 cols) */}
        <section className="flex min-h-0 flex-col justify-between overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest p-4 shadow-sm lg:col-span-8">
          <div
            className="no-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
            aria-live="polite"
            aria-relevant="additions"
          >
            {messages.length === 0 && !historyLoading && (
              <div className="mr-auto w-full max-w-2xl rounded-lg border border-outline-variant bg-surface-container-low p-4">
                <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[17px] text-primary" aria-hidden="true">
                    smart_toy
                  </span>
                  <p className="font-label text-label-sm text-primary">Doosey</p>
                </div>
                <p className="mt-1.5 font-title text-[15px] font-semibold text-on-surface">
                  Hi, I’m Doosey, your MedStock pharmacy assistant.
                </p>
                <ul className="mt-2.5 grid grid-cols-1 gap-1.5 font-body text-[13px] text-on-surface sm:grid-cols-2">
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined mt-0.5 text-[16px] text-primary" aria-hidden="true">
                      schedule
                    </span>
                    <span>Check expired, expiring &amp; low stock.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined mt-0.5 text-[16px] text-primary" aria-hidden="true">
                      edit_document
                    </span>
                    <span>Draft email or WhatsApp restocks.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined mt-0.5 text-[16px] text-primary" aria-hidden="true">
                      mic
                    </span>
                    <span>Type or use voice hands-free.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined mt-0.5 text-[16px] text-primary" aria-hidden="true">
                      verified_user
                    </span>
                    <span>Approve before anything is sent.</span>
                  </li>
                </ul>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-outline-variant/60 pt-2.5">
                  {suggestions.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => sendText(item.prompt)}
                      className="rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1 font-label text-label-sm text-on-surface transition-colors duration-state-change hover:bg-primary-tint hover:text-on-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {historyLoading && messages.length === 0 && (
              <p className="py-4 font-body text-body-md text-on-surface-variant">
                Loading saved conversation…
              </p>
            )}

            {messages.map((message, index) => {
              const isUser = message.role === 'user';
              return isUser ? (
                <div
                  key={`${message.role}-${index}`}
                  className="ml-auto max-w-xl rounded-lg bg-primary-tint px-3.5 py-2.5"
                >
                  <p className="font-label text-[11px] text-on-primary-tint">You</p>
                  <p className="mt-0.5 whitespace-pre-wrap font-body text-[13px] text-on-surface">
                    {message.content}
                  </p>
                </div>
              ) : (
                <div
                  key={`${message.role}-${index}`}
                  className="mr-auto max-w-xl rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px] text-primary" aria-hidden="true">
                      smart_toy
                    </span>
                    <p className="font-label text-[11px] text-primary">Doosey</p>
                    {typeof window !== 'undefined' && window.speechSynthesis && (
                      <button
                        type="button"
                        onClick={() => speakReply(index, message.content)}
                        aria-label={speakingIndex === index ? 'Stop reading aloud' : 'Read this reply aloud'}
                        title={speakingIndex === index ? 'Stop' : 'Read aloud'}
                        className="ml-1 flex h-6 w-6 items-center justify-center rounded-full text-primary transition-colors duration-state-change hover:bg-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          {speakingIndex === index ? 'stop_circle' : 'volume_up'}
                        </span>
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap font-body text-[13px] text-on-surface">
                    {message.content}
                  </p>
                  {message.createdDrafts?.map((draft) => (
                    <button
                      type="button"
                      key={draft.draftId}
                      onClick={() => onOpenDraft(draft.draftId)}
                      className="button-outline-primary mt-2 px-3 py-1 text-label-sm"
                    >
                      <span>Review draft in Restock</span>
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        arrow_forward
                      </span>
                    </button>
                  ))}
                  {index === messages.length - 1 && !sending && message.followUps?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {message.followUps.slice(0, 2).map((followUp) => (
                        <button
                          key={followUp}
                          type="button"
                          onClick={() => sendText(followUp)}
                          className="rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-0.5 font-label text-[11px] text-on-surface transition-colors duration-state-change hover:bg-primary-tint hover:text-on-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {followUp}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <p className="font-body text-body-md text-on-surface-variant" role="status">
                Thinking…
              </p>
            )}
            <div ref={threadEndRef} />
          </div>

          {/* Compact Composer */}
          <form className="mt-3 shrink-0 border-t border-surface-container-high pt-3" onSubmit={sendMessage}>
            <label className="flex flex-col gap-1">
              <span className="sr-only">Message Doosey</span>
              <textarea
                ref={inputRef}
                rows={2}
                maxLength={2000}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                disabled={sending || historyLoading}
                required
                placeholder="Ask about expiring batches, low stock, or supplier contacts…"
                className="w-full resize-none rounded-md border border-outline-variant bg-surface-container-lowest p-2.5 font-body text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="button-primary py-1.5"
                  disabled={sending || historyLoading || !input.trim()}
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    send
                  </span>
                  <span>{sending ? 'Sending…' : 'Send'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  disabled={!speechSupported || sending || historyLoading}
                  aria-pressed={listening}
                  className="button-secondary"
                >
                  <span className="material-symbols-outlined text-[17px] text-primary" aria-hidden="true">
                    mic
                  </span>
                  <span>{listening ? 'Stop' : 'Use voice'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceLanguage}
                  disabled={!speechSupported || listening}
                  aria-label={`Voice language: ${voiceLang === 'hi' ? 'Hindi' : 'English'}. Click to switch.`}
                  title="Switch voice language"
                  className="button-secondary"
                >
                  <span className="material-symbols-outlined text-[17px] text-primary" aria-hidden="true">
                    translate
                  </span>
                  <span>{voiceLang === 'hi' ? 'हिन्दी' : 'English'}</span>
                </button>
              </div>
              <p className="font-body text-[12px] text-on-surface-variant">
                Do not enter patient or personal data.
              </p>
            </div>

            {voiceError && (
              <p className="mt-1.5 font-body text-label-sm text-error" role="alert">
                {voiceError}
              </p>
            )}
            {listening && (
              <p className="mt-1.5 font-label text-label-sm text-primary" role="status">
                Listening…
              </p>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
