import React, { useEffect, useState } from 'react';
import {
  HelpCircle,
  Zap,
  FileText,
  Info,
  Bug,
  X,
  Check,
  Copy
} from 'lucide-react';
import '../styles/help-menu.css';

const SECTION_META = {
  'help-center': { title: 'Pusat Bantuan ZAPIN', icon: HelpCircle },
  shortcuts: { title: 'Pintasan Keyboard', icon: Zap },
  terms: { title: 'Ketentuan Layanan', icon: FileText },
  privacy: { title: 'Kebijakan Privasi', icon: Info },
  'report-bug': { title: 'Laporkan Bug', icon: Bug }
};

const SHORTCUTS = [
  { action: 'Mulai obrolan baru', keys: ['Ctrl', 'Shift', 'O'] },
  { action: 'Cari obrolan', keys: ['Ctrl', 'K'] },
  { action: 'Buka daftar pintasan keyboard', keys: ['Ctrl', '/'] },
  { action: 'Kirim pertanyaan ke ZAPIN', keys: ['Enter'] },
  { action: 'Buat baris baru di kotak pesan', keys: ['Shift', 'Enter'] },
  { action: 'Tutup modal aktif', keys: ['Esc'] }
];

function HelpInfoModalContent({ section, onClose }) {
  const [bugCategory, setBugCategory] = useState('Jawaban / Sitasi RAG');
  const [bugDetail, setBugDetail] = useState('');
  const [submittedReport, setSubmittedReport] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const { title, icon: HeaderIcon } = SECTION_META[section];

  const handleSubmitBug = (e) => {
    e.preventDefault();
    const trimmed = bugDetail.trim();
    if (!trimmed) return;

    const entry = {
      id: `BUG-${Date.now().toString().slice(-6)}`,
      category: bugCategory,
      detail: trimmed,
      createdAt: new Date().toISOString()
    };

    try {
      const existing = JSON.parse(localStorage.getItem('zapin_bug_reports') || '[]');
      localStorage.setItem('zapin_bug_reports', JSON.stringify([entry, ...existing].slice(0, 20)));
    } catch {}

    setSubmittedReport(entry);
    setBugDetail('');
  };

  const handleCopyReport = async () => {
    if (!submittedReport) return;
    const summary = `[${submittedReport.id}] Kategori: ${submittedReport.category}\nDetail: ${submittedReport.detail}`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="simple-modal-overlay" onClick={onClose}>
      <div
        className="help-modal-card animate-fade-in"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="help-modal-header">
          <div className="help-modal-title-row">
            <HeaderIcon size={18} />
            <h3>{title}</h3>
          </div>
          <button
            type="button"
            className="help-modal-close"
            onClick={onClose}
            aria-label="Tutup"
          >
            <X size={16} />
          </button>
        </div>

        <div className="help-modal-body">
          {section === 'help-center' && (
            <div className="help-guide-list">
              <div className="help-legal-meta">
                Panduan singkat penggunaan asisten budaya Tari Zapin Melayu Riau
              </div>
              <div className="help-guide-item">
                <strong>1. Ajukan Pertanyaan Budaya Zapin Riau</strong>
                <p>
                  Ketik pertanyaan seputar sejarah akulturasi Hadramaut dan Melayu Riau, makna
                  estetika, ragam gerak (Tahto, Pecah, Siku Keluang, Tahtim), alat musik
                  pengiring (Gambus dan Marwas), serta tata busana Tari Zapin.
                </p>
              </div>
              <div className="help-guide-item">
                <strong>2. Verifikasi Sumber melalui Sitasi [1]–[4] &amp; Bar Rujukan</strong>
                <p>
                  Klik angka sitasi pada jawaban atau tombol <em>Bar Rujukan</em> di bilah atas
                  untuk membuka kutipan teks asli dokumen PDF tervalidasi, nomor halaman, serta
                  skor kemiripan semantik (<em>Cosine Similarity</em>).
                </p>
              </div>
              <div className="help-guide-item">
                <strong>3. Mode Tamu vs Akun Terdaftar</strong>
                <p>
                  Pengguna tamu dapat langsung bertanya tanpa menyimpan riwayat ke server. Masuk
                  menggunakan akun atau Google OAuth 2.0 untuk menyimpan seluruh riwayat
                  obrolan secara persisten di PostgreSQL beserta judul topik otomatis.
                </p>
              </div>
              <div className="help-guide-item">
                <strong>4. Cari Obrolan (Ctrl+K), Pin, Arsip &amp; Ekspor</strong>
                <p>
                  Gunakan menu <em>Cari obrolan</em> atau tekan <code>Ctrl + K</code> untuk
                  menemukan percakapan lama dengan cepat. Anda juga dapat menyematkan, mengubah
                  judul, mengarsipkan percakapan di sidebar, maupun mengekspor seluruh riwayat
                  ke file JSON melalui menu Pengaturan.
                </p>
              </div>
              <div className="help-guide-item">
                <strong>5. Pengaturan Tampilan &amp; Pintasan Keyboard</strong>
                <p>
                  Sesuaikan tema (Terang/Gelap/Sistem), ukuran teks obrolan (Kecil/Normal/Besar),
                  tampilan sitasi <code>[1][2]</code>, serta perilaku tombol <code>Enter</code>{' '}
                  di menu <em>Pengaturan</em>.
                </p>
              </div>
            </div>
          )}

          {section === 'shortcuts' && (
            <div className="help-shortcut-list">
              {SHORTCUTS.map((item) => (
                <div key={item.action} className="help-shortcut-row">
                  <span>{item.action}</span>
                  <span className="help-kbd-group">
                    {item.keys.map((k, idx) => (
                      <React.Fragment key={k}>
                        {idx > 0 && <span>+</span>}
                        <kbd className="help-kbd">{k}</kbd>
                      </React.Fragment>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}

          {section === 'terms' && (
            <div className="help-legal-content">
              <div className="help-legal-meta">
                Terakhir diperbarui: 2026 • ZAPIN AI Cultural Assistant
              </div>
              <div className="help-legal-block">
                <h4>1. Tujuan &amp; Ruang Lingkup Layanan</h4>
                <p>
                  ZAPIN merupakan sistem asisten tanya jawab berbasis riset akademik yang
                  dikembangkan untuk membantu pelajar, peneliti, budayawan, dan masyarakat umum
                  mengakses pengetahuan seni budaya Tari Zapin Melayu Riau secara interaktif,
                  terstruktur, dan dapat ditelusuri ke sumber ilmiah.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>2. Korpus Pengetahuan Tari Zapin Tervalidasi</h4>
                <p>
                  Seluruh jawaban sistem bersumber dari koleksi dokumen referensi budaya Tari Zapin
                  yang telah dikurasi dan diindeks ke dalam pangkalan vektor menggunakan model{' '}
                  <em>Dense Semantic Retrieval</em> Sentence-BERT. Setiap klaim utama dilengkapi
                  tautan sitasi <code>[1]–[4]</code> yang merujuk pada halaman naskah sumber.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>3. Keterbatasan Jawaban Berbasis RAG &amp; Mekanisme Fallback</h4>
                <p>
                  Sistem bekerja dengan memadukan konteks hasil temu kembali (<em>Top-4 Chunks</em>{' '}
                  dengan ambang batas kemiripan kosinus ≥ 0,30) dan model bahasa Google Gemini.
                  Apabila pertanyaan berada di luar domain Tari Zapin atau tidak ditemukan rujukan
                  yang memadai di korpus, sistem mengaktifkan respons <em>fallback</em> untuk
                  mencegah informasi karangan dan menganjurkan verifikasi ke literatur primer.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>4. Akun Pengguna, Sesi &amp; Riwayat Percakapan</h4>
                <p>
                  Pengguna dapat memilih menggunakan mode tamu tanpa penyimpanan basis data atau
                  mendaftar akun untuk menyinkronkan riwayat percakapan. Pengguna bertanggung jawab
                  menjaga kerahasiaan kata sandi serta kredensial akun yang digunakan untuk masuk
                  ke sistem.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>5. Etika Penggunaan &amp; Penghargaan Sumber Ilmiah</h4>
                <p>
                  Layanan ini ditujukan untuk kepentingan pendidikan, pelestarian warisan budaya
                  takbenda, serta penelitian ilmiah. Pengguna diharapkan memanfaatkan informasi
                  secara bertanggung jawab dan tetap mencantumkan sitasi naskah sumber asli apabila
                  mengutip hasil jawaban untuk karya tulis akademik.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>6. Pengembangan &amp; Pembaruan Layanan</h4>
                <p>
                  Fitur antarmuka, koleksi dokumen referensi, serta parameter pemrosesan RAG dapat
                  diperbarui sewaktu-waktu seiring pengembangan penelitian tugas akhir guna
                  meningkatkan akurasi relevansi dan kenyamanan pengguna.
                </p>
              </div>
            </div>
          )}

          {section === 'privacy' && (
            <div className="help-legal-content">
              <div className="help-legal-meta">
                Terakhir diperbarui: 2026 • Transparansi Data &amp; Privasi Pengguna ZAPIN
              </div>
              <div className="help-legal-block">
                <h4>1. Data Akun &amp; Autentikasi</h4>
                <p>
                  Informasi akun yang dikumpulkan meliputi nama tampilan, username, alamat email,
                  atau profil dasar dari Google OAuth 2.0 untuk kebutuhan identifikasi sesi. Kata
                  sandi akun tidak pernah disimpan dalam bentuk teks biasa, melainkan dienkripsi
                  menggunakan hashing kriptografis PBKDF2-HMAC-SHA256 beserta <em>salt</em> unik.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>2. Penyimpanan Riwayat Percakapan</h4>
                <p>
                  Untuk pengguna terdaftar, riwayat pertanyaan, jawaban asisten, dan metadata sitasi
                  sumber disimpan pada basis data relasional PostgreSQL (Neon) agar dapat diakses
                  lintas sesi. Pada mode tamu (tanpa login), percakapan hanya berada sementara di
                  memori peramban dan tidak disimpan secara persisten di basis data server.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>3. Pemrosesan Kueri Kecerdasan Buatan</h4>
                <p>
                  Pertanyaan yang dikirimkan dipetakan menjadi vektor semantik menggunakan model{' '}
                  Sentence-BERT (<code>paraphrase-multilingual-MiniLM-L12-v2</code>) lalu disintesis
                  bersama konteks korpus oleh Google Gemini API. Data percakapan pengguna tidak
                  digunakan untuk melatih ulang model bahasa dasar dari awal.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>4. Preferensi &amp; Cache Lokal Browser</h4>
                <p>
                  Pengaturan tema (terang/gelap/sistem), ukuran teks obrolan, opsi sitasi, status
                  pin/arsip, serta cache daftar judul sesi disimpan secara lokal di peramban (
                  <code>localStorage</code>) guna mempercepat tampilan antarmuka saat halaman dimuat
                  ulang.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>5. Kendali &amp; Hak Pengguna</h4>
                <p>
                  Melalui menu <em>Pengaturan → Data &amp; Privasi</em> maupun <em>Akun</em>, Anda
                  memiliki kendali penuh untuk mengekspor seluruh riwayat obrolan ke format JSON,
                  menghapus semua riwayat percakapan tanpa menghapus akun, atau menghapus akun
                  beserta seluruh datanya secara permanen.
                </p>
              </div>
              <div className="help-legal-block">
                <h4>6. Keamanan &amp; Pembatasan Akses Data</h4>
                <p>
                  Setiap permintaan riwayat, ekspor, maupun pengelolaan akun divalidasi melalui
                  token sesi terautentikasi (<em>Bearer Token</em>) sehingga data percakapan terisolasi
                  hanya untuk pemilik akun masing-masing.
                </p>
              </div>
            </div>
          )}

          {section === 'report-bug' && (
            <>
              {submittedReport ? (
                <div className="help-bug-success">
                  <strong>Laporan tersimpan ({submittedReport.id})</strong>
                  <span>
                    Terima kasih. Laporan kendala pada kategori{' '}
                    <em>{submittedReport.category}</em> telah dicatat secara lokal untuk
                    evaluasi pengembangan sistem.
                  </span>
                  <button
                    type="button"
                    className="help-bug-copy-btn"
                    onClick={handleCopyReport}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied ? 'Ringkasan Disalin' : 'Salin Ringkasan Laporan'}</span>
                  </button>
                </div>
              ) : (
                <form className="help-bug-form" onSubmit={handleSubmitBug}>
                  <div className="help-bug-field">
                    <label htmlFor="bug-category">Kategori Kendala</label>
                    <select
                      id="bug-category"
                      value={bugCategory}
                      onChange={(e) => setBugCategory(e.target.value)}
                    >
                      <option value="Jawaban / Sitasi RAG">Jawaban / Sitasi RAG</option>
                      <option value="Login & Riwayat Obrolan">Login &amp; Riwayat Obrolan</option>
                      <option value="Tampilan Antarmuka (UI)">Tampilan Antarmuka (UI)</option>
                      <option value="Lainnya">Lainnya</option>
                    </select>
                  </div>

                  <div className="help-bug-field">
                    <label htmlFor="bug-detail">Deskripsi Kendala</label>
                    <textarea
                      id="bug-detail"
                      placeholder="Jelaskan langkah yang terjadi dan hasil yang diharapkan..."
                      value={bugDetail}
                      onChange={(e) => setBugDetail(e.target.value)}
                    />
                  </div>

                  <div className="help-bug-actions">
                    <button
                      type="submit"
                      className="help-bug-submit"
                      disabled={!bugDetail.trim()}
                    >
                      Kirim Laporan
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>

        <div className="help-modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

export default function HelpInfoModal({ section, onClose }) {
  if (!section || !SECTION_META[section]) return null;
  return <HelpInfoModalContent key={section} section={section} onClose={onClose} />;
}
