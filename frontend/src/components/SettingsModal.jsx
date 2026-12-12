import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  UserCircle,
  ShieldCheck,
  Settings,
  Sun,
  Smile,
  ChevronDown,
  LogOut,
  ArrowUpRight,
  ArrowLeft,
  Gauge,
  Zap,
  Database,
  Download,
  PanelLeft,
  PanelLeftClose,
  Bell,
  Info
} from 'lucide-react';
import AccountSettingsTab from './AccountSettingsTab';
import {
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  playNotificationChime,
  sendBrowserNotification
} from '../utils/notifications';

const getInitials = (user) => {
  if (!user) return 'U';
  const name = (user.full_name || '').trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const uname = (user.username || '').trim();
  if (uname) return uname.slice(0, 2).toUpperCase();
  return 'U';
};

export default function SettingsModal({
  isOpen,
  onClose,
  initialTab = 'account',
  currentUser,
  authToken,
  onUserUpdated,
  onAccountDeleted,
  onLogout,
  onClearAllSessions,
  userPrefs = {
    theme: 'light',
    fontSize: 'normal',
    language: 'auto',
    showCitations: true,
    enterToSend: true,
    autoOpenSources: false,
    notifResponseMode: 'off',
    notifCitationToast: true
  },
  setUserPrefs
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'account');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // State Ubah Kata Sandi (Tab Keamanan dan masuk)
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState(null);

  // State Statistik Penggunaan (Tab Penggunaan)
  const [usageStats, setUsageStats] = useState(null);
  const [isLoadingUsage, setIsLoadingUsage] = useState(false);
  const [usageError, setUsageError] = useState('');

  // State Data & Privasi
  const [isExporting, setIsExporting] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const [privacyFeedback, setPrivacyFeedback] = useState(null);

  // State Notifikasi Browser
  const [browserNotifPerm, setBrowserNotifPerm] = useState(() =>
    getBrowserNotificationPermission()
  );
  const [notifFeedback, setNotifFeedback] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'account');
      setSearchQuery('');
      setMobileNavOpen(false);
      setShowPasswordForm(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSecurityFeedback(null);
      setConfirmClearHistory(false);
      setPrivacyFeedback(null);
      setUsageError('');
      setBrowserNotifPerm(getBrowserNotificationPermission());
      setNotifFeedback(null);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'usage' || !authToken) return;

    let cancelled = false;
    const fetchUsage = async () => {
      setIsLoadingUsage(true);
      setUsageError('');
      try {
        const res = await fetch('http://localhost:8000/api/auth/usage', {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.detail || 'Gagal memuat statistik penggunaan.');
        }
        if (!cancelled) {
          setUsageStats(data.usage || null);
        }
      } catch (err) {
        if (!cancelled) {
          setUsageError(err.message || 'Tidak dapat terhubung ke server backend.');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingUsage(false);
        }
      }
    };

    fetchUsage();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, authToken]);

  if (!isOpen || !currentUser) return null;

  const updatePref = (key, value) => {
    if (!setUserPrefs) return;
    setUserPrefs((prev) => ({ ...prev, [key]: value }));
  };

  const handleResponseModeChange = async (mode) => {
    updatePref('notifResponseMode', mode);
    setNotifFeedback(null);

    if (mode === 'push' || mode === 'push_sound') {
      const currentPerm = getBrowserNotificationPermission();
      setBrowserNotifPerm(currentPerm);
      if (currentPerm === 'default') {
        const res = await requestBrowserNotificationPermission();
        setBrowserNotifPerm(res);
        if (res === 'denied') {
          setNotifFeedback({
            type: 'error',
            message:
              'Izin notifikasi browser ditolak. Aktifkan melalui ikon gembok di address bar browser.'
          });
        } else if (res === 'granted') {
          setNotifFeedback({
            type: 'success',
            message: 'Notifikasi Push browser berhasil diaktifkan.'
          });
        }
      } else if (currentPerm === 'denied') {
        setNotifFeedback({
          type: 'error',
          message:
            'Izin notifikasi masih diblokir oleh browser. Silakan izinkan lewat pengaturan situs browser.'
        });
      }
    }
  };

  const handleRequestBrowserPerm = async () => {
    const res = await requestBrowserNotificationPermission();
    setBrowserNotifPerm(res);
    if (res === 'granted') {
      setNotifFeedback({ type: 'success', message: 'Izin notifikasi browser diberikan.' });
    } else if (res === 'denied') {
      setNotifFeedback({
        type: 'error',
        message: 'Izin ditolak. Ubah izin notifikasi pada pengaturan situs browser Anda.'
      });
    } else if (res === 'unsupported') {
      setNotifFeedback({
        type: 'error',
        message: 'Browser atau perangkat ini tidak mendukung Web Notification.'
      });
    }
  };

  const handleTestNotification = async () => {
    playNotificationChime();
    let perm = getBrowserNotificationPermission();
    if (perm === 'default') {
      perm = await requestBrowserNotificationPermission();
    }
    setBrowserNotifPerm(perm);

    const sent = sendBrowserNotification(
      'ZapinAI Cultural Assistant',
      'Notifikasi aktif! Anda akan diberi tahu saat jawaban Tari Zapin siap.'
    );
    setNotifFeedback({
      type: 'success',
      message: sent
        ? 'Suara & notifikasi Push browser berhasil diuji.'
        : 'Suara notifikasi diuji. Aktifkan izin notifikasi browser bila ingin menerima pop-up Push.'
    });
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setSecurityFeedback(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setSecurityFeedback({ type: 'error', message: 'Semua kolom kata sandi wajib diisi.' });
      return;
    }
    if (newPassword.length < 8) {
      setSecurityFeedback({ type: 'error', message: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setSecurityFeedback({
        type: 'error',
        message: 'Kata sandi baru wajib mengandung kombinasi huruf dan angka.'
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setSecurityFeedback({ type: 'error', message: 'Konfirmasi kata sandi baru tidak cocok.' });
      return;
    }
    if (!authToken) {
      setSecurityFeedback({ type: 'error', message: 'Token sesi tidak ditemukan. Silakan masuk ulang.' });
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const res = await fetch('http://localhost:8000/api/auth/password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSecurityFeedback({
          type: 'error',
          message: data.detail || 'Gagal memperbarui kata sandi.'
        });
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordForm(false);
      setSecurityFeedback({
        type: 'success',
        message: data.message || 'Kata sandi berhasil diperbarui.'
      });
    } catch {
      setSecurityFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleExportSessions = async () => {
    if (!authToken) {
      setPrivacyFeedback({ type: 'error', message: 'Token sesi tidak ditemukan.' });
      return;
    }

    setIsExporting(true);
    setPrivacyFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/chat/sessions/export', {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPrivacyFeedback({
          type: 'error',
          message: data.detail || 'Gagal mengekspor riwayat percakapan.'
        });
        return;
      }

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'zapin-riwayat-obrolan.json';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setPrivacyFeedback({
        type: 'success',
        message: `Berhasil mengekspor ${data.total_sessions ?? 0} sesi percakapan ke JSON.`
      });
    } catch {
      setPrivacyFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearAllHistory = async () => {
    if (!authToken) {
      setPrivacyFeedback({ type: 'error', message: 'Token sesi tidak ditemukan.' });
      return;
    }

    setIsClearingHistory(true);
    setPrivacyFeedback(null);
    try {
      const res = await fetch('http://localhost:8000/api/chat/sessions/all', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPrivacyFeedback({
          type: 'error',
          message: data.detail || 'Gagal menghapus riwayat percakapan.'
        });
        return;
      }

      if (onClearAllSessions) {
        onClearAllSessions();
      }
      setConfirmClearHistory(false);
      setUsageStats(null);
      setPrivacyFeedback({
        type: 'success',
        message: data.message || 'Seluruh riwayat percakapan berhasil dihapus.'
      });
    } catch {
      setPrivacyFeedback({
        type: 'error',
        message: 'Tidak dapat terhubung ke server backend.'
      });
    } finally {
      setIsClearingHistory(false);
    }
  };

  const initials = getInitials(currentUser);
  const displayName = currentUser.full_name || currentUser.username || 'Pengguna';

  const accountItems = [
    {
      id: 'security',
      label: 'Keamanan dan masuk',
      keywords: 'keamanan masuk sandi password sesi login sinkronisasi keluar',
      icon: <ShieldCheck size={16} />
    },
    {
      id: 'account',
      label: 'Akun',
      keywords: 'akun profil nama username email hapus',
      icon: <UserCircle size={16} />
    },
    {
      id: 'usage',
      label: 'Penggunaan',
      keywords: 'penggunaan statistik sesi pertanyaan dokumen korpus chunks sbert gemini',
      icon: <Gauge size={16} />
    }
  ];

  const appItems = [
    {
      id: 'general',
      label: 'Umum',
      keywords: 'umum bahasa indonesia melayu sistem pencarian',
      icon: <Settings size={16} />
    },
    {
      id: 'appearance',
      label: 'Tampilan',
      keywords: 'tampilan tema terang gelap sistem ukuran teks font obrolan',
      icon: <Sun size={16} />
    },
    {
      id: 'notifications',
      label: 'Notifikasi',
      keywords: 'notifikasi pemberitahuan push suara bunyi browser respons sitasi rujukan',
      icon: <Bell size={16} />
    },
    {
      id: 'personalization',
      label: 'Personalisasi',
      keywords: 'personalisasi sitasi panel rujukan obrolan',
      icon: <Smile size={16} />
    },
    {
      id: 'keyboard',
      label: 'Keyboard',
      keywords: 'keyboard pintasan shortcut enter kirim pesan obrolan baru',
      icon: <Zap size={16} />
    },
    {
      id: 'about',
      label: 'Tentang ZapinAI',
      keywords: 'tentang zapinai informasi sistem arsitektur rag sentence bert umrah riset',
      icon: <Info size={16} />
    }
  ];

  const privacyItems = [
    {
      id: 'privacy',
      label: 'Data & Privasi',
      keywords: 'data privasi ekspor json hapus riwayat percakapan neon postgresql rag',
      icon: <Database size={16} />
    }
  ];

  const q = searchQuery.trim().toLowerCase();
  const filterItems = (items) =>
    !q
      ? items
      : items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
        );

  const visibleAccountItems = filterItems(accountItems);
  const visibleAppItems = filterItems(appItems);
  const visiblePrivacyItems = filterItems(privacyItems);
  const showProfileRow =
    !q ||
    displayName.toLowerCase().includes(q) ||
    'profil'.includes(q);

  const keyboardShortcuts = [
    { label: 'Obrolan baru', keys: ['Ctrl', 'Shift', 'O'] },
    { label: 'Cari obrolan', keys: ['Ctrl', 'K'] },
    { label: 'Buka Pengaturan', keys: ['Ctrl', ','] },
    { label: 'Sembunyikan / tampilkan sidebar', keys: ['Ctrl', 'B'] },
    { label: 'Buka / tutup Bar Rujukan', keys: ['Ctrl', 'Shift', 'R'] },
    { label: 'Kirim pesan', keys: ['Enter'] },
    { label: 'Baris baru pada pesan', keys: ['Shift', 'Enter'] },
    { label: 'Tutup modal / panel', keys: ['Esc'] }
  ];

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    setMobileNavOpen(false);
  };

  return (
    <div className="settings-modal-backdrop animate-fade-in" onClick={onClose}>
      <div
        className="settings-modal-card animate-scale-up"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Pengaturan Akun"
      >
        {mobileNavOpen && (
          <div
            className="settings-mobile-backdrop"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar Kiri Modal Pengaturan */}
        <aside className={`settings-modal-sidebar ${mobileNavOpen ? 'mobile-open' : ''}`}>
          <div className="settings-sidebar-mobile-header">
            <button
              type="button"
              className="settings-mobile-menu-btn"
              onClick={() => setMobileNavOpen(false)}
              title="Tutup menu pengaturan"
              aria-label="Tutup menu pengaturan"
            >
              <PanelLeftClose size={18} />
            </button>
          </div>

          <button
            type="button"
            className="settings-modal-back-btn"
            onClick={onClose}
            title="Kembali ke aplikasi"
          >
            <ArrowLeft size={16} />
            <span>Kembali ke aplikasi</span>
          </button>

          <div className="settings-modal-search">
            <Search size={15} className="settings-modal-search-icon" />
            <input
              type="text"
              placeholder="Cari"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="settings-modal-nav-scroll">
            {showProfileRow && (
              <div className="settings-modal-group settings-modal-profile-group">
                <div className="settings-modal-group-label">Profil</div>
                <button
                  type="button"
                  className="settings-modal-profile-row"
                  onClick={() => handleSelectTab('account')}
                >
                  <div className="settings-modal-profile-avatar">
                    {currentUser.avatar_url ? (
                      <img src={currentUser.avatar_url} alt={displayName} className="user-avatar-img" />
                    ) : (
                      initials
                    )}
                  </div>
                  <span className="settings-modal-profile-name">{displayName}</span>
                  <ArrowUpRight size={14} className="settings-modal-profile-arrow" />
                </button>
              </div>
            )}

            {visibleAccountItems.length > 0 && (
              <div className="settings-modal-group">
                <div className="settings-modal-group-label">Akun</div>
                {visibleAccountItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`settings-modal-nav-item ${activeTab === item.id ? 'active' : ''}`}
                    onClick={() => handleSelectTab(item.id)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            {visibleAppItems.length > 0 && (
              <div className="settings-modal-group">
                <div className="settings-modal-group-label">Aplikasi</div>
                {visibleAppItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`settings-modal-nav-item ${activeTab === item.id ? 'active' : ''}`}
                    onClick={() => handleSelectTab(item.id)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            {visiblePrivacyItems.length > 0 && (
              <div className="settings-modal-group">
                <div className="settings-modal-group-label">Data &amp; Privasi</div>
                {visiblePrivacyItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`settings-modal-nav-item ${activeTab === item.id ? 'active' : ''}`}
                    onClick={() => handleSelectTab(item.id)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}

            {!showProfileRow &&
              visibleAccountItems.length === 0 &&
              visibleAppItems.length === 0 &&
              visiblePrivacyItems.length === 0 && (
                <div className="settings-modal-empty">Menu tidak ditemukan.</div>
              )}
          </div>
        </aside>

        {/* Area Konten Kanan Modal Pengaturan */}
        <section className="settings-modal-body">
          <div className="settings-mobile-topbar">
            <button
              type="button"
              className="settings-mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              title="Buka menu pengaturan"
              aria-label="Buka menu pengaturan"
            >
              <PanelLeft size={18} />
            </button>
            <button
              type="button"
              className="settings-mobile-menu-btn"
              onClick={onClose}
              title="Tutup Pengaturan"
              aria-label="Tutup Pengaturan"
            >
              <X size={18} />
            </button>
          </div>

          <button
            type="button"
            className="settings-modal-close-btn"
            onClick={onClose}
            title="Tutup Pengaturan"
            aria-label="Tutup Pengaturan"
          >
            <X size={17} />
          </button>

          <div className="settings-modal-body-scroll">
            {activeTab === 'account' && (
              <AccountSettingsTab
                currentUser={currentUser}
                authToken={authToken}
                onUserUpdated={onUserUpdated}
                onAccountDeleted={onAccountDeleted}
              />
            )}

            {activeTab === 'security' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Keamanan dan masuk</h2>
                <p className="settings-modal-subheading">
                  Kelola kata sandi, status sesi aktif, dan sinkronisasi akun Anda
                </p>

                {securityFeedback && (
                  <div className={`account-feedback ${securityFeedback.type}`}>
                    {securityFeedback.message}
                  </div>
                )}

                <div className="settings-modal-section-label">Autentikasi</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Status Sesi</div>
                      <div className="settings-modal-row-desc">
                        Status token autentikasi akun saat ini
                      </div>
                    </div>
                    <div className="settings-modal-row-value status-active">
                      Aktif • Terautentikasi
                    </div>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Sinkronisasi Riwayat</div>
                      <div className="settings-modal-row-desc">
                        Penyimpanan otomatis seluruh riwayat percakapan
                      </div>
                    </div>
                    <div className="settings-modal-row-value">PostgreSQL Cloud</div>
                  </div>

                  <div className="settings-modal-detail-row settings-detail-row-stack">
                    <div className="settings-detail-row-top">
                      <div className="settings-modal-row-left">
                        <div className="settings-modal-row-title">Ubah Kata Sandi</div>
                        <div className="settings-modal-row-desc">
                          Perbarui kata sandi akun ZAPIN Anda secara berkala
                        </div>
                      </div>
                      <button
                        type="button"
                        className="settings-action-btn"
                        onClick={() => {
                          setSecurityFeedback(null);
                          setShowPasswordForm((prev) => !prev);
                        }}
                      >
                        {showPasswordForm ? 'Tutup' : 'Ubah'}
                      </button>
                    </div>

                    {showPasswordForm && (
                      <form className="settings-password-form animate-fade-in" onSubmit={handlePasswordSubmit}>
                        <input
                          type="password"
                          className="settings-password-input"
                          placeholder="Kata sandi saat ini"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          disabled={isUpdatingPassword}
                        />
                        <input
                          type="password"
                          className="settings-password-input"
                          placeholder="Minimal 8 karakter (huruf & angka)"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          disabled={isUpdatingPassword}
                        />
                        <input
                          type="password"
                          className="settings-password-input"
                          placeholder="Konfirmasi kata sandi baru"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          disabled={isUpdatingPassword}
                        />
                        <div className="settings-password-actions">
                          <button
                            type="button"
                            className="account-confirm-cancel-btn"
                            onClick={() => {
                              setShowPasswordForm(false);
                              setCurrentPassword('');
                              setNewPassword('');
                              setConfirmPassword('');
                              setSecurityFeedback(null);
                            }}
                            disabled={isUpdatingPassword}
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            className="settings-password-save-btn"
                            disabled={isUpdatingPassword}
                          >
                            {isUpdatingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Keluar dari perangkat ini</div>
                      <div className="settings-modal-row-desc">
                        Akhiri sesi masuk Anda pada browser saat ini
                      </div>
                    </div>
                    <button
                      type="button"
                      className="settings-clean-logout-btn"
                      onClick={() => {
                        onClose();
                        if (onLogout) onLogout();
                      }}
                    >
                      <LogOut size={14} />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'usage' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Penggunaan</h2>
                <p className="settings-modal-subheading">
                  Ringkasan aktivitas tanya jawab Anda dan kapasitas korpus RAG Tari Zapin
                </p>

                {usageError && (
                  <div className="account-feedback error">{usageError}</div>
                )}

                {isLoadingUsage ? (
                  <div className="settings-usage-loading">Memuat statistik penggunaan...</div>
                ) : (
                  <>
                    <div className="settings-usage-grid">
                      <div className="settings-usage-card">
                        <div className="settings-usage-value">
                          {usageStats ? usageStats.total_sessions : 0}
                        </div>
                        <div className="settings-usage-label">Sesi Percakapan</div>
                      </div>
                      <div className="settings-usage-card">
                        <div className="settings-usage-value">
                          {usageStats ? usageStats.total_questions : 0}
                        </div>
                        <div className="settings-usage-label">Pertanyaan Diajukan</div>
                      </div>
                      <div className="settings-usage-card">
                        <div className="settings-usage-value">
                          {usageStats ? usageStats.total_documents : 0}
                        </div>
                        <div className="settings-usage-label">Dokumen Korpus Zapin</div>
                      </div>
                      <div className="settings-usage-card">
                        <div className="settings-usage-value">
                          {usageStats ? usageStats.total_chunks : 0}
                        </div>
                        <div className="settings-usage-label">Potongan Vektor (Chunks)</div>
                      </div>
                    </div>

                    <div className="settings-modal-section-label">Spesifikasi Mesin RAG</div>

                    <div className="settings-modal-detail-list">
                      <div className="settings-modal-detail-row">
                        <div className="settings-modal-row-left">
                          <div className="settings-modal-row-title">Model Embedding</div>
                          <div className="settings-modal-row-desc">
                            Encoder semantik Sentence-BERT untuk representasi vektor kalimat
                          </div>
                        </div>
                        <div className="settings-modal-row-value">
                          {usageStats?.embedding_model || 'paraphrase-multilingual-MiniLM-L12-v2'} ({usageStats?.embedding_dimension || 384}-dim)
                        </div>
                      </div>

                      <div className="settings-modal-detail-row">
                        <div className="settings-modal-row-left">
                          <div className="settings-modal-row-title">Model Bahasa (LLM)</div>
                          <div className="settings-modal-row-desc">
                            Model generatif untuk menyintesis jawaban tervalidasi
                          </div>
                        </div>
                        <div className="settings-modal-row-value">
                          Google Gemini ({usageStats?.llm_model || 'gemini-3.6-flash'})
                        </div>
                      </div>

                      <div className="settings-modal-detail-row">
                        <div className="settings-modal-row-left">
                          <div className="settings-modal-row-title">Parameter Retrieval</div>
                          <div className="settings-modal-row-desc">
                            Jumlah potongan konteks dan ambang batas kemiripan kosinus
                          </div>
                        </div>
                        <div className="settings-modal-row-value">
                          Top-{usageStats?.top_k || 4} Chunks • Cosine ≥ {(usageStats?.threshold ?? 0.3).toFixed(2).replace('.', ',')}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'general' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Umum</h2>
                <p className="settings-modal-subheading">
                  Pengaturan bahasa dasar dan informasi sistem ZAPIN
                </p>

                <div className="settings-modal-section-label">Konfigurasi</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Bahasa</div>
                      <div className="settings-modal-row-desc">
                        Bahasa utama untuk respons dan antarmuka
                      </div>
                    </div>
                    <div className="settings-clean-select-wrap">
                      <select
                        className="settings-clean-select"
                        value={userPrefs.language}
                        onChange={(e) => updatePref('language', e.target.value)}
                      >
                        <option value="auto">Deteksi otomatis</option>
                        <option value="id">Bahasa Indonesia</option>
                        <option value="ms">Melayu Riau</option>
                        <option value="en">English</option>
                      </select>
                      <ChevronDown size={15} className="settings-clean-select-icon" />
                    </div>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Sistem Pencarian</div>
                      <div className="settings-modal-row-desc">
                        Arsitektur pencocokan naskah Tari Zapin Riau
                      </div>
                    </div>
                    <div className="settings-modal-row-value">
                      Sentence-BERT Multilingual • 384-dim
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'appearance' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Tampilan</h2>
                <p className="settings-modal-subheading">
                  Atur tema visual dan kenyamanan baca teks obrolan
                </p>

                <div className="settings-modal-section-label">Tema &amp; Teks Antarmuka</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Tema</div>
                      <div className="settings-modal-row-desc">
                        Pilih tampilan terang, gelap, atau mengikuti perangkat
                      </div>
                    </div>
                    <div className="settings-clean-select-wrap">
                      <select
                        className="settings-clean-select"
                        value={userPrefs.theme}
                        onChange={(e) => updatePref('theme', e.target.value)}
                      >
                        <option value="light">Terang</option>
                        <option value="dark">Gelap</option>
                        <option value="system">Sistem</option>
                      </select>
                      <ChevronDown size={15} className="settings-clean-select-icon" />
                    </div>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Ukuran Teks Obrolan</div>
                      <div className="settings-modal-row-desc">
                        Sesuaikan ukuran huruf pada gelembung pertanyaan dan jawaban
                      </div>
                    </div>
                    <div className="settings-clean-select-wrap">
                      <select
                        className="settings-clean-select"
                        value={userPrefs.fontSize || 'normal'}
                        onChange={(e) => updatePref('fontSize', e.target.value)}
                      >
                        <option value="small">Kecil</option>
                        <option value="normal">Normal</option>
                        <option value="large">Besar</option>
                      </select>
                      <ChevronDown size={15} className="settings-clean-select-icon" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Notifikasi</h2>
                <p className="settings-modal-subheading">
                  Pilih notifikasi yang ingin Anda terima dan cara menerimanya
                </p>

                {notifFeedback && (
                  <div className={`account-feedback ${notifFeedback.type}`}>
                    {notifFeedback.message}
                  </div>
                )}

                <div className="settings-modal-section-label">Notifikasi ZAPIN</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Respons Jawaban AI</div>
                      <div className="settings-modal-row-desc">
                        Dapatkan notifikasi saat ZAPIN selesai menyusun jawaban, terutama ketika Anda sedang berpindah tab browser
                      </div>
                    </div>
                    <div className="notif-pill-select-wrap">
                      <select
                        className="notif-pill-select"
                        value={userPrefs.notifResponseMode || 'off'}
                        onChange={(e) => handleResponseModeChange(e.target.value)}
                      >
                        <option value="off">Nonaktif</option>
                        <option value="push">Push</option>
                        <option value="sound">Suara</option>
                        <option value="push_sound">Push, Suara</option>
                      </select>
                      <ChevronDown size={14} className="settings-clean-select-icon" />
                    </div>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Rujukan &amp; Sitasi Tervalidasi</div>
                      <div className="settings-modal-row-desc">
                        Tampilkan pemberitahuan ringkas saat dokumen rujukan pakar Tari Zapin ditemukan untuk mendukung jawaban AI
                      </div>
                    </div>
                    <label className="clean-toggle-switch" aria-label="Notifikasi rujukan tervalidasi">
                      <input
                        type="checkbox"
                        checked={userPrefs.notifCitationToast !== false}
                        onChange={(e) => updatePref('notifCitationToast', e.target.checked)}
                      />
                      <span className="clean-toggle-slider" />
                    </label>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Notifikasi Browser</div>
                      <div className="settings-modal-row-desc">
                        Izin notifikasi desktop/mobile browser &amp; uji suara nada halus
                      </div>
                    </div>
                    <div className="notif-action-group">
                      <span className={`notif-perm-badge ${browserNotifPerm}`}>
                        {browserNotifPerm === 'granted'
                          ? 'Diizinkan'
                          : browserNotifPerm === 'denied'
                            ? 'Diblokir browser'
                            : browserNotifPerm === 'unsupported'
                              ? 'Tidak didukung'
                              : 'Belum diizinkan'}
                      </span>
                      {browserNotifPerm === 'default' && (
                        <button
                          type="button"
                          className="settings-action-btn"
                          onClick={handleRequestBrowserPerm}
                        >
                          Izinkan
                        </button>
                      )}
                      <button
                        type="button"
                        className="settings-action-btn"
                        onClick={handleTestNotification}
                      >
                        Uji Notifikasi
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'personalization' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Personalisasi</h2>
                <p className="settings-modal-subheading">
                  Sesuaikan perilaku obrolan dan penyajian sitasi sumber
                </p>

                <div className="settings-modal-section-label">Preferensi Obrolan</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">
                        Tampilkan sitasi sumber [1][2]
                      </div>
                      <div className="settings-modal-row-desc">
                        Menampilkan lencana nomor kutipan dan tombol sumber tervalidasi
                      </div>
                    </div>
                    <label className="clean-toggle-switch" aria-label="Tampilkan sitasi sumber">
                      <input
                        type="checkbox"
                        checked={userPrefs.showCitations}
                        onChange={(e) => updatePref('showCitations', e.target.checked)}
                      />
                      <span className="clean-toggle-slider" />
                    </label>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">
                        Buka panel rujukan secara otomatis
                      </div>
                      <div className="settings-modal-row-desc">
                        Menampilkan panel Bar Rujukan di sisi kanan saat jawaban memiliki sitasi
                      </div>
                    </div>
                    <label className="clean-toggle-switch" aria-label="Buka panel rujukan secara otomatis">
                      <input
                        type="checkbox"
                        checked={userPrefs.autoOpenSources}
                        onChange={(e) => updatePref('autoOpenSources', e.target.checked)}
                      />
                      <span className="clean-toggle-slider" />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'keyboard' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Keyboard</h2>
                <p className="settings-modal-subheading">
                  Atur perilaku tombol Enter dan daftar pintasan keyboard cepat di ZAPIN
                </p>

                <div className="settings-modal-section-label">Perilaku Input</div>

                <div className="settings-modal-detail-list" style={{ marginBottom: '22px' }}>
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">
                        Kirim pesan dengan tombol Enter
                      </div>
                      <div className="settings-modal-row-desc">
                        Tekan Enter untuk mengirim, atau Shift + Enter untuk baris baru
                      </div>
                    </div>
                    <label className="clean-toggle-switch" aria-label="Kirim pesan dengan tombol Enter">
                      <input
                        type="checkbox"
                        checked={userPrefs.enterToSend}
                        onChange={(e) => updatePref('enterToSend', e.target.checked)}
                      />
                      <span className="clean-toggle-slider" />
                    </label>
                  </div>
                </div>

                <div className="settings-modal-section-label">Pintasan Keyboard</div>

                <div className="settings-modal-detail-list">
                  {keyboardShortcuts.map((shortcut) => (
                    <div key={shortcut.label} className="settings-modal-detail-row">
                      <div className="settings-modal-row-left">
                        <div className="settings-modal-row-title">{shortcut.label}</div>
                      </div>
                      <div className="settings-kbd-group">
                        {shortcut.keys.map((k, idx) => (
                          <React.Fragment key={`${shortcut.label}-${k}`}>
                            {idx > 0 && <span className="settings-kbd-plus">+</span>}
                            <kbd className="settings-kbd">{k}</kbd>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'about' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Tentang ZapinAI</h2>
                <p className="settings-modal-subheading">
                  AI Cultural Assistant Budaya Tari Zapin Melayu Riau
                </p>

                <div className="settings-modal-section-label">Informasi Sistem</div>

                <div className="help-legal-content" style={{ marginTop: '14px' }}>
                  <div className="help-legal-block">
                    <h4>1. Ringkasan Sistem</h4>
                    <p>
                      <strong>ZapinAI Cultural Assistant</strong> adalah aplikasi asisten tanya jawab
                      berbasis web yang dirancang untuk mempermudah pelestarian dan penelusuran
                      pengetahuan autentik Tari Zapin Melayu Riau (sejarah, estetika, ragam gerak,
                      musik pengiring, busana, dan nilai adat) dari dokumen rujukan tervalidasi.
                    </p>
                  </div>
                  <div className="help-legal-block">
                    <h4>2. Arsitektur RAG &amp; Dense Semantic Retrieval</h4>
                    <p>
                      Sistem menggabungkan metode <em>Retrieval-Augmented Generation (RAG)</em>{' '}
                      dengan <strong>Sentence-BERT</strong> (<code>paraphrase-multilingual-MiniLM-L12-v2</code>)
                      berdimensi 384. Pertanyaan pengguna dicocokkan menggunakan <em>Cosine Similarity</em>{' '}
                      untuk memilih hingga 4 potongan konteks paling relevan (skor ≥ 0,30) sebelum
                      disintesis oleh Google Gemini menjadi jawaban berbahasa Indonesia yang terarah.
                    </p>
                  </div>
                  <div className="help-legal-block">
                    <h4>3. Fitur Utama Aplikasi</h4>
                    <p>
                      Dilengkapi sitasi interaktif <code>[1]–[4]</code> yang terhubung ke panel Bar
                      Rujukan (menampilkan teks kutipan dan nomor halaman PDF), pencarian obrolan
                      cepat (<code>Ctrl + K</code>), manajemen riwayat sesi di PostgreSQL Neon,
                      ekspor riwayat JSON, serta pengaturan tema dan ukuran teks.
                    </p>
                  </div>
                  <div className="help-legal-block">
                    <h4>4. Konteks Riset Akademik</h4>
                    <p>
                      Dikembangkan sebagai penelitian tugas akhir pada Program Studi Teknik
                      Informatika, Universitas Maritim Raja Ali Haji (UMRAH), sebagai kontribusi
                      penerapan kecerdasan buatan pada domain pelestarian warisan budaya daerah.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="settings-modal-pane">
                <h2 className="settings-modal-heading">Data &amp; Privasi</h2>
                <p className="settings-modal-subheading">
                  Kelola ekspor riwayat percakapan, penghapusan data, dan transparansi pemrosesan RAG
                </p>

                {privacyFeedback && (
                  <div className={`account-feedback ${privacyFeedback.type}`}>
                    {privacyFeedback.message}
                  </div>
                )}

                <div className="settings-modal-section-label">Kendali Riwayat Percakapan</div>

                <div className="settings-modal-detail-list" style={{ marginBottom: '22px' }}>
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Ekspor Riwayat Percakapan</div>
                      <div className="settings-modal-row-desc">
                        Unduh seluruh riwayat tanya jawab beserta sitasi dalam format JSON
                      </div>
                    </div>
                    <button
                      type="button"
                      className="settings-action-btn"
                      onClick={handleExportSessions}
                      disabled={isExporting}
                    >
                      <Download size={14} />
                      <span>{isExporting ? 'Mengekspor...' : 'Ekspor JSON'}</span>
                    </button>
                  </div>

                  <div className="settings-modal-detail-row settings-detail-row-stack">
                    <div className="settings-detail-row-top">
                      <div className="settings-modal-row-left">
                        <div className="settings-modal-row-title">Hapus Semua Riwayat Percakapan</div>
                        <div className="settings-modal-row-desc">
                          Hapus seluruh sesi obrolan Anda tanpa menghapus akun pengguna
                        </div>
                      </div>
                      {!confirmClearHistory && (
                        <button
                          type="button"
                          className="account-delete-pill-btn"
                          onClick={() => {
                            setPrivacyFeedback(null);
                            setConfirmClearHistory(true);
                          }}
                        >
                          Hapus Semua
                        </button>
                      )}
                    </div>

                    {confirmClearHistory && (
                      <div className="account-delete-confirm animate-fade-in">
                        <p className="account-delete-confirm-text">
                          Seluruh riwayat percakapan Anda akan dihapus permanen dari PostgreSQL,
                          sementara akun Anda tetap aktif. Lanjutkan?
                        </p>
                        <div className="account-delete-confirm-actions">
                          <button
                            type="button"
                            className="account-confirm-cancel-btn"
                            onClick={() => setConfirmClearHistory(false)}
                            disabled={isClearingHistory}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            className="account-confirm-delete-btn"
                            onClick={handleClearAllHistory}
                            disabled={isClearingHistory}
                          >
                            {isClearingHistory ? 'Menghapus...' : 'Ya, Hapus Semua'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="settings-modal-section-label">Transparansi &amp; Privasi Data</div>

                <div className="settings-modal-detail-list">
                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Penyimpanan Data</div>
                      <div className="settings-modal-row-desc">
                        Lokasi penyimpanan akun dan riwayat sesi percakapan Anda
                      </div>
                    </div>
                    <div className="settings-modal-row-value">PostgreSQL Neon</div>
                  </div>

                  <div className="settings-modal-detail-row">
                    <div className="settings-modal-row-left">
                      <div className="settings-modal-row-title">Penggunaan Data AI</div>
                      <div className="settings-modal-row-desc">
                        Kebijakan pemrosesan pertanyaan pada sistem ZAPIN
                      </div>
                    </div>
                    <div className="settings-modal-row-value">
                      RAG Tervalidasi — tidak melatih ulang LLM
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
