import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PanelLeftOpen, BookOpen, SquarePen, Bell, X } from 'lucide-react';
import ChatHistorySidebar from './components/ChatHistorySidebar';
import ChatContainer from './components/ChatContainer';
import SourceReferenceDrawer from './components/SourceReferenceDrawer';
import AuthModal from './components/AuthModal';
import SettingsPage from './components/SettingsPage';
import SettingsModal from './components/SettingsModal';
import { playNotificationChime, sendBrowserNotification } from './utils/notifications';
import { apiFetch, apiUrl, AUTH_EXPIRED_EVENT } from './config/api';

const getSessionsCacheKey = (userId) => `zapin_sessions_cache_${userId}`;

const readSessionsCache = (userId) => {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(getSessionsCacheKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeSessionsCache = (userId, list) => {
  if (!userId || !Array.isArray(list)) return;
  try {
    const compact = list
      .filter((s) => s && s.id && !String(s.id).startsWith('guest-'))
      .map((s) => ({
        id: s.id,
        user_id: s.user_id ?? userId,
        title: s.title || 'Obrolan Baru',
        created_at: s.created_at || null,
        updated_at: s.updated_at || null,
        message_count: Number(s.message_count || 0)
      }));
    localStorage.setItem(getSessionsCacheKey(userId), JSON.stringify(compact));
  } catch {}
};

const clearSessionsCache = (userId) => {
  if (!userId) return;
  try {
    localStorage.removeItem(getSessionsCacheKey(userId));
  } catch {}
};

const getActiveSessionKey = (userId) => `zapin_active_session_${userId}`;

const readActiveSessionId = (userId) => {
  if (!userId) return null;
  try {
    return localStorage.getItem(getActiveSessionKey(userId)) || null;
  } catch {
    return null;
  }
};

const writeActiveSessionId = (userId, sessionId) => {
  if (!userId) return;
  try {
    if (sessionId) {
      localStorage.setItem(getActiveSessionKey(userId), String(sessionId));
    } else {
      localStorage.removeItem(getActiveSessionKey(userId));
    }
  } catch {}
};

const clearActiveSessionId = (userId) => {
  if (!userId) return;
  try {
    localStorage.removeItem(getActiveSessionKey(userId));
  } catch {}
};

const getSessionMessagesCacheKey = (userId, sessionId) => `zapin_msgs_${userId}_${sessionId}`;

const readSessionMessagesCache = (userId, sessionId) => {
  if (!userId || !sessionId) return null;
  try {
    const raw = sessionStorage.getItem(getSessionMessagesCacheKey(userId, sessionId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeSessionMessagesCache = (userId, sessionId, msgs) => {
  if (!userId || !sessionId || !Array.isArray(msgs)) return;
  try {
    sessionStorage.setItem(
      getSessionMessagesCacheKey(userId, sessionId),
      JSON.stringify(msgs)
    );
  } catch {}
};

const GUEST_STATE_KEY = 'zapin_guest_state';

const readGuestState = () => {
  try {
    const raw = sessionStorage.getItem(GUEST_STATE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        activeSessionId: parsed.activeSessionId || null
      };
    }
  } catch {}
  return { sessions: [], activeSessionId: null };
};

const writeGuestState = (sessionsList, activeId) => {
  try {
    sessionStorage.setItem(
      GUEST_STATE_KEY,
      JSON.stringify({
        sessions: Array.isArray(sessionsList) ? sessionsList : [],
        activeSessionId: activeId || null
      })
    );
  } catch {}
};

const clearGuestState = () => {
  try {
    sessionStorage.removeItem(GUEST_STATE_KEY);
  } catch {}
};

const extractLastSources = (msgList) => {
  if (!Array.isArray(msgList) || msgList.length === 0) return [];
  const lastWithSources = [...msgList].reverse().find(
    (m) => Array.isArray(m?.sources) && m.sources.length > 0
  );
  return lastWithSources ? lastWithSources.sources : [];
};

const readBootstrapChatState = () => {
  try {
    const token = localStorage.getItem('zapin_token');
    const rawUser = localStorage.getItem('zapin_user');
    const savedUser = rawUser ? JSON.parse(rawUser) : null;

    if (token && savedUser?.id) {
      const cachedSessions = readSessionsCache(savedUser.id);
      const savedActiveId = readActiveSessionId(savedUser.id);
      const cachedMsgs = savedActiveId
        ? readSessionMessagesCache(savedUser.id, savedActiveId)
        : null;

      return {
        sessions: cachedSessions,
        activeSessionId: savedActiveId,
        messages: cachedMsgs || [],
        isLoadingSession: Boolean(savedActiveId && cachedMsgs === null),
        hasMessageCache: cachedMsgs !== null,
        activeSources: extractLastSources(cachedMsgs)
      };
    }

    const guestState = readGuestState();
    const matchedGuestSession = guestState.activeSessionId
      ? guestState.sessions.find((s) => s.id === guestState.activeSessionId)
      : null;
    const guestMsgs = Array.isArray(matchedGuestSession?.messages)
      ? matchedGuestSession.messages
      : [];

    return {
      sessions: guestState.sessions,
      activeSessionId: guestState.activeSessionId,
      messages: guestMsgs,
      isLoadingSession: false,
      hasMessageCache: false,
      activeSources: extractLastSources(guestMsgs)
    };
  } catch {
    return {
      sessions: [],
      activeSessionId: null,
      messages: [],
      isLoadingSession: false,
      hasMessageCache: false,
      activeSources: []
    };
  }
};

export default function App() {
  const [activeTab, setActiveTab] = useState('chat');
  const [previousTab, setPreviousTab] = useState('chat');
  const [settingsSubTab, setSettingsSubTab] = useState('account');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  const closeSidebarOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      setSidebarCollapsed(true);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 768px)');
    const handleViewportChange = (e) => {
      if (e.matches) {
        setSidebarCollapsed(true);
      }
    };
    mq.addEventListener('change', handleViewportChange);
    return () => mq.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const isIOS =
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSimulator = window.self !== window.top;

    if (isIOS) {
      root.setAttribute('data-ios', 'true');
    } else {
      root.removeAttribute('data-ios');
    }

    if (isSimulator) {
      root.setAttribute('data-mobile-simulator', 'true');
    } else {
      root.removeAttribute('data-mobile-simulator');
    }

    const syncViewportHeight = () => {
      const vh = window.visualViewport?.height || window.innerHeight;
      if (vh) {
        root.style.setProperty('--app-height', `${vh}px`);
      }
    };

    syncViewportHeight();
    window.addEventListener('resize', syncViewportHeight);
    window.visualViewport?.addEventListener('resize', syncViewportHeight);

    return () => {
      window.removeEventListener('resize', syncViewportHeight);
      window.visualViewport?.removeEventListener('resize', syncViewportHeight);
    };
  }, []);

  // Autentikasi Pengguna
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem('zapin_user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [authToken, setAuthToken] = useState(() => {
    return localStorage.getItem('zapin_token') || '';
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const openAuthModal = (mode = 'login') => {
    closeSidebarOnMobile();
    setAuthModalMode(mode === 'register' ? 'register' : 'login');
    setAuthModalOpen(true);
  };

  const openSettings = (subTab = 'account') => {
    setSettingsSubTab(subTab);
    closeSidebarOnMobile();
    if (currentUser) {
      setSettingsModalOpen(true);
    } else {
      if (activeTab !== 'settings') {
        setPreviousTab(activeTab);
      }
      setActiveTab('settings');
    }
  };

  // Riwayat percakapan (cache instan per-user + sinkronisasi database PostgreSQL Neon)
  const bootstrapRef = useRef(null);
  if (!bootstrapRef.current) {
    bootstrapRef.current = readBootstrapChatState();
  }
  const [sessions, setSessions] = useState(bootstrapRef.current.sessions);
  const [activeSessionId, setActiveSessionId] = useState(bootstrapRef.current.activeSessionId);
  const [messages, setMessages] = useState(bootstrapRef.current.messages);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingSession, setIsLoadingSession] = useState(bootstrapRef.current.isLoadingSession);
  const sessionMessagesCacheRef = useRef(
    bootstrapRef.current.activeSessionId && bootstrapRef.current.hasMessageCache
      ? { [bootstrapRef.current.activeSessionId]: bootstrapRef.current.messages }
      : {}
  );
  const selectRequestSeqRef = useRef(0);
  const authExpiredHandledRef = useRef(false);
  const activeQueryAbortRef = useRef(null);
  const activeQueryAbortReasonRef = useRef('user');
  const activeQuerySeqRef = useRef(0);

  const cancelInFlightQuery = useCallback((reason = 'reset') => {
    if (activeQueryAbortRef.current) {
      activeQueryAbortReasonRef.current = reason;
      activeQueryAbortRef.current.abort();
      activeQueryAbortRef.current = null;
    }
  }, []);

  // Parameter RAG default (berjalan di belakang layar)
  const [ragParams] = useState({ top_k: 4, threshold: 0.30 });

  // Preferensi Tampilan & Obrolan Pengguna
  const [userPrefs, setUserPrefs] = useState(() => {
    const defaults = {
      theme: 'light',
      fontSize: 'normal',
      language: 'auto',
      showCitations: true,
      enterToSend: true,
      autoOpenSources: false,
      notifResponseMode: 'off',
      notifCitationToast: true
    };
    try {
      const saved = localStorage.getItem('zapin_prefs');
      return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    } catch {
      return defaults;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('zapin_prefs', JSON.stringify(userPrefs));
    } catch {}
  }, [userPrefs]);

  useEffect(() => {
    const applyTheme = () => {
      let resolved = userPrefs.theme;
      if (resolved === 'system') {
        resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
      }
      document.documentElement.setAttribute('data-theme', resolved);
    };

    applyTheme();
    if (userPrefs.theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyTheme();
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [userPrefs.theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font-size', userPrefs.fontSize || 'normal');
  }, [userPrefs.fontSize]);

  // Drawer state (Bar Rujukan Sitasi)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeSources, setActiveSources] = useState(bootstrapRef.current.activeSources);
  const [highlightedCitationId, setHighlightedCitationId] = useState(null);

  // In-app Notification Toast
  const [appToast, setAppToast] = useState(null);
  const toastTimerRef = useRef(null);

  const dismissAppToast = () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setAppToast(null);
  };

  const showAppToast = ({ type = 'info', title, message, actionLabel = null, onAction = null }) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setAppToast({ type, title, message, actionLabel, onAction });
    toastTimerRef.current = setTimeout(() => {
      setAppToast(null);
      toastTimerRef.current = null;
    }, 4200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Fetch daftar sesi dari PostgreSQL (Neon) tanpa otomatis membuka percakapan lama
  const fetchSessions = async (token = authToken, userId = currentUser?.id) => {
    // Mode tamu (belum login): riwayat percakapan hanya disimpan sementara di memori React
    if (!token) {
      setSessions([]);
      setActiveSessionId(null);
      setMessages([]);
      return;
    }

    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      const res = await apiFetch('/api/chat/sessions', { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.sessions) {
          setSessions(data.sessions);
          if (userId) {
            writeSessionsCache(userId, data.sessions);
          }
        }
      }
    } catch (err) {
      console.warn('Gagal memuat sesi dari database PostgreSQL:', err.message);
    }
  };

  useEffect(() => {
    if (authToken) {
      fetchSessions(authToken, currentUser?.id);
      if (activeSessionId && !String(activeSessionId).startsWith('guest-')) {
        handleSelectSession(activeSessionId, authToken, sessions);
      }
    }
  }, []);

  useEffect(() => {
    if (authToken && currentUser?.id) {
      writeSessionsCache(currentUser.id, sessions);
    }
  }, [sessions, authToken, currentUser?.id]);

  useEffect(() => {
    if (authToken && currentUser?.id) {
      const idStr = activeSessionId ? String(activeSessionId) : '';
      if (idStr && !idStr.startsWith('guest-')) {
        writeActiveSessionId(currentUser.id, idStr);
      } else if (!idStr) {
        clearActiveSessionId(currentUser.id);
      }
    } else if (!authToken) {
      writeGuestState(sessions, activeSessionId);
    }
  }, [sessions, activeSessionId, authToken, currentUser?.id]);

  useEffect(() => {
    if (
      authToken &&
      currentUser?.id &&
      activeSessionId &&
      !String(activeSessionId).startsWith('guest-') &&
      !isLoadingSession
    ) {
      writeSessionMessagesCache(currentUser.id, activeSessionId, messages);
    }
  }, [messages, authToken, currentUser?.id, activeSessionId, isLoadingSession]);

  const clearLocalAuthState = useCallback((userIdToClear = currentUser?.id) => {
    cancelInFlightQuery('reset');
    activeQuerySeqRef.current += 1;
    setIsLoading(false);
    clearSessionsCache(userIdToClear);
    clearActiveSessionId(userIdToClear);
    clearGuestState();
    sessionMessagesCacheRef.current = {};
    selectRequestSeqRef.current += 1;
    setIsLoadingSession(false);
    setCurrentUser(null);
    setAuthToken('');
    try {
      localStorage.removeItem('zapin_user');
      localStorage.removeItem('zapin_token');
    } catch {}
    setSessions([]);
    setActiveSessionId(null);
    setMessages([]);
    setActiveSources([]);
    setDrawerOpen(false);
    setSettingsModalOpen(false);
    closeSidebarOnMobile();
  }, [currentUser?.id]);

  useEffect(() => {
    const onAuthExpired = (e) => {
      if (authExpiredHandledRef.current) return;
      let existingToken = '';
      try {
        existingToken = localStorage.getItem('zapin_token') || '';
      } catch {}
      if (!existingToken && !authToken) return;

      authExpiredHandledRef.current = true;
      clearLocalAuthState(currentUser?.id);
      showAppToast({
        type: 'error',
        title: 'Sesi Login Berakhir',
        message:
          e?.detail?.reason ||
          'Sesi login Anda telah berakhir atau akun masuk di perangkat lain. Silakan masuk kembali.'
      });
      setAuthModalMode('login');
      setAuthModalOpen(true);
    };

    window.addEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onAuthExpired);
  }, [authToken, currentUser?.id, clearLocalAuthState]);

  // Handler Auth Berhasil: muat daftar riwayat ke sidebar, tetapi tetap mulai dari percakapan baru
  const handleAuthSuccess = (user, token) => {
    authExpiredHandledRef.current = false;
    clearGuestState();
    clearActiveSessionId(user?.id);
    setCurrentUser(user);
    setAuthToken(token);
    localStorage.setItem('zapin_user', JSON.stringify(user));
    localStorage.setItem('zapin_token', token);
    setSessions(readSessionsCache(user?.id));
    setActiveSessionId(null);
    setMessages([]);
    setActiveSources([]);
    setDrawerOpen(false);
    fetchSessions(token, user?.id);
  };

  // Handler Logout
  const handleLogout = async () => {
    try {
      if (authToken) {
        await fetch(apiUrl('/api/auth/logout'), {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
      }
    } catch (err) {
      console.warn('Logout error:', err.message);
    }
    authExpiredHandledRef.current = false;
    clearLocalAuthState(currentUser?.id);
  };

  const handleUserUpdated = (updatedUser) => {
    setCurrentUser(updatedUser);
    try {
      localStorage.setItem('zapin_user', JSON.stringify(updatedUser));
    } catch {}
  };

  const handleAccountDeleted = () => {
    authExpiredHandledRef.current = false;
    clearLocalAuthState(currentUser?.id);
  };

  const handleClearAllSessions = () => {
    clearSessionsCache(currentUser?.id);
    clearActiveSessionId(currentUser?.id);
    sessionMessagesCacheRef.current = {};
    selectRequestSeqRef.current += 1;
    setIsLoadingSession(false);
    setSessions([]);
    setActiveSessionId(null);
    setMessages([]);
    setActiveSources([]);
    setDrawerOpen(false);

    const userKey = currentUser?.id;
    if (userKey) {
      ['zapin_pinned_sessions', 'zapin_archived_sessions'].forEach((storageKey) => {
        try {
          const raw = localStorage.getItem(storageKey);
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && userKey in parsed) {
            delete parsed[userKey];
            localStorage.setItem(storageKey, JSON.stringify(parsed));
          }
        } catch {}
      });
    }
  };

  // Handler Percakapan Baru
  const handleNewChat = async () => {
    cancelInFlightQuery('reset');
    activeQuerySeqRef.current += 1;
    setIsLoading(false);
    selectRequestSeqRef.current += 1;
    setIsLoadingSession(false);
    setActiveTab('chat');
    setMessages([]);
    setActiveSources([]);
    setDrawerOpen(false);
    closeSidebarOnMobile();

    // Mode tamu: langsung mulai percakapan baru di memori tanpa simpan ke database
    if (!authToken) {
      setActiveSessionId(null);
      return;
    }

    try {
      const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`
      };

      const res = await apiFetch('/api/chat/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Obrolan Baru' })
      });

      if (res.ok) {
        const data = await res.json();
        const newSession = data.session;
        setSessions((prev) => [newSession, ...prev]);
        setActiveSessionId(newSession.id);
        return;
      }
    } catch (err) {
      console.warn('Gagal membuat sesi di cloud database:', err.message);
    }

    setActiveSessionId(Date.now().toString());
  };

  // Handler Pilih Sesi (Cache Memori Instan + Sinkronisasi Cloud PostgreSQL)
  const handleSelectSession = async (id, token = authToken, sessionList = sessions) => {
    if (id !== activeSessionId) {
      cancelInFlightQuery('reset');
      activeQuerySeqRef.current += 1;
      setIsLoading(false);
    }
    const reqSeq = ++selectRequestSeqRef.current;
    setActiveSessionId(id);
    setActiveTab('chat');
    closeSidebarOnMobile();

    const applyMessagesAndSources = (msgList) => {
      setMessages(msgList);
      const lastWithSources = [...msgList].reverse().find(
        (m) => m.sources && m.sources.length > 0
      );
      if (lastWithSources) {
        setActiveSources(lastWithSources.sources);
      } else {
        setActiveSources([]);
        setDrawerOpen(false);
      }
    };

    if (!token || String(id).startsWith('guest-')) {
      setIsLoadingSession(false);
      const selected = sessionList.find((s) => s.id === id);
      const localMessages = selected?.messages || sessionMessagesCacheRef.current[id] || [];
      applyMessagesAndSources(localMessages);
      return;
    }

    const cached = sessionMessagesCacheRef.current[id];
    if (Array.isArray(cached)) {
      setIsLoadingSession(false);
      applyMessagesAndSources(cached);
    } else {
      setMessages([]);
      setActiveSources([]);
      setDrawerOpen(false);
      setIsLoadingSession(true);
    }

    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      const res = await apiFetch(`/api/chat/sessions/${id}`, { headers });
      if (selectRequestSeqRef.current !== reqSeq) return;

      if (res.status === 404 || res.status === 403) {
        delete sessionMessagesCacheRef.current[id];
        clearActiveSessionId(currentUser?.id);
        setActiveSessionId(null);
        setMessages([]);
        setActiveSources([]);
        setDrawerOpen(false);
        return;
      }

      if (res.ok) {
        const data = await res.json();
        if (selectRequestSeqRef.current !== reqSeq) return;

        if (data.session && data.session.messages) {
          const parsedMessages = data.session.messages.map((m) => {
            let safeSources = m.sources;
            if (typeof safeSources === 'string') {
              try { safeSources = JSON.parse(safeSources); } catch { safeSources = []; }
            }
            if (!Array.isArray(safeSources)) safeSources = [];
            return { ...m, sources: safeSources };
          });
          sessionMessagesCacheRef.current[id] = parsedMessages;
          writeSessionMessagesCache(currentUser?.id, id, parsedMessages);
          applyMessagesAndSources(parsedMessages);
          return;
        }
      }
    } catch (err) {
      console.warn('Gagal memuat pesan dari cloud:', err.message);
    } finally {
      if (selectRequestSeqRef.current === reqSeq) {
        setIsLoadingSession(false);
      }
    }

    if (!Array.isArray(cached) && selectRequestSeqRef.current === reqSeq) {
      const selected = sessionList.find((s) => s.id === id);
      if (selected && Array.isArray(selected.messages)) {
        applyMessagesAndSources(selected.messages);
      }
    }
  };

  // Handler Hapus Sesi (Memori Sementara untuk Tamu / PostgreSQL untuk Akun)
  const handleDeleteSession = async (id) => {
    delete sessionMessagesCacheRef.current[id];
    if (authToken && !String(id).startsWith('guest-')) {
      try {
        await apiFetch(`/api/chat/sessions/${id}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
      } catch (err) {
        console.warn('Gagal menghapus sesi dari cloud database:', err.message);
      }
    }

    const updated = sessions.filter((s) => s.id !== id);
    setSessions(updated);
    if (activeSessionId === id) {
      if (updated.length > 0) {
        handleSelectSession(updated[0].id, authToken, updated);
      } else {
        setActiveSessionId(null);
        setMessages([]);
        setActiveSources([]);
        setDrawerOpen(false);
      }
    }
  };

  // Handler Ganti Nama Sesi
  const handleRenameSession = async (id, newTitle) => {
    const cleanTitle = (newTitle || '').trim();
    if (!cleanTitle) return;

    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, title: cleanTitle } : s))
    );

    if (authToken && !String(id).startsWith('guest-')) {
      try {
        const res = await apiFetch(`/api/chat/sessions/${id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
          },
          body: JSON.stringify({ title: cleanTitle })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.session) {
            setSessions((prev) =>
              prev.map((s) => (s.id === id ? { ...s, ...data.session } : s))
            );
          }
        }
      } catch (err) {
        console.warn('Gagal memperbarui judul sesi:', err.message);
      }
    }
  };

  // Handler Bagikan Sesi (Salin transkrip percakapan ke clipboard)
  const handleShareSession = async (id) => {
    const targetSession = sessions.find((s) => s.id === id);
    let sessionMessages = activeSessionId === id ? messages : targetSession?.messages || [];

    if (sessionMessages.length === 0 && authToken && !String(id).startsWith('guest-')) {
      try {
        const res = await apiFetch(`/api/chat/sessions/${id}`, {
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (res.ok) {
          const data = await res.json();
          sessionMessages = data.session?.messages || [];
        }
      } catch (err) {
        console.warn('Gagal mengambil detail sesi untuk dibagikan:', err.message);
      }
    }

    const title = targetSession?.title || 'Percakapan Budaya Zapin';
    const lines = sessionMessages.map((m) => {
      const label = m.sender === 'user' ? 'Pengguna' : 'ZAPIN';
      return `${label}:\n${m.text || ''}`;
    });
    const shareText = lines.length > 0 ? `${title}\n\n${lines.join('\n\n')}` : title;

    try {
      await navigator.clipboard.writeText(shareText);
      return true;
    } catch {
      return false;
    }
  };

  const handleStopGenerating = () => {
    cancelInFlightQuery('user');
  };

  const executeChatQuery = async ({
    queryText,
    baseMessages,
    historySource,
    sessionId,
    isRegenerate = false
  }) => {
    cancelInFlightQuery('reset');
    const controller = new AbortController();
    activeQueryAbortRef.current = controller;
    activeQueryAbortReasonRef.current = 'user';
    const querySeq = ++activeQuerySeqRef.current;

    const persistAssistantTurn = (finalMessages, assistantSources = [], sessionTitle = null) => {
      setMessages(finalMessages);
      if (sessionId) {
        sessionMessagesCacheRef.current[sessionId] = finalMessages;
        if (authToken && currentUser?.id && !String(sessionId).startsWith('guest-')) {
          writeSessionMessagesCache(currentUser.id, sessionId, finalMessages);
        }
      }

      if (assistantSources.length > 0) {
        setActiveSources(assistantSources);
        if (userPrefs.autoOpenSources) {
          setDrawerOpen(true);
        }
      }

      if (sessionId) {
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id === sessionId) {
              const currentTitle = (s.title || '').trim();
              const isPlaceholder =
                !currentTitle ||
                currentTitle === 'Obrolan Baru' ||
                currentTitle === 'Percakapan Budaya Zapin' ||
                /^(hai|halo|hello|hi|hey|assalam|tes|test)\b/i.test(currentTitle);

              return {
                ...s,
                title: sessionTitle && isPlaceholder ? sessionTitle : (s.title || 'Obrolan Baru'),
                message_count: finalMessages.length,
                messages: finalMessages
              };
            }
            return s;
          })
        );
      }
    };

    try {
      const recentHistory = (historySource || [])
        .slice(-6)
        .filter(
          (m) =>
            m &&
            (m.sender === 'user' || m.sender === 'assistant') &&
            m.text &&
            !m.isStopped &&
            !m.isError
        )
        .map((m) => ({
          sender: m.sender,
          text: String(m.text).slice(0, 600)
        }));

      const queryHeaders = { 'Content-Type': 'application/json' };
      if (authToken) {
        queryHeaders['Authorization'] = `Bearer ${authToken}`;
      }
      const res = await apiFetch('/api/chat/query', {
        method: 'POST',
        headers: queryHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          query: queryText,
          top_k: ragParams.top_k,
          threshold: ragParams.threshold,
          language: userPrefs.language || 'auto',
          session_id:
            sessionId && !String(sessionId).startsWith('guest-')
              ? sessionId
              : null,
          history: recentHistory,
          regenerate: Boolean(isRegenerate)
        })
      });

      if (activeQuerySeqRef.current !== querySeq) return;

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Server status: ${res.status}`);
      }

      const data = await res.json();
      if (activeQuerySeqRef.current !== querySeq) return;

      const assistantMsg = {
        id: data.message_id || `local-ast-${Date.now()}`,
        sender: 'assistant',
        text: data.answer,
        sources: data.sources || [],
        rating: null,
        highestSimilarity: data.highest_similarity || 0,
        traceabilityRate: data.source_traceability_rate || 1.0,
        timestamp: new Date().toISOString()
      };

      const finalMessages = [...baseMessages, assistantMsg];
      persistAssistantTurn(finalMessages, data.sources || [], data.session_title || null);

      const notifMode = userPrefs.notifResponseMode || 'off';
      if (notifMode === 'sound' || notifMode === 'push_sound') {
        playNotificationChime();
      }
      if ((notifMode === 'push' || notifMode === 'push_sound') && typeof document !== 'undefined' && document.hidden) {
        const cleanSnippet = String(data.answer || '')
          .replace(/[*_`#>\[\]]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 100);
        sendBrowserNotification(
          'ZAPIN telah menjawab',
          cleanSnippet || 'Jawaban budaya Tari Zapin Anda sudah siap.'
        );
      }
      if (userPrefs.notifCitationToast !== false && data.sources && data.sources.length > 0) {
        showAppToast({
          type: 'success',
          title: 'Rujukan Pakar Ditemukan',
          message: `${data.sources.length} sumber tervalidasi mendukung jawaban ini.`,
          actionLabel: 'Lihat',
          onAction: () => {
            setActiveSources(data.sources);
            setDrawerOpen(true);
          }
        });
      }
    } catch (err) {
      if (activeQuerySeqRef.current !== querySeq) return;
      if (err?.name === 'AbortError') {
        if (activeQueryAbortReasonRef.current === 'user') {
          const stoppedMsg = {
            id: `local-stop-${Date.now()}`,
            sender: 'assistant',
            text: 'Pemrosesan jawaban dihentikan.',
            sources: [],
            rating: null,
            isStopped: true,
            timestamp: new Date().toISOString()
          };
          persistAssistantTurn([...baseMessages, stoppedMsg]);
        }
        return;
      }

      const errorMsg = {
        id: `local-err-${Date.now()}`,
        sender: 'assistant',
        text: `Maaf, terjadi kendala saat memproses permintaan (${err.message}). Pastikan koneksi dan server backend berjalan normal.`,
        sources: [],
        rating: null,
        isError: true,
        timestamp: new Date().toISOString()
      };
      persistAssistantTurn([...baseMessages, errorMsg]);
    } finally {
      if (activeQueryAbortRef.current === controller) {
        activeQueryAbortRef.current = null;
      }
      if (activeQuerySeqRef.current === querySeq) {
        setIsLoading(false);
      }
    }
  };

  // Handler Kirim Pesan RAG (Mendukung Mode Tamu Sementara & Mode Login Cloud)
  const handleSendMessage = async (queryText) => {
    const userMsg = { sender: 'user', text: queryText, timestamp: new Date().toISOString() };
    const prevMessages = messages;
    const updatedMessages = [...prevMessages, userMsg];
    setMessages(updatedMessages);
    setIsLoading(true);

    let currentSessionId = activeSessionId;

    // Jika sudah login dan belum ada sesi aktif, buat sesi baru dengan judul default 'Obrolan Baru'
    if (authToken && !currentSessionId) {
      try {
        const headers = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`
        };

        const sessRes = await apiFetch('/api/chat/sessions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ title: 'Obrolan Baru' })
        });

        if (sessRes.ok) {
          const sessData = await sessRes.json();
          currentSessionId = sessData.session.id;
          setActiveSessionId(currentSessionId);
          setSessions((prev) => [sessData.session, ...prev]);
        }
      } catch (err) {
        console.warn('Gagal inisialisasi sesi otomatis:', err.message);
      }
    } else if (!authToken) {
      // Mode tamu: simpan sementara di memori state React (hilang saat halaman di-refresh)
      if (!currentSessionId) {
        currentSessionId = `guest-${Date.now()}`;
        setActiveSessionId(currentSessionId);
        const guestSession = {
          id: currentSessionId,
          title: 'Obrolan Baru',
          isTemporary: true,
          message_count: updatedMessages.length,
          messages: updatedMessages
        };
        setSessions((prev) => [guestSession, ...prev]);
      } else {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === currentSessionId
              ? {
                  ...s,
                  message_count: updatedMessages.length,
                  messages: updatedMessages
                }
              : s
          )
        );
      }
    }

    await executeChatQuery({
      queryText,
      baseMessages: updatedMessages,
      historySource: prevMessages,
      sessionId: currentSessionId,
      isRegenerate: false
    });
  };

  // Handler Buat Ulang Jawaban AI (Regenerate)
  const handleRegenerateMessage = async (assistantIdx) => {
    if (isLoading || !Array.isArray(messages) || assistantIdx < 1) return;

    let userIdx = -1;
    for (let i = assistantIdx - 1; i >= 0; i -= 1) {
      if (messages[i]?.sender === 'user' && (messages[i]?.text || '').trim()) {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;

    const queryText = messages[userIdx].text.trim();
    const historySource = messages.slice(0, userIdx);
    const baseMessages = messages.slice(0, userIdx + 1);

    setMessages(baseMessages);
    if (activeSessionId) {
      sessionMessagesCacheRef.current[activeSessionId] = baseMessages;
    }
    setIsLoading(true);

    await executeChatQuery({
      queryText,
      baseMessages,
      historySource,
      sessionId: activeSessionId,
      isRegenerate: true
    });
  };

  // Handler Rating Jawaban AI (👍 / 👎)
  const handleRateMessage = async (msgIndex, clickedRating) => {
    const targetMsg = messages[msgIndex];
    if (!targetMsg || targetMsg.sender !== 'assistant') return;

    const prevRating = targetMsg.rating || null;
    const nextRating = prevRating === clickedRating ? null : clickedRating;

    const applyRating = (ratingVal) => {
      const updated = messages.map((m, idx) =>
        idx === msgIndex ? { ...m, rating: ratingVal } : m
      );
      setMessages(updated);
      if (activeSessionId) {
        sessionMessagesCacheRef.current[activeSessionId] = updated;
        if (authToken && currentUser?.id && !String(activeSessionId).startsWith('guest-')) {
          writeSessionMessagesCache(currentUser.id, activeSessionId, updated);
        } else {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSessionId ? { ...s, messages: updated } : s
            )
          );
        }
      }
    };

    applyRating(nextRating);

    if (authToken && targetMsg.id && !String(targetMsg.id).startsWith('local-')) {
      try {
        const res = await apiFetch(`/api/chat/messages/${targetMsg.id}/rating`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
          },
          body: JSON.stringify({ rating: nextRating })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          applyRating(prevRating);
          showAppToast({
            type: 'error',
            title: 'Gagal Menyimpan Penilaian',
            message: errData.detail || 'Penilaian tidak dapat disimpan.'
          });
          return;
        }
      } catch {
        applyRating(prevRating);
        showAppToast({
          type: 'error',
          title: 'Gagal Menyimpan Penilaian',
          message: 'Tidak dapat terhubung ke server backend.'
        });
        return;
      }
    }
  };

  // Handler Buka Sumber Rujukan (Bar Kanan)
  const handleOpenSources = (sources, citationId) => {
    let safeList = [];
    if (Array.isArray(sources)) {
      safeList = sources;
    } else if (typeof sources === 'string') {
      try {
        const p = JSON.parse(sources);
        if (Array.isArray(p)) safeList = p;
      } catch {
        safeList = [];
      }
    }
    setActiveSources(safeList);
    setHighlightedCitationId(citationId);
    setDrawerOpen(true);
  };

  const handleSelectTab = (tab) => {
    if (tab === 'settings' && activeTab !== 'settings') {
      setPreviousTab(activeTab);
    }
    setActiveTab(tab);
    closeSidebarOnMobile();
  };

  useEffect(() => {
    const handleGlobalShortcuts = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;

      const key = (e.key || '').toLowerCase();
      const target = e.target;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.shiftKey && key === 'o') {
        e.preventDefault();
        handleNewChat();
        return;
      }

      if (!e.shiftKey && key === ',') {
        e.preventDefault();
        openSettings('account');
        return;
      }

      if (!e.shiftKey && key === 'b' && !isEditable) {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      if (e.shiftKey && key === 'r' && activeSources.length > 0) {
        e.preventDefault();
        setDrawerOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, [authToken, currentUser, activeTab, activeSources.length]);

  return (
    <div className={`app-layout ${settingsModalOpen && Boolean(currentUser) ? 'settings-open' : ''}`}>
      {!sidebarCollapsed && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setSidebarCollapsed(true)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (Tetap tampil termasuk saat membuka Pengaturan) */}
      <ChatHistorySidebar
        isCollapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        setSettingsSubTab={setSettingsSubTab}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
        onShareSession={handleShareSession}
        currentUser={currentUser}
        onOpenAuthModal={openAuthModal}
        onOpenSettings={openSettings}
        onLogout={handleLogout}
        onCloseMobileSidebar={closeSidebarOnMobile}
      />

      {/* Main Content Stage */}
      <div className="main-stage">
        {activeTab === 'settings' ? (
          <SettingsPage
            onBack={() => setActiveTab(previousTab || 'chat')}
            currentUser={currentUser}
            onLogout={handleLogout}
            userPrefs={userPrefs}
            setUserPrefs={setUserPrefs}
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={() => setSidebarCollapsed(false)}
          />
        ) : (
          <>
            {/* Clean Top Header Bar */}
            <div className="stage-top-bar">
              <div className="top-bar-left-slot">
                {sidebarCollapsed && (
                  <>
                    <button
                      type="button"
                      className="sidebar-uncollapse-btn"
                      onClick={() => setSidebarCollapsed(false)}
                      title="Buka bilah samping"
                      aria-label="Buka menu sidebar"
                    >
                      <PanelLeftOpen size={18} />
                    </button>
                    <span className="top-brand-name">
                      <img
                        src="/Logo%20Z%20Penari%20dan%20Robot%20Chatbot.png"
                        alt="Logo ZAPIN"
                        className="brand-logo-img brand-logo-img-sm"
                      />
                      <span>ZAPIN</span>
                    </span>
                    <button
                      type="button"
                      className="mobile-new-chat-btn"
                      onClick={handleNewChat}
                      title="Obrolan baru"
                      aria-label="Obrolan baru"
                    >
                      <SquarePen size={17} />
                    </button>
                  </>
                )}
              </div>

              <div className="top-bar-right-slot">
                {activeTab === 'chat' && activeSources && activeSources.length > 0 && (
                  <button
                    className={`top-source-toggle-btn ${drawerOpen ? 'active' : ''}`}
                    onClick={() => setDrawerOpen(!drawerOpen)}
                    title={drawerOpen ? "Tutup bar kanan rujukan" : "Buka bar kanan rujukan sumber"}
                  >
                    <BookOpen size={14} color={drawerOpen ? "#b45309" : "currentColor"} />
                    <span>{drawerOpen ? "Tutup Bar Rujukan" : `Bar Rujukan (${activeSources.length})`}</span>
                  </button>
                )}

                {!currentUser && (
                  <div className="clean-header-auth-group">
                    <button
                      type="button"
                      className="btn-clean-primary"
                      onClick={() => openAuthModal('login')}
                      title="Masuk ke Akun"
                    >
                      Masuk
                    </button>
                    <button
                      type="button"
                      className="btn-clean-outline"
                      onClick={() => openAuthModal('register')}
                      title="Daftar Akun Baru"
                    >
                      Daftar gratis
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Workspace Body with Docked Bar Kanan Support */}
            <div className="stage-workspace-body">
              <div className="stage-main-scrollable">
                <ChatContainer
                  messages={messages}
                  onSendMessage={handleSendMessage}
                  isLoading={isLoading}
                  isLoadingSession={isLoadingSession}
                  activeSessionId={activeSessionId}
                  onOpenSources={handleOpenSources}
                  onRateMessage={handleRateMessage}
                  onStopGenerating={handleStopGenerating}
                  onRegenerateMessage={handleRegenerateMessage}
                  currentUser={currentUser}
                  onOpenAuthModal={openAuthModal}
                  userPrefs={userPrefs}
                />
              </div>

              {/* Bar Kanan (Docked Right Side Panel) */}
              {drawerOpen && (
                <div
                  className="mobile-drawer-backdrop"
                  onClick={() => setDrawerOpen(false)}
                  aria-hidden="true"
                />
              )}
              <SourceReferenceDrawer
                isOpen={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                sources={activeSources}
                highlightedId={highlightedCitationId}
                onSelectCitation={(id) => setHighlightedCitationId(id)}
              />
            </div>
          </>
        )}
      </div>

      {/* Modal Autentikasi Pengguna (Login & Register) */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        initialMode={authModalMode}
      />

      {/* Modal Card Pengaturan untuk User Login */}
      <SettingsModal
        isOpen={settingsModalOpen && Boolean(currentUser)}
        onClose={() => setSettingsModalOpen(false)}
        initialTab={settingsSubTab}
        currentUser={currentUser}
        authToken={authToken}
        onUserUpdated={handleUserUpdated}
        onAccountDeleted={handleAccountDeleted}
        onLogout={handleLogout}
        onClearAllSessions={handleClearAllSessions}
        userPrefs={userPrefs}
        setUserPrefs={setUserPrefs}
      />

      {appToast && (
        <div className={`app-toast-banner ${appToast.type || 'info'}`} role="status" aria-live="polite">
          <div className="app-toast-icon">
            <Bell size={16} />
          </div>
          <div className="app-toast-body">
            <div className="app-toast-title">{appToast.title}</div>
            <div className="app-toast-message">{appToast.message}</div>
          </div>
          {appToast.actionLabel && appToast.onAction && (
            <button
              type="button"
              className="app-toast-action"
              onClick={() => {
                appToast.onAction();
                dismissAppToast();
              }}
            >
              {appToast.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="app-toast-close"
            onClick={dismissAppToast}
            aria-label="Tutup notifikasi"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
