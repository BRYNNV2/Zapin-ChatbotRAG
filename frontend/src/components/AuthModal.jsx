import React, { useState, useEffect, useRef } from 'react';
import { X, Check, Sparkles, Mail, User } from 'lucide-react';
import zapinDancerArt from '../assets/zapin_login_dancer.png';

const GOOGLE_CLIENT_ID = '958780297350-1f7cicsb2nei8rcvtpibfvptv452s902.apps.googleusercontent.com';

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

export default function AuthModal({ isOpen, onClose, onAuthSuccess, initialMode = 'login' }) {
  const [isRegister, setIsRegister] = useState(initialMode === 'register');

  useEffect(() => {
    if (isOpen) {
      setIsRegister(initialMode === 'register');
      setOtpStep('email');
      setOtpCode('');
      setOtpInfoMsg('');
      setResendCooldown(0);
      setErrorMsg('');
      setShowOfficialGoogleBtn(false);
    }
  }, [isOpen, initialMode]);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState('email'); // 'email' | 'verify'
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpInfoMsg, setOtpInfoMsg] = useState('');
  const [agreed, setAgreed] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [showOfficialGoogleBtn, setShowOfficialGoogleBtn] = useState(false);
  const googleBtnContainerRef = useRef(null);
  const tokenClientRef = useRef(null);
  const googleAuthHandlerRef = useRef(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4500);
  };

  const handleGoogleAuthResponse = async (payload) => {
    if (!agreed) {
      setErrorMsg('Harap setujui Perjanjian Layanan dan Kebijakan Privasi terlebih dahulu.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch('http://localhost:8000/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Gagal masuk dengan akun Google.');
      }

      onAuthSuccess(data.user, data.token);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  googleAuthHandlerRef.current = handleGoogleAuthResponse;

  const renderOfficialGoogleButton = () => {
    if (!window.google?.accounts?.id || !googleBtnContainerRef.current) return;
    try {
      googleBtnContainerRef.current.innerHTML = '';
      const parentW = googleBtnContainerRef.current?.parentElement?.clientWidth || window.innerWidth - 80;
      const btnWidth = Math.min(360, Math.max(240, Math.floor(parentW)));
      window.google.accounts.id.renderButton(googleBtnContainerRef.current, {
        theme: 'outline',
        size: 'large',
        width: btnWidth,
        text: 'continue_with',
        shape: 'pill',
        locale: 'id'
      });
    } catch (e) {
      console.warn('Google renderButton error:', e);
    }
  };

  const triggerGoogleOneTapFallback = (blockedPopup = false) => {
    setShowOfficialGoogleBtn(true);
    setTimeout(renderOfficialGoogleButton, 0);

    if (window.google?.accounts?.id) {
      try {
        window.google.accounts.id.prompt((notification) => {
          if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
            const inIframe = typeof window !== 'undefined' && window.self !== window.top;
            if (blockedPopup || inIframe) {
              setErrorMsg(
                'Pop-up Google diblokir browser. Tekan tombol Google di bawah atau buka di tab browser langsung.'
              );
            } else {
              setErrorMsg(
                'Pilih akun Google melalui tombol di bawah atau masuk dengan email/kata sandi.'
              );
            }
          }
        });
      } catch (e) {
        console.warn('Google One Tap fallback notice:', e);
      }
    }
  };

  const createTokenClient = () => {
    if (!window.google?.accounts?.oauth2) return null;
    return window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: 'email profile openid',
      callback: (tokenResponse) => {
        if (tokenResponse?.error) {
          setLoading(false);
          setErrorMsg(`Login Google dibatalkan atau gagal: ${tokenResponse.error}`);
          return;
        }
        if (tokenResponse?.access_token) {
          googleAuthHandlerRef.current?.({ access_token: tokenResponse.access_token });
        }
      },
      error_callback: (err) => {
        setLoading(false);
        if (err?.type === 'popup_closed') {
          return;
        }
        triggerGoogleOneTapFallback(true);
      }
    });
  };

  const handleGoogleLogin = () => {
    if (!agreed) {
      setErrorMsg('Harap setujui Perjanjian Layanan dan Kebijakan Privasi terlebih dahulu.');
      return;
    }
    setErrorMsg('');

    // Gunakan OAuth2 Token Client (membuka popup Google resmi)
    if (window.google?.accounts?.oauth2) {
      try {
        if (!tokenClientRef.current) {
          tokenClientRef.current = createTokenClient();
        }
        if (tokenClientRef.current) {
          tokenClientRef.current.requestAccessToken({ prompt: 'select_account' });
          return;
        }
      } catch (err) {
        console.error('OAuth2 token client error:', err);
        triggerGoogleOneTapFallback(true);
        return;
      }
    }

    if (window.google?.accounts?.id) {
      triggerGoogleOneTapFallback(false);
    } else {
      setErrorMsg('Layanan Google Sign-In sedang dimuat. Pastikan koneksi internet aktif dan coba sesaat lagi.');
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const initGoogleGsi = () => {
      if (window.google?.accounts?.id) {
        try {
          window.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: (res) => {
              if (res?.credential) {
                googleAuthHandlerRef.current?.({ credential: res.credential });
              }
            },
            auto_select: false,
            cancel_on_tap_outside: true,
            ux_mode: 'popup'
          });
        } catch (e) {
          console.warn('Google GSI init notice:', e);
        }
      }

      if (window.google?.accounts?.oauth2 && !tokenClientRef.current) {
        try {
          tokenClientRef.current = createTokenClient();
        } catch (e) {
          console.warn('Google OAuth2 pre-init notice:', e);
        }
      }
    };

    if (window.google?.accounts?.id || window.google?.accounts?.oauth2) {
      initGoogleGsi();
    } else {
      const checkInterval = setInterval(() => {
        if (window.google?.accounts?.id || window.google?.accounts?.oauth2) {
          clearInterval(checkInterval);
          initGoogleGsi();
        }
      }, 300);
      return () => clearInterval(checkInterval);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && showOfficialGoogleBtn) {
      renderOfficialGoogleButton();
    }
  }, [isOpen, showOfficialGoogleBtn]);

  const isValidEmail = (val) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((val || '').trim());

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    if (!agreed) {
      setErrorMsg('Harap setujui Perjanjian Layanan dan Kebijakan Privasi terlebih dahulu.');
      return;
    }
    const cleanEmail = email.trim();
    if (!isValidEmail(cleanEmail)) {
      setErrorMsg('Masukkan alamat Email / Gmail yang valid.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch('http://localhost:8000/api/auth/email/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          mode: isRegister ? 'register' : 'login'
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Gagal mengirim kode OTP ke email.');
      }

      setOtpStep('verify');
      setOtpCode('');
      setResendCooldown(data.cooldown_seconds || 30);
      setOtpInfoMsg(
        data.message || `Kode OTP 6 digit telah dikirim ke ${cleanEmail}.`
      );
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    if (!agreed) {
      setErrorMsg('Harap setujui Perjanjian Layanan dan Kebijakan Privasi terlebih dahulu.');
      return;
    }
    if (otpCode.trim().length !== 6) {
      setErrorMsg('Masukkan 6 digit kode OTP dari email Anda.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const res = await fetch('http://localhost:8000/api/auth/email/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          otp: otpCode.trim(),
          mode: isRegister ? 'register' : 'login',
          full_name: isRegister ? fullName.trim() : undefined
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Verifikasi kode OTP gagal.');
      }

      onAuthSuccess(data.user, data.token);
      onClose();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="auth-kimi-backdrop animate-fade-in" onClick={onClose}>
      <div 
        className="auth-kimi-split-card animate-scale-up" 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Tombol Tutup X di Kanan Atas */}
        <button className="auth-kimi-close-btn" onClick={onClose} title="Tutup">
          <X size={18} />
        </button>

        {/* ================= PANEL KIRI: ILUSTRASI PENARI ZAPIN RIAU ================= */}
        <div className="auth-kimi-art-panel">
          <div className="auth-dancer-wrapper">
            <img
              src={zapinDancerArt}
              alt="Ilustrasi Sepasang Penari Tari Zapin Melayu Riau"
              className="auth-dancer-img"
            />
            <div className="auth-dancer-caption">
              <span>Seni Budaya Tari Zapin Riau</span>
            </div>
          </div>
        </div>

        {/* ================= PANEL KANAN: FORM LOGIN KIMI ================= */}
        <div className="auth-kimi-form-panel">
          {/* Header Judul ZAPIN */}
          <div className="auth-kimi-brand-header" style={{ marginBottom: '6px' }}>
            <img
              src="/Logo%20Z%20Penari%20dan%20Robot%20Chatbot.png"
              alt="Logo ZAPIN"
              className="auth-brand-logo-img"
            />
            <h1 className="auth-kimi-title">ZAPIN</h1>
          </div>
          <p className="auth-kimi-subtitle">
            {isRegister ? 'Daftar dengan Email OTP atau Google' : 'Masuk dengan Email OTP atau Google'}
          </p>

          {/* Alert Error / Toast Pesan */}
          {errorMsg && (
            <div className="auth-kimi-alert animate-shake">
              <span>{errorMsg}</span>
            </div>
          )}

          {toastMsg && (
            <div className="auth-kimi-toast animate-fade-in">
              <span>{toastMsg}</span>
            </div>
          )}

          <form
            onSubmit={otpStep === 'verify' ? handleVerifyOtp : handleSendOtp}
            className="auth-kimi-form"
          >
            {otpStep === 'email' ? (
              <>
                {/* Input Email / Gmail */}
                <div className="auth-kimi-input-box">
                  <Mail size={16} className="auth-input-icon" />
                  <input
                    type="email"
                    className="auth-kimi-input-field"
                    placeholder="Masukkan alamat Email / Gmail"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setErrorMsg('');
                    }}
                    autoComplete="email"
                    autoFocus={typeof window !== 'undefined' && window.innerWidth > 768}
                  />
                </div>

                {/* Input Nama Lengkap saat Daftar */}
                {isRegister && (
                  <div className="auth-kimi-input-box">
                    <User size={16} className="auth-input-icon" />
                    <input
                      type="text"
                      className="auth-kimi-input-field"
                      placeholder="Nama Lengkap Anda (opsional)"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className={`auth-kimi-submit-btn ${isValidEmail(email) ? 'active' : ''}`}
                  disabled={loading}
                >
                  {loading ? (
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                      <Sparkles size={16} className="animate-spin-slow" />
                      Mengirim OTP...
                    </span>
                  ) : (
                    'Kirim Kode OTP'
                  )}
                </button>
              </>
            ) : (
              <>
                <div className="auth-otp-info-banner">
                  <div className="auth-otp-info-text">
                    {otpInfoMsg || `Kode OTP dikirim ke ${email.trim()}`}
                  </div>
                  <button
                    type="button"
                    className="auth-otp-change-btn"
                    onClick={() => {
                      setOtpStep('email');
                      setOtpCode('');
                      setErrorMsg('');
                    }}
                  >
                    Ubah email
                  </button>
                </div>

                <div className="auth-kimi-input-box">
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    className="auth-kimi-input-field auth-otp-input"
                    placeholder="000000"
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                      setErrorMsg('');
                    }}
                    autoFocus={typeof window !== 'undefined' && window.innerWidth > 768}
                  />
                </div>

                <button
                  type="submit"
                  className={`auth-kimi-submit-btn ${otpCode.length === 6 ? 'active' : ''}`}
                  disabled={loading}
                >
                  {loading ? (
                    <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                      <Sparkles size={16} className="animate-spin-slow" />
                      Memverifikasi...
                    </span>
                  ) : isRegister ? (
                    'Verifikasi & Daftar'
                  ) : (
                    'Verifikasi & Masuk'
                  )}
                </button>

                <div className="auth-otp-resend-row">
                  {resendCooldown > 0 ? (
                    <span className="auth-otp-countdown">
                      Kirim ulang kode dalam {resendCooldown} dtk
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="auth-kimi-text-link"
                      onClick={() => handleSendOtp()}
                      disabled={loading}
                    >
                      Kirim ulang kode OTP
                    </button>
                  )}
                </div>
              </>
            )}

            {/* Pemisah OR */}
            <div className="auth-kimi-or-line">
              <div className="or-line" />
              <span className="or-text">OR</span>
              <div className="or-line" />
            </div>

            {/* Tombol Lanjutkan dengan Google */}
            {showOfficialGoogleBtn ? (
              <div ref={googleBtnContainerRef} className="auth-google-official-wrap" />
            ) : (
              <button
                type="button"
                className="auth-kimi-google-btn"
                onClick={handleGoogleLogin}
                disabled={loading}
                title="Masuk menggunakan akun Google Anda"
              >
                <GoogleIcon />
                <span>{loading ? 'Menghubungkan ke Google...' : 'Lanjutkan dengan Google'}</span>
              </button>
            )}

            {/* Link Toggle Mode */}
            <div className="auth-kimi-extra-links">
              <button
                type="button"
                className="auth-kimi-text-link"
                onClick={() => {
                  setIsRegister(!isRegister);
                  setOtpStep('email');
                  setOtpCode('');
                  setOtpInfoMsg('');
                  setErrorMsg('');
                }}
              >
                {isRegister ? 'Sudah memiliki akun? Masuk di sini' : 'Belum punya akun? Daftar gratis'}
              </button>
            </div>

            {/* Checkbox Persetujuan Perjanjian Layanan */}
            <div className="auth-kimi-terms-wrap">
              <label className="auth-kimi-checkbox-label">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="auth-kimi-checkbox"
                />
                <span className="auth-kimi-terms-text">
                  Saya telah membaca dan menyetujui{' '}
                  <span className="auth-link-bold">Perjanjian Layanan Model</span> dan{' '}
                  <span className="auth-link-bold">Kebijakan Privasi</span>
                </span>
              </label>

              <div className="auth-kimi-footer-info">
                <span>Butuh bantuan?</span>
                <span className="auth-feedback-link" onClick={() => showToast('Kirimkan pertanyaan atau saran Anda ke pengembang.')}>
                  Beri umpan balik
                </span>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
