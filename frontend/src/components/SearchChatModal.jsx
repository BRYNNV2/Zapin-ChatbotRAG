import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, X, SquarePen, MessageSquare } from 'lucide-react';

function getSessionBucket(session) {
  const rawDate = session?.updated_at || session?.created_at;
  if (!rawDate) return 'Sebelumnya';

  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return 'Sebelumnya';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.floor((startOfToday - startOfDate) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return 'Hari ini';
  if (diffDays <= 7) return '7 Hari Terakhir';
  return 'Sebelumnya';
}

export default function SearchChatModal({
  isOpen,
  onClose,
  sessions = [],
  activeSessionId,
  pinnedIds = [],
  archivedIds = [],
  onSelectSession,
  onNewChat
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isOpen]);

  const trimmedQuery = query.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!trimmedQuery) return sessions;
    return sessions.filter((sess) => {
      const titleMatch = (sess.title || 'Percakapan Budaya Zapin')
        .toLowerCase()
        .includes(trimmedQuery);
      if (titleMatch) return true;
      if (Array.isArray(sess.messages)) {
        return sess.messages.some((msg) =>
          (msg?.text || '').toLowerCase().includes(trimmedQuery)
        );
      }
      return false;
    });
  }, [sessions, trimmedQuery]);

  const groupedBuckets = useMemo(() => {
    const order = ['Hari ini', '7 Hari Terakhir', 'Sebelumnya'];
    const map = { 'Hari ini': [], '7 Hari Terakhir': [], 'Sebelumnya': [] };

    filteredSessions.forEach((sess) => {
      const bucket = getSessionBucket(sess);
      map[bucket].push(sess);
    });

    return order
      .filter((label) => map[label].length > 0)
      .map((label) => ({ label, items: map[label] }));
  }, [filteredSessions]);

  const flatItems = useMemo(() => {
    const list = [];
    if (!trimmedQuery) {
      list.push({ type: 'new-chat', id: '__new_chat__' });
    }
    groupedBuckets.forEach((group) => {
      group.items.forEach((sess) => {
        list.push({ type: 'session', id: sess.id, session: sess });
      });
    });
    return list;
  }, [trimmedQuery, groupedBuckets]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [trimmedQuery, isOpen]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-search-index="${selectedIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, isOpen]);

  const triggerItem = (item) => {
    if (!item) return;
    if (item.type === 'new-chat') {
      onClose();
      if (onNewChat) onNewChat();
    } else if (item.type === 'session') {
      onClose();
      if (onSelectSession) onSelectSession(item.session.id);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (flatItems.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % flatItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        triggerItem(flatItems[selectedIndex]);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, flatItems, selectedIndex, onClose]);

  if (!isOpen) return null;

  let runningIndex = 0;

  return (
    <div className="search-chat-backdrop animate-fade-in" onClick={onClose}>
      <div
        className="search-chat-card animate-scale-up"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Cari obrolan"
      >
        <div className="search-chat-header">
          <Search size={17} className="search-chat-leading-icon" />
          <input
            ref={inputRef}
            type="text"
            className="search-chat-input"
            placeholder="Cari obrolan..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button
              type="button"
              className="search-chat-icon-btn"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              title="Bersihkan pencarian"
              aria-label="Bersihkan pencarian"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="button"
            className="search-chat-icon-btn"
            onClick={onClose}
            title="Tutup (Esc)"
            aria-label="Tutup"
          >
            <X size={17} />
          </button>
        </div>

        <div ref={listRef} className="search-chat-list">
          {!trimmedQuery && (() => {
            const idx = runningIndex++;
            return (
              <button
                type="button"
                data-search-index={idx}
                className={`search-chat-item search-chat-new-action ${
                  selectedIndex === idx ? 'selected' : ''
                }`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => triggerItem({ type: 'new-chat' })}
              >
                <SquarePen size={16} className="search-chat-item-icon" />
                <span className="search-chat-item-title">Obrolan baru</span>
              </button>
            );
          })()}

          {filteredSessions.length === 0 ? (
            <div className="search-chat-empty">
              {sessions.length === 0
                ? 'Belum ada riwayat obrolan.'
                : 'Tidak ada obrolan yang cocok.'}
            </div>
          ) : (
            groupedBuckets.map((group) => (
              <div key={group.label} className="search-chat-group">
                <div className="search-chat-group-label">{group.label}</div>
                {group.items.map((sess) => {
                  const idx = runningIndex++;
                  const isPinned = pinnedIds.includes(sess.id);
                  const isArchived = archivedIds.includes(sess.id);
                  const isCurrent = sess.id === activeSessionId;
                  return (
                    <button
                      key={sess.id}
                      type="button"
                      data-search-index={idx}
                      className={`search-chat-item ${
                        selectedIndex === idx ? 'selected' : ''
                      } ${isCurrent ? 'current' : ''}`}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => triggerItem({ type: 'session', session: sess })}
                    >
                      <MessageSquare size={15} className="search-chat-item-icon" />
                      <span className="search-chat-item-title">
                        {sess.title || 'Percakapan Budaya Zapin'}
                      </span>
                      {isPinned && (
                        <span className="search-chat-badge pinned">Disematkan</span>
                      )}
                      {!isPinned && isArchived && (
                        <span className="search-chat-badge archived">Diarsipkan</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="search-chat-footer">
          <span>↑↓ Navigasi • Enter Buka • Esc Tutup</span>
        </div>
      </div>
    </div>
  );
}
