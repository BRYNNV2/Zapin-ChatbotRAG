import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.request
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Header, Request, status
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from app.core.config import settings
from app.db.session import get_db
from app.db.models import User, Conversation, ChatMessage
from app.core.security import (
    hash_password,
    verify_password,
    needs_password_rehash,
    validate_password_strength,
    generate_session_token,
    hash_session_token,
    DUMMY_PASSWORD_HASH,
)
from app.core.rate_limiter import (
    get_client_ip,
    check_rate_limit,
    check_login_lockout,
    record_login_failure,
    reset_login_failures,
    reset_login_failures_for_identifier,
)
from app.services.email_service import email_service
from app.services.vector_store import vector_store

def _format_wait_duration(seconds: int) -> str:
    mins, secs = divmod(max(1, int(seconds)), 60)
    if mins > 0 and secs > 0:
        return f"{mins} menit {secs} detik"
    if mins > 0:
        return f"{mins} menit"
    return f"{secs} detik"

router = APIRouter(prefix="/auth", tags=["Authentication"])

# Schemas
class RegisterRequest(BaseModel):
    username: str
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    password: str
    full_name: Optional[str] = None
    role: Optional[str] = "Peneliti / Mahasiswa Budaya"

class LoginRequest(BaseModel):
    identifier: str  # username, email, or phone number
    password: str

class SendEmailOtpRequest(BaseModel):
    email: EmailStr
    mode: Optional[str] = "login"  # "login", "register", atau "reset"

class CheckEmailOtpRequest(BaseModel):
    email: EmailStr
    otp: str

class VerifyEmailOtpRequest(BaseModel):
    email: EmailStr
    otp: Optional[str] = ""
    mode: Optional[str] = "login"
    full_name: Optional[str] = None
    password: Optional[str] = None
    reset_token: Optional[str] = None

class GoogleAuthRequest(BaseModel):
    credential: Optional[str] = None
    access_token: Optional[str] = None

class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = None
    username: Optional[str] = None
    email: Optional[EmailStr] = None
    role: Optional[str] = None
    avatar_url: Optional[str] = None

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

class AuthResponse(BaseModel):
    status: str
    message: str
    token: str
    user: dict

_TOKEN_CACHE_TTL_SECONDS = 120.0
_TOKEN_USER_ID_CACHE: dict[str, tuple[str, float]] = {}

def _cache_token_user_id(token: Optional[str], user_id: Optional[str]):
    if token and user_id:
        _TOKEN_USER_ID_CACHE[token] = (user_id, time.monotonic() + _TOKEN_CACHE_TTL_SECONDS)

def invalidate_token_cache(token: Optional[str] = None, user_id: Optional[str] = None):
    if token:
        _TOKEN_USER_ID_CACHE.pop(token, None)
    if user_id:
        stale_tokens = [k for k, (uid, _) in _TOKEN_USER_ID_CACHE.items() if uid == user_id]
        for k in stale_tokens:
            _TOKEN_USER_ID_CACHE.pop(k, None)

def get_current_user_id_optional(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> Optional[str]:
    """Mengambil user_id dari Bearer token dengan cache memori TTL & pencocokan token ter-hash."""
    if not authorization or not db:
        return None
    try:
        parts = authorization.split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            token = parts[1]
            token_hash = hash_session_token(token)
            cached = _TOKEN_USER_ID_CACHE.get(token_hash)
            now = time.monotonic()
            if cached:
                uid, expires_at = cached
                if now < expires_at:
                    return uid
                _TOKEN_USER_ID_CACHE.pop(token_hash, None)

            row = db.query(User.id).filter(User.session_token.in_([token_hash, token])).first()
            if row and row[0]:
                _cache_token_user_id(token_hash, row[0])
                return row[0]
    except Exception:
        pass
    return None

def get_current_user_optional(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> Optional[User]:
    """Mengambil user berdasarkan header Bearer token (mendukung token ter-hash dan transisi token lama)."""
    if not authorization or not db:
        return None
    try:
        parts = authorization.split()
        if len(parts) == 2 and parts[0].lower() == "bearer":
            token = parts[1]
            token_hash = hash_session_token(token)
            user = db.query(User).filter(User.session_token.in_([token_hash, token])).first()
            return user
    except Exception:
        pass
    return None

def get_current_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> User:
    """Mengambil user aktif dan melempar error 401 jika tidak terautentikasi."""
    user = get_current_user_optional(authorization, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autentikasi diperlukan. Silakan masuk terlebih dahulu."
        )
    return user

@router.post("/register", response_model=AuthResponse)
def register(req: RegisterRequest, db: Session = Depends(get_db), request: Request = None):
    """Mendaftar akun baru dan langsung menghasilkan token sesi."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("register_ip", client_ip, max_requests=10, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan pendaftaran. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )

    clean_username = req.username.strip().lower()
    clean_email = req.email.strip().lower() if req.email else f"{clean_username}@zapin.ai"
    clean_phone = req.phone.strip() if req.phone else None

    if len(clean_username) < 3:
        raise HTTPException(status_code=400, detail="Username minimal 3 karakter.")
    pwd_error = validate_password_strength(req.password)
    if pwd_error:
        raise HTTPException(status_code=400, detail=pwd_error)

    # Cek duplikasi
    existing_user = db.query(User).filter(
        (User.username == clean_username) | 
        (User.email == clean_email)
    ).first()
    if existing_user:
        if existing_user.username == clean_username:
            raise HTTPException(status_code=400, detail="Username sudah digunakan.")
        else:
            raise HTTPException(status_code=400, detail="Email sudah terdaftar.")

    if clean_phone:
        existing_phone = db.query(User).filter(User.phone == clean_phone).first()
        if existing_phone:
            raise HTTPException(status_code=400, detail="Nomor telepon sudah terdaftar.")

    # Buat user baru (simpan token sesi dalam bentuk SHA-256 hash)
    token = generate_session_token()
    token_hash = hash_session_token(token)
    new_user = User(
        username=clean_username,
        email=clean_email,
        phone=clean_phone,
        full_name=req.full_name.strip() if req.full_name else clean_username,
        password_hash=hash_password(req.password),
        role=req.role or "Peneliti / Mahasiswa Budaya",
        session_token=token_hash
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    _cache_token_user_id(token_hash, new_user.id)

    return AuthResponse(
        status="success",
        message="Pendaftaran akun berhasil.",
        token=token,
        user=new_user.to_dict()
    )

@router.post("/login", response_model=AuthResponse)
def login(req: LoginRequest, db: Session = Depends(get_db), request: Request = None):
    """Masuk menggunakan email atau username dengan proteksi brute-force & auto-rehash kata sandi."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    clean_id = req.identifier.strip()
    clean_lower = clean_id.lower()
    client_ip = get_client_ip(request)

    allowed, retry_after = check_rate_limit("login_ip", client_ip, max_requests=30, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak permintaan login dari jaringan ini. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )

    lock_key = f"{client_ip}:{clean_lower}"
    lock_remaining = check_login_lockout(lock_key)
    if lock_remaining > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan login gagal. Coba lagi dalam {_format_wait_duration(lock_remaining)}."
        )

    digits_id = "".join(filter(str.isdigit, clean_id))

    # Cari user berdasarkan username, email, atau nohp
    user = db.query(User).filter(
        (User.username == clean_lower) | 
        (User.email == clean_lower) |
        (User.phone == clean_id)
    ).first()

    # Jika belum ketemu dan ada digit nomor telepon
    if not user and digits_id and len(digits_id) >= 8:
        tail = digits_id[-8:]
        user = db.query(User).filter(User.phone.like(f"%{tail}")).first()

    if not user:
        # Pertahankan waktu verifikasi konstan untuk mencegah account enumeration lewat timing
        verify_password(req.password, DUMMY_PASSWORD_HASH)
        locked, lock_secs = record_login_failure(lock_key)
        if locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Terlalu banyak percobaan login gagal. Coba lagi dalam {_format_wait_duration(lock_secs)}."
            )
        raise HTTPException(status_code=401, detail="Email/username atau kata sandi tidak sesuai.")

    if not verify_password(req.password, user.password_hash):
        locked, lock_secs = record_login_failure(lock_key)
        if locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Terlalu banyak percobaan login gagal. Coba lagi dalam {_format_wait_duration(lock_secs)}."
            )
        raise HTTPException(status_code=401, detail="Email/username atau kata sandi tidak sesuai.")

    reset_login_failures(lock_key)

    # Upgrade hash lama (100k) ke PBKDF2 600k iterasi secara transparan saat berhasil login
    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(req.password)

    # Perbarui session token (simpan SHA-256 hash di DB)
    token = generate_session_token()
    token_hash = hash_session_token(token)
    invalidate_token_cache(user_id=user.id)
    user.session_token = token_hash
    db.commit()
    _cache_token_user_id(token_hash, user.id)

    return AuthResponse(
        status="success",
        message="Berhasil masuk.",
        token=token,
        user=user.to_dict()
    )

_EMAIL_OTP_STORE: dict[str, dict] = {}
_OTP_RESEND_COOLDOWN_SECONDS = 30
_OTP_MAX_ATTEMPTS = 5

def _hash_otp(email: str, otp: str, salt: str) -> str:
    payload = f"{email}:{otp}:{salt}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()

@router.post("/email/send-otp")
def send_email_otp(req: SendEmailOtpRequest, db: Session = Depends(get_db), request: Request = None):
    """Mengirim kode OTP 6 digit ke email pengguna untuk daftar atau atur ulang sandi."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("email_send_otp", client_ip, max_requests=10, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak permintaan kode OTP. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )

    clean_email = req.email.strip().lower()
    raw_mode = (req.mode or "login").strip().lower()
    clean_mode = raw_mode if raw_mode in ("register", "reset", "login") else "login"

    existing_user = db.query(User).filter(User.email == clean_email).first()
    if clean_mode == "register" and existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email ini sudah terdaftar. Silakan masuk menggunakan email dan kata sandi Anda."
        )
    if clean_mode in ("login", "reset") and not existing_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Email belum terdaftar. Silakan pilih Daftar gratis terlebih dahulu."
        )

    now = time.monotonic()
    prev_record = _EMAIL_OTP_STORE.get(clean_email)
    if prev_record:
        elapsed = now - prev_record["last_sent_at"]
        if elapsed < _OTP_RESEND_COOLDOWN_SECONDS:
            remaining = max(1, int(_OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Tunggu {remaining} detik sebelum meminta kode OTP baru."
            )

    otp_code = f"{secrets.randbelow(1_000_000):06d}"
    salt = secrets.token_hex(8)
    expire_minutes = max(1, int(settings.OTP_EXPIRE_MINUTES or 5))

    _EMAIL_OTP_STORE[clean_email] = {
        "otp_hash": _hash_otp(clean_email, otp_code, salt),
        "salt": salt,
        "expires_at": now + (expire_minutes * 60),
        "last_sent_at": now,
        "attempts": 0,
        "mode": clean_mode
    }

    try:
        _, delivery_mode = email_service.send_otp_email(
            clean_email,
            otp_code,
            mode=clean_mode,
            expire_minutes=expire_minutes
        )
    except Exception:
        _EMAIL_OTP_STORE.pop(clean_email, None)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Gagal mengirim email OTP. Periksa konfigurasi SMTP Gmail di backend/.env."
        )

    msg = (
        f"Kode OTP 6 digit telah dikirim ke {clean_email}. Periksa kotak masuk atau folder spam."
        if delivery_mode == "email"
        else "Mode pengembangan: SMTP Gmail belum diatur di backend/.env. Lihat kode OTP di terminal backend."
    )

    return {
        "status": "success",
        "delivery": delivery_mode,
        "email": clean_email,
        "expires_in": expire_minutes * 60,
        "cooldown_seconds": _OTP_RESEND_COOLDOWN_SECONDS,
        "message": msg
    }

@router.post("/email/check-otp")
def check_email_otp(req: CheckEmailOtpRequest, request: Request = None):
    """Memverifikasi kode OTP 6 digit terlebih dahulu sebelum menampilkan form sandi baru."""
    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("email_check_otp", client_ip, max_requests=25, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan verifikasi OTP. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )
    clean_email = req.email.strip().lower()
    clean_otp = re.sub(r"\D", "", req.otp or "")
    if len(clean_otp) != 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP harus terdiri dari 6 digit angka."
        )

    record = _EMAIL_OTP_STORE.get(clean_email)
    now = time.monotonic()
    if not record or now > record["expires_at"]:
        _EMAIL_OTP_STORE.pop(clean_email, None)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP tidak ditemukan atau sudah kedaluwarsa. Silakan kirim ulang kode."
        )

    if record["attempts"] >= _OTP_MAX_ATTEMPTS:
        _EMAIL_OTP_STORE.pop(clean_email, None)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Terlalu banyak percobaan salah. Silakan kirim ulang kode OTP baru."
        )

    expected_hash = record["otp_hash"]
    actual_hash = _hash_otp(clean_email, clean_otp, record["salt"])
    if not hmac.compare_digest(expected_hash, actual_hash):
        record["attempts"] += 1
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP tidak sesuai. Periksa kembali kode 6 digit Anda."
        )

    reset_token = secrets.token_hex(24)
    record["verified"] = True
    record["reset_token"] = reset_token
    record["expires_at"] = max(record["expires_at"], now + 300)

    return {
        "status": "success",
        "message": "Kode OTP terverifikasi. Silakan buat kata sandi baru.",
        "reset_token": reset_token
    }

@router.post("/email/verify-otp", response_model=AuthResponse)
def verify_email_otp(req: VerifyEmailOtpRequest, db: Session = Depends(get_db), request: Request = None):
    """Memverifikasi kode OTP 6 digit dari email lalu masuk atau mendaftarkan akun baru."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("email_verify_otp", client_ip, max_requests=25, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan verifikasi OTP. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )

    clean_email = req.email.strip().lower()
    record = _EMAIL_OTP_STORE.get(clean_email)
    now = time.monotonic()
    if not record or now > record["expires_at"]:
        _EMAIL_OTP_STORE.pop(clean_email, None)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kode OTP tidak ditemukan atau sudah kedaluwarsa. Silakan kirim ulang kode."
        )

    using_reset_token = bool(
        req.reset_token
        and record.get("verified")
        and record.get("reset_token")
        and hmac.compare_digest(record.get("reset_token", ""), req.reset_token)
    )

    if not using_reset_token:
        clean_otp = re.sub(r"\D", "", req.otp or "")
        if len(clean_otp) != 6:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kode OTP harus terdiri dari 6 digit angka."
            )

        if record["attempts"] >= _OTP_MAX_ATTEMPTS:
            _EMAIL_OTP_STORE.pop(clean_email, None)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Terlalu banyak percobaan salah. Silakan kirim ulang kode OTP baru."
            )

        expected_hash = record["otp_hash"]
        actual_hash = _hash_otp(clean_email, clean_otp, record["salt"])
        if not hmac.compare_digest(expected_hash, actual_hash):
            record["attempts"] += 1
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Kode OTP tidak sesuai. Periksa kembali kode 6 digit Anda."
            )

    clean_mode = (req.mode or record.get("mode") or "login").strip().lower()
    if clean_mode not in ("register", "reset", "login"):
        clean_mode = "login"

    if clean_mode in ("register", "reset") or (req.password is not None and req.password != ""):
        pwd_error = validate_password_strength(req.password or "")
        if pwd_error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=pwd_error
            )

    _EMAIL_OTP_STORE.pop(clean_email, None)

    user = db.query(User).filter(User.email == clean_email).first()
    token = generate_session_token()
    token_hash = hash_session_token(token)

    if user:
        invalidate_token_cache(user_id=user.id)
        if clean_mode == "reset" and req.password:
            user.password_hash = hash_password(req.password)
            reset_login_failures_for_identifier(clean_email)
            reset_login_failures_for_identifier(user.username)
            success_msg = "Kata sandi berhasil diperbarui. Anda sudah masuk."
        else:
            success_msg = "Berhasil masuk dengan OTP email."
        user.session_token = token_hash
        db.commit()
        db.refresh(user)
        _cache_token_user_id(token_hash, user.id)
        return AuthResponse(
            status="success",
            message=success_msg,
            token=token,
            user=user.to_dict()
        )

    base_uname = re.sub(r"[^a-z0-9_]", "", clean_email.split("@")[0]) or "user"
    if len(base_uname) < 3:
        base_uname = f"{base_uname}user"
    base_uname = base_uname[:36]
    candidate_uname = base_uname
    while db.query(User.id).filter(User.username == candidate_uname).first():
        candidate_uname = f"{base_uname[:30]}_{secrets.randbelow(9000) + 1000}"

    resolved_name = (req.full_name or "").strip() or clean_email.split("@")[0]
    raw_pwd = req.password if (req.password and len(req.password) >= 8) else secrets.token_urlsafe(24)
    new_user = User(
        username=candidate_uname,
        email=clean_email,
        full_name=resolved_name,
        password_hash=hash_password(raw_pwd),
        role="Peneliti / Mahasiswa Budaya",
        session_token=token_hash
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    _cache_token_user_id(token_hash, new_user.id)

    return AuthResponse(
        status="success",
        message="Pendaftaran berhasil! Selamat datang di ZapinAI.",
        token=token,
        user=new_user.to_dict()
    )

@router.post("/google", response_model=AuthResponse)
def google_auth(req: GoogleAuthRequest, db: Session = Depends(get_db), request: Request = None):
    """Autentikasi menggunakan akun Google (verifikasi audience, email_verified, dan rate limit)."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    client_ip = get_client_ip(request)
    allowed, retry_after = check_rate_limit("google_auth_ip", client_ip, max_requests=20, window_seconds=900)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan login Google. Coba lagi dalam {_format_wait_duration(retry_after)}."
        )

    user_info = None

    if req.credential:
        try:
            # Verifikasi ID token JWT langsung dengan library resmi Google
            idinfo = id_token.verify_oauth2_token(
                req.credential,
                google_requests.Request(),
                settings.GOOGLE_CLIENT_ID
            )
            if idinfo.get("email_verified") is not True:
                raise ValueError("Email akun Google belum terverifikasi.")
            user_info = {
                "email": idinfo.get("email"),
                "name": idinfo.get("name"),
                "sub": idinfo.get("sub"),
                "picture": idinfo.get("picture"),
            }
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Token Google tidak valid: {str(e)}"
            )
    elif req.access_token:
        # Validasi audience access_token dulu agar token dari aplikasi lain tidak bisa dipakai di sini
        try:
            tokeninfo_req = urllib.request.Request(
                "https://oauth2.googleapis.com/tokeninfo",
                headers={"Authorization": f"Bearer {req.access_token}"}
            )
            with urllib.request.urlopen(tokeninfo_req, timeout=10) as ti_resp:
                if ti_resp.status != 200:
                    raise ValueError("Token Google tidak valid.")
                ti_data = json.loads(ti_resp.read().decode())
                aud_match = (
                    ti_data.get("aud") == settings.GOOGLE_CLIENT_ID
                    or ti_data.get("azp") == settings.GOOGLE_CLIENT_ID
                )
                if not aud_match:
                    raise ValueError("Audience token Google tidak sesuai dengan aplikasi ini.")

            userinfo_req = urllib.request.Request(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {req.access_token}"}
            )
            with urllib.request.urlopen(userinfo_req, timeout=10) as response:
                if response.status == 200:
                    data = json.loads(response.read().decode())
                    if data.get("email_verified") is not True:
                        raise ValueError("Email akun Google belum terverifikasi.")
                    user_info = {
                        "email": data.get("email"),
                        "name": data.get("name"),
                        "sub": data.get("sub"),
                        "picture": data.get("picture"),
                    }
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Access token Google tidak valid: {str(e)}"
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Token Google tidak disertakan."
        )

    if not user_info or not user_info.get("email"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Gagal mendapatkan informasi email dari akun Google."
        )

    clean_email = user_info["email"].strip().lower()
    full_name = user_info.get("name") or clean_email.split("@")[0]

    # Cek apakah user sudah terdaftar di PostgreSQL Neon
    user = db.query(User).filter(User.email == clean_email).first()

    if user:
        # User sudah ada -> login & update session token (simpan SHA-256 hash)
        token = generate_session_token()
        token_hash = hash_session_token(token)
        invalidate_token_cache(user_id=user.id)
        user.session_token = token_hash
        if not user.full_name and full_name:
            user.full_name = full_name
        if not user.avatar_url and user_info.get("picture"):
            user.avatar_url = user_info["picture"]
        db.commit()
        db.refresh(user)
        _cache_token_user_id(token_hash, user.id)
        return AuthResponse(
            status="success",
            message="Berhasil masuk dengan akun Google.",
            token=token,
            user=user.to_dict()
        )
    else:
        # User baru -> auto-register
        base_username = clean_email.split("@")[0]
        clean_username = "".join(c for c in base_username if c.isalnum() or c == "_")[:25]
        if len(clean_username) < 3:
            clean_username = f"user_{secrets.token_hex(3)}"

        # Cek jika username sudah terpakai
        existing_username = db.query(User).filter(User.username == clean_username).first()
        if existing_username:
            clean_username = f"{clean_username[:20]}_{secrets.token_hex(2)}"

        token = generate_session_token()
        token_hash = hash_session_token(token)
        random_pw = secrets.token_urlsafe(32)
        new_user = User(
            username=clean_username,
            email=clean_email,
            full_name=full_name,
            avatar_url=user_info.get("picture"),
            password_hash=hash_password(random_pw),
            role="Peneliti / Mahasiswa Budaya",
            session_token=token_hash
        )
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        _cache_token_user_id(token_hash, new_user.id)

        return AuthResponse(
            status="success",
            message="Pendaftaran dan login dengan Google berhasil.",
            token=token,
            user=new_user.to_dict()
        )

@router.get("/me")
def get_me(current_user: User = Depends(get_current_user)):
    """Mengambil informasi akun pengguna yang sedang aktif."""
    return {
        "status": "success",
        "user": current_user.to_dict()
    }

@router.put("/me")
def update_me(
    req: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Memperbarui detail profil akun pengguna yang sedang aktif."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    if req.full_name is not None:
        clean_name = req.full_name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Nama tidak boleh kosong.")
        if len(clean_name) > 100:
            raise HTTPException(status_code=400, detail="Nama maksimal 100 karakter.")
        current_user.full_name = clean_name

    if req.username is not None:
        clean_username = req.username.strip().lstrip("@").lower()
        if len(clean_username) < 3 or len(clean_username) > 50:
            raise HTTPException(status_code=400, detail="Nama pengguna harus 3–50 karakter.")
        if not re.match(r"^[a-z0-9_.-]+$", clean_username):
            raise HTTPException(
                status_code=400,
                detail="Nama pengguna hanya boleh berisi huruf, angka, titik, strip, atau garis bawah."
            )
        duplicate_username = db.query(User).filter(
            User.username == clean_username,
            User.id != current_user.id
        ).first()
        if duplicate_username:
            raise HTTPException(status_code=400, detail="Nama pengguna sudah digunakan akun lain.")
        current_user.username = clean_username

    if req.email is not None:
        clean_email = req.email.strip().lower()
        duplicate_email = db.query(User).filter(
            User.email == clean_email,
            User.id != current_user.id
        ).first()
        if duplicate_email:
            raise HTTPException(status_code=400, detail="Email sudah digunakan akun lain.")
        current_user.email = clean_email

    if req.role is not None:
        clean_role = req.role.strip()
        if not clean_role:
            raise HTTPException(status_code=400, detail="Peran tidak boleh kosong.")
        if len(clean_role) > 60:
            raise HTTPException(status_code=400, detail="Peran maksimal 60 karakter.")
        current_user.role = clean_role

    if req.avatar_url is not None:
        val = req.avatar_url.strip()
        if val == "":
            current_user.avatar_url = None
        else:
            allowed_prefixes = (
                "data:image/jpeg;base64,",
                "data:image/png;base64,",
                "data:image/webp;base64,",
                "https://"
            )
            if not val.startswith(allowed_prefixes) or len(val) > 350000:
                raise HTTPException(
                    status_code=400,
                    detail="Format atau ukuran foto profil tidak valid (gunakan JPG/PNG/WebP)."
                )
            current_user.avatar_url = val

    db.commit()
    db.refresh(current_user)
    return {
        "status": "success",
        "message": "Detail akun berhasil diperbarui.",
        "user": current_user.to_dict()
    }

@router.delete("/me")
def delete_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Menghapus akun pengguna beserta seluruh riwayat percakapannya secara permanen."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    invalidate_token_cache(user_id=current_user.id)
    db.delete(current_user)
    db.commit()
    return {
        "status": "success",
        "message": "Akun berhasil dihapus secara permanen."
    }

@router.put("/password")
def change_password(
    req: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Memperbarui kata sandi pengguna setelah memverifikasi kata sandi saat ini."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    if not verify_password(req.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Kata sandi saat ini tidak sesuai.")

    pwd_error = validate_password_strength(req.new_password)
    if pwd_error:
        raise HTTPException(status_code=400, detail=pwd_error)

    current_user.password_hash = hash_password(req.new_password)
    db.commit()
    return {
        "status": "success",
        "message": "Kata sandi berhasil diperbarui."
    }

@router.get("/usage")
def get_usage_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Mengambil statistik penggunaan percakapan pengguna dan status korpus RAG."""
    if not db:
        raise HTTPException(status_code=500, detail="Database belum terhubung.")

    total_sessions = db.query(Conversation).filter(
        Conversation.user_id == current_user.id
    ).count()

    user_messages_query = db.query(ChatMessage).join(
        Conversation, ChatMessage.conversation_id == Conversation.id
    ).filter(Conversation.user_id == current_user.id)

    total_messages = user_messages_query.count()
    total_questions = user_messages_query.filter(ChatMessage.sender == "user").count()
    total_answers = user_messages_query.filter(ChatMessage.sender == "assistant").count()

    indexed_files = vector_store.get_indexed_files()
    total_documents = len(indexed_files)
    total_chunks = len(vector_store.documents)

    return {
        "status": "success",
        "usage": {
            "total_sessions": total_sessions,
            "total_messages": total_messages,
            "total_questions": total_questions,
            "total_answers": total_answers,
            "total_documents": total_documents,
            "total_chunks": total_chunks,
            "embedding_model": settings.SBERT_MODEL_NAME,
            "embedding_dimension": settings.EMBEDDING_DIMENSION,
            "llm_model": settings.GEMINI_MODEL,
            "top_k": settings.DEFAULT_TOP_K,
            "threshold": 0.30
        }
    }

@router.post("/logout")
def logout(current_user: Optional[User] = Depends(get_current_user_optional), db: Session = Depends(get_db)):
    """Keluar dan mencabut token sesi."""
    if current_user and db:
        invalidate_token_cache(token=current_user.session_token, user_id=current_user.id)
        current_user.session_token = None
        db.commit()
    return {"status": "success", "message": "Berhasil keluar."}
