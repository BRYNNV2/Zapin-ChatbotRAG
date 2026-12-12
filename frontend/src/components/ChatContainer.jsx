import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowUp,
  Square,
  RotateCcw,
  Sparkles,
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  BookOpen,
  Compass,
  Music,
  History,
  Palette
} from 'lucide-react';

import MarkdownMessage from './MarkdownMessage';

const AI_AVATAR_IDLE = '/ai-mascot-idle.webp';
const AI_AVATAR_STATIC = '/ai-avatar-3d-static.webp';
const AI_AVATAR_THINKING = '/ai-mascot-thinking.webp';

const LOADING_STEPS_ID = [
  { delay: 0, text: 'Memahami maksud pertanyaan Anda...' },
  { delay: 1800, text: 'Mengonversi pertanyaan ke vektor Sentence-BERT...' },
  { delay: 3800, text: 'Mencari rujukan tervalidasi di korpus Tari Zapin...' },
  { delay: 6000, text: 'Menemukan rujukan relevan & memverifikasi sitasi...' },
  { delay: 8400, text: 'Menyusun jawaban terbaik untuk Anda...' }
];

const LOADING_STEPS_EN = [
  { delay: 0, text: 'Understanding your question...' },
  { delay: 1800, text: 'Encoding query with Sentence-BERT...' },
  { delay: 3800, text: 'Searching validated Zapin cultural corpus...' },
  { delay: 6000, text: 'Found relevant references & verifying citations...' },
  { delay: 8400, text: 'Composing your verified response...' }
];

export default function ChatContainer({
  messages,
  onSendMessage,
  isLoading,
  isLoadingSession = false,
  activeSessionId = null,
  onOpenSources,
  onRateMessage,
  onStopGenerating,
  onRegenerateMessage,
  currentUser,
  onOpenAuthModal,
  userPrefs
}) {
  const [inputQuery, setInputQuery] = useState('');
  const [showCapabilities, setShowCapabilities] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [loadingStepIdx, setLoadingStepIdx] = useState(0);
  const messagesEndRef = useRef(null);
  const scrollAreaRef = useRef(null);
  const textareaRef = useRef(null);
  const prevSessionIdRef = useRef(activeSessionId);

  useEffect(() => {
    if (!isLoading) {
      setLoadingStepIdx(0);
      return;
    }

    setLoadingStepIdx(0);
    const timers = LOADING_STEPS_ID.slice(1).map((step, idx) =>
      setTimeout(() => setLoadingStepIdx(idx + 1), step.delay)
    );

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [isLoading]);

  useEffect(() => {
    const isSessionSwitch = prevSessionIdRef.current !== activeSessionId;
    prevSessionIdRef.current = activeSessionId;
    const el = scrollAreaRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: isSessionSwitch ? 'auto' : 'smooth'
    });
  }, [messages, isLoading, activeSessionId]);

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    if (!inputQuery.trim() || isLoading) return;
    onSendMessage(inputQuery.trim());
    setInputQuery('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e) => {
    const enterToSend = userPrefs?.enterToSend !== false;
    if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleInputResize = (e) => {
    setInputQuery(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 150)}px`;
  };

  const handleCopy = (text, idx) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  const capabilityPrompts = [
    {
      label: 'Konsep estetika budaya Tari Zapin Riau',
      icon: <Palette size={14} />,
      query: 'Bagaimana konsep estetika budaya dalam tari Zapin Riau?'
    },
    {
      label: 'Filosofi gerak Tahto & Pecah',
      icon: <Compass size={14} />,
      query: 'Apa makna filosofis dan fungsi dari gerak Tahto dan Pecah pada tari Zapin Melayu?'
    },
    {
      label: 'Musik Gambus & Marwas pengiring',
      icon: <Music size={14} />,
      query: 'Sebutkan alat musik utama pengiring tari Zapin dan bagaimana Marwas memandu tempo gerak penari?'
    },
    {
      label: 'Sejarah & akulturasi Zapin Riau',
      icon: <History size={14} />,
      query: 'Bagaimana sejarah masuknya tari Zapin dari Hadramaut hingga berkembang di Riau?'
    }
  ];

  const isHomeView = !isLoadingSession && messages.length === 0;
  const userName = currentUser ? (currentUser.full_name || currentUser.username) : '';

  return (
    <div className="kimi-chat-stream">
      {isHomeView ? (
        /* CLEAN LIGHT HOME VIEW (PERSIS REFERENSI) */
        <div className="clean-home-shell">
          <div className="clean-home-center">
            <div className="home-mascot-wrap">
              <img
                src={AI_AVATAR_IDLE}
                alt="ZapinAI 3D Mascot"
                className="home-mascot-gif"
                decoding="async"
              />
            </div>

            <h1 className="clean-home-heading">
              {currentUser ? (
                <>
                  <span className="clean-home-greet-sub">Halo, {userName}</span>
                  <br />
                  Dari mana kita harus mulai?
                </>
              ) : (
                <>
                  Dari mana kita
                  <br />
                  harus mulai?
                </>
              )}
            </h1>

            {/* Single Clean Pill Input */}
            <div className="clean-input-pill">
              <textarea
                ref={textareaRef}
                className="clean-textarea"
                rows={1}
                placeholder="Tanya ZAPIN seputar Tari Zapin Riau..."
                value={inputQuery}
                onChange={handleInputResize}
                onKeyDown={handleKeyDown}
                disabled={isLoading}
              />

              <button
                type="button"
                className={`clean-send-btn ${inputQuery.trim() && !isLoading ? 'active' : ''}`}
                onClick={handleSubmit}
                disabled={!inputQuery.trim() || isLoading}
                title="Kirim pertanyaan"
              >
                <ArrowUp size={17} strokeWidth={2.3} />
              </button>
            </div>

            {/* Single Centered Capability Pill Button */}
            <button
              type="button"
              className={`clean-capability-btn ${showCapabilities ? 'active' : ''}`}
              onClick={() => setShowCapabilities((prev) => !prev)}
            >
              Apa yang bisa Anda lakukan?
            </button>

            {showCapabilities && (
              <div className="clean-capability-panel animate-fade-in">
                {capabilityPrompts.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="clean-capability-chip"
                    onClick={() => onSendMessage(item.query)}
                    disabled={isLoading}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Minimal Bottom Footer */}
          <footer className="clean-home-footer">
            <span>
              ZAPIN adalah asisten AI budaya berbasis Sentence-BERT RAG menggunakan korpus Tari
              Zapin Riau tervalidasi.
            </span>
          </footer>
        </div>
      ) : (
        /* ACTIVE CHAT STATE */
        <>
          <div className="chat-scroll-area" ref={scrollAreaRef}>
            <div className="chat-messages-inner">
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`kimi-message-row ${msg.sender === 'user' ? 'user' : 'assistant'}`}
                >
                  {msg.sender === 'user' ? (
                    <div className="kimi-user-bubble">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="kimi-assistant-wrap">
                      <div className="kimi-assistant-avatar">
                        <img
                          src={AI_AVATAR_STATIC}
                          alt="ZapinAI"
                          className="assistant-avatar-img assistant-avatar-3d"
                          decoding="async"
                          loading="lazy"
                        />
                      </div>

                      <div className="kimi-assistant-content">
                        <MarkdownMessage
                          text={msg.text}
                          sources={msg.sources}
                          onOpenSources={onOpenSources}
                          showCitations={userPrefs?.showCitations !== false}
                        />

                        {/* Action Bar Below Response */}
                        <div className="assistant-actions-bar">
                          {(() => {
                            if (userPrefs?.showCitations === false) return null;
                            let srcList = [];
                            if (Array.isArray(msg.sources)) {
                              srcList = msg.sources;
                            } else if (typeof msg.sources === 'string') {
                              try {
                                const p = JSON.parse(msg.sources);
                                if (Array.isArray(p)) srcList = p;
                              } catch {}
                            }
                            if (srcList.length === 0) return null;

                            return (
                              <button
                                className="source-pill-btn"
                                onClick={() => onOpenSources(srcList, null)}
                              >
                                <BookOpen size={13} color="#5d5d5d" />
                                <span>{srcList.length} Sumber Tervalidasi</span>
                              </button>
                            );
                          })()}

                          {!msg.isStopped && (
                            <button
                              className="action-btn-small"
                              onClick={() => handleCopy(msg.text, idx)}
                              title="Salin jawaban"
                            >
                              {copiedIdx === idx ? <Check size={13} color="#10a37f" /> : <Copy size={13} />}
                              <span>{copiedIdx === idx ? 'Disalin' : 'Salin'}</span>
                            </button>
                          )}

                          {!isLoading && idx === messages.length - 1 && (
                            <button
                              type="button"
                              className="action-btn-small"
                              onClick={() => onRegenerateMessage && onRegenerateMessage(idx)}
                              title="Buat ulang jawaban"
                              aria-label="Buat ulang jawaban"
                            >
                              <RotateCcw size={13} />
                              <span>Ulangi</span>
                            </button>
                          )}

                          {!msg.isStopped && !msg.isError && (
                            <div className="assistant-rating-group" role="group" aria-label="Beri penilaian jawaban">
                              <button
                                type="button"
                                className={`action-btn-small action-btn-rating ${msg.rating === 'up' ? 'is-rated-up' : ''}`}
                                onClick={() => onRateMessage && onRateMessage(idx, 'up')}
                                title={msg.rating === 'up' ? 'Batalkan suka' : 'Jawaban membantu'}
                                aria-label="Jawaban membantu"
                                aria-pressed={msg.rating === 'up'}
                              >
                                <ThumbsUp size={13} />
                              </button>
                              <button
                                type="button"
                                className={`action-btn-small action-btn-rating ${msg.rating === 'down' ? 'is-rated-down' : ''}`}
                                onClick={() => onRateMessage && onRateMessage(idx, 'down')}
                                title={msg.rating === 'down' ? 'Batalkan tidak membantu' : 'Jawaban kurang tepat'}
                                aria-label="Jawaban kurang tepat"
                                aria-pressed={msg.rating === 'down'}
                              >
                                <ThumbsDown size={13} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {isLoadingSession && messages.length === 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    padding: '48px 16px',
                    color: 'var(--text-secondary)',
                    fontSize: '0.88rem'
                  }}
                >
                  <div className="kimi-assistant-avatar is-thinking">
                    <img
                      src={AI_AVATAR_THINKING}
                      alt="Memuat"
                      className="assistant-avatar-img assistant-avatar-3d"
                      decoding="async"
                    />
                  </div>
                  <span>Memuat percakapan...</span>
                </div>
              )}

              {isLoading && (() => {
                const activeSteps =
                  userPrefs?.language === 'en' ? LOADING_STEPS_EN : LOADING_STEPS_ID;
                const currentStepText =
                  activeSteps[Math.min(loadingStepIdx, activeSteps.length - 1)].text;

                return (
                  <div className="kimi-message-row assistant">
                    <div className="kimi-assistant-wrap">
                      <div className="kimi-assistant-avatar is-thinking">
                        <img
                          src={AI_AVATAR_THINKING}
                          alt="ZapinAI sedang berpikir"
                          className="assistant-avatar-img assistant-avatar-3d"
                          decoding="async"
                        />
                      </div>
                      <div className="kimi-assistant-content rag-thinking-status">
                        <Sparkles size={15} color="#b45309" className="animate-spin-slow rag-thinking-icon" />
                        <span key={loadingStepIdx} className="rag-thinking-text">
                          {currentStepText}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Floating Bottom Dock for Active Chat */}
          <div className="chat-bottom-dock">
            <div className="chat-dock-inner">
              <div className="clean-input-pill clean-input-pill-dock">
                <textarea
                  ref={textareaRef}
                  className="clean-textarea"
                  rows={1}
                  placeholder="Tanyakan lanjutan seputar Tari Zapin Riau..."
                  value={inputQuery}
                  onChange={handleInputResize}
                  onKeyDown={handleKeyDown}
                  disabled={isLoading}
                />

                {isLoading ? (
                  <button
                    type="button"
                    className="clean-stop-btn"
                    onClick={onStopGenerating}
                    title="Hentikan jawaban"
                    aria-label="Hentikan pemrosesan jawaban"
                  >
                    <Square size={13} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`clean-send-btn ${inputQuery.trim() ? 'active' : ''}`}
                    onClick={handleSubmit}
                    disabled={!inputQuery.trim()}
                    title="Kirim pesan"
                  >
                    <ArrowUp size={17} strokeWidth={2.3} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
