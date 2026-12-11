import React from 'react';
import { ArrowLeft, ChevronDown, LogOut, PanelLeftOpen } from 'lucide-react';
import { requestBrowserNotificationPermission, getBrowserNotificationPermission } from '../utils/notifications';

export default function SettingsPage({
  onBack,
  currentUser,
  onLogout,
  userPrefs = {
    theme: 'light',
    language: 'auto',
    showCitations: true,
    enterToSend: true,
    autoOpenSources: false,
    notifResponseMode: 'off',
    notifCitationToast: true
  },
  setUserPrefs,
  sidebarCollapsed = false,
  onExpandSidebar
}) {
  const updatePref = (key, value) => {
    if (!setUserPrefs) return;
    setUserPrefs((prev) => ({ ...prev, [key]: value }));
  };

  const displayName = currentUser?.full_name || currentUser?.username || '';
  const userEmail = currentUser?.email || '';
  const avatarInitial = (displayName || 'U')[0].toUpperCase();

  return (
    <div className="settings-clean-view animate-fade-in">
      {/* Header Pengaturan: Tombol Kembali Bulat di Kiri, Judul Pengaturan di Tengah */}
      <header className="settings-clean-header">
        <div className="settings-clean-header-left">
          {sidebarCollapsed && onExpandSidebar && (
            <button
              type="button"
              className="sidebar-uncollapse-btn"
              onClick={onExpandSidebar}
              title="Buka bilah samping"
            >
              <PanelLeftOpen size={18} />
            </button>
          )}
          <button
            id="settings-back-btn"
            type="button"
            className="settings-circle-back-btn"
            onClick={onBack}
            title="Kembali ke Obrolan"
            aria-label="Kembali ke Obrolan"
          >
            <ArrowLeft size={16} />
          </button>
        </div>

        <h1 className="settings-clean-title">Pengaturan</h1>

        <div className="settings-clean-header-right" />
      </header>

      {/* Konten Single-Column Terpusat */}
      <div className="settings-clean-scroll">
        <div className="settings-clean-container">
          {/* Seksi 1: Umum */}
          <section className="settings-clean-section">
            <h2 className="settings-clean-section-title">Umum</h2>
            <div className="settings-clean-card">
              <div className="settings-clean-row">
                <label htmlFor="pref-theme" className="settings-clean-label">
                  Tampilan
                </label>
                <div className="settings-clean-select-wrap">
                  <select
                    id="pref-theme"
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

              <div className="settings-clean-row-divider" />

              <div className="settings-clean-row">
                <label htmlFor="pref-language" className="settings-clean-label">
                  Bahasa
                </label>
                <div className="settings-clean-select-wrap">
                  <select
                    id="pref-language"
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
            </div>
          </section>

          {/* Seksi 2: Preferensi Obrolan (Disesuaikan dengan Sistem ZAPIN) */}
          <section className="settings-clean-section">
            <h2 className="settings-clean-section-title">Preferensi Obrolan</h2>
            <div className="settings-clean-card">
              <div className="settings-clean-row settings-clean-row-toggle">
                <div className="settings-clean-text-col">
                  <div className="settings-clean-item-title">Tampilkan sitasi sumber [1][2]</div>
                  <p className="settings-clean-item-desc">
                    Menampilkan nomor kutipan dan tombol sumber rujukan tervalidasi pada setiap
                    jawaban mengenai Tari Zapin Riau.
                  </p>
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

              <div className="settings-clean-row-divider" />

              <div className="settings-clean-row settings-clean-row-toggle">
                <div className="settings-clean-text-col">
                  <div className="settings-clean-item-title">Kirim pesan dengan tombol Enter</div>
                  <p className="settings-clean-item-desc">
                    Tekan Enter untuk mengirim pertanyaan secara langsung, atau gunakan Shift + Enter
                    untuk menambahkan baris baru.
                  </p>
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

              <div className="settings-clean-row-divider" />

              <div className="settings-clean-row settings-clean-row-toggle">
                <div className="settings-clean-text-col">
                  <div className="settings-clean-item-title">Buka panel rujukan secara otomatis</div>
                  <p className="settings-clean-item-desc">
                    Membuka panel Bar Rujukan naskah di sisi kanan secara otomatis setiap kali
                    jawaban baru memiliki kutipan sumber.
                  </p>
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
          </section>

          {/* Seksi 3: Notifikasi */}
          <section className="settings-clean-section">
            <h2 className="settings-clean-section-title">Notifikasi</h2>
            <div className="settings-clean-card">
              <div className="settings-clean-row">
                <div className="settings-clean-text-col">
                  <div className="settings-clean-item-title">Respons Jawaban AI</div>
                  <p className="settings-clean-item-desc">
                    Dapatkan pemberitahuan saat ZAPIN selesai menjawab, termasuk saat Anda pindah tab.
                  </p>
                </div>
                <div className="settings-clean-select-wrap">
                  <select
                    className="settings-clean-select"
                    value={userPrefs.notifResponseMode || 'off'}
                    onChange={async (e) => {
                      const val = e.target.value;
                      updatePref('notifResponseMode', val);
                      if ((val === 'push' || val === 'push_sound') && getBrowserNotificationPermission() === 'default') {
                        await requestBrowserNotificationPermission();
                      }
                    }}
                  >
                    <option value="off">Nonaktif</option>
                    <option value="push">Push</option>
                    <option value="sound">Suara</option>
                    <option value="push_sound">Push, Suara</option>
                  </select>
                  <ChevronDown size={15} className="settings-clean-select-icon" />
                </div>
              </div>

              <div className="settings-clean-row-divider" />

              <div className="settings-clean-row settings-clean-row-toggle">
                <div className="settings-clean-text-col">
                  <div className="settings-clean-item-title">Rujukan &amp; Sitasi Tervalidasi</div>
                  <p className="settings-clean-item-desc">
                    Tampilkan notifikasi ringkas saat dokumen rujukan Tari Zapin ditemukan.
                  </p>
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
            </div>
          </section>

          {/* Seksi 3: Tentang ZapinAI */}
          <section className="settings-clean-section">
            <h2 className="settings-clean-section-title">Tentang ZapinAI</h2>
            <div className="settings-clean-card" style={{ padding: '18px 20px' }}>
              <div className="help-legal-content">
                <div className="help-legal-meta">
                  AI Cultural Assistant Budaya Tari Zapin Melayu Riau
                </div>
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
          </section>

          {/* Seksi 4: Akun (Hanya tampil bila pengguna sudah login) */}
          {currentUser && (
            <section className="settings-clean-section">
              <h2 className="settings-clean-section-title">Akun</h2>
              <div className="settings-clean-card">
                <div className="settings-clean-row">
                  <div className="settings-clean-account-info">
                    <div className="settings-clean-account-avatar">
                      {currentUser.avatar_url ? (
                        <img src={currentUser.avatar_url} alt={displayName} className="user-avatar-img" />
                      ) : (
                        avatarInitial
                      )}
                    </div>
                    <div>
                      <div className="settings-clean-item-title">{displayName}</div>
                      <div className="settings-clean-item-desc" style={{ marginTop: '2px' }}>
                        {userEmail || currentUser.username}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="settings-clean-logout-btn"
                    onClick={() => {
                      if (onLogout) onLogout();
                      onBack();
                    }}
                  >
                    <LogOut size={14} />
                    <span>Keluar</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
