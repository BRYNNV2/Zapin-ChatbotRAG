import hashlib
import hmac
import os
import re
import secrets
from typing import Optional

PBKDF2_ALGORITHM = "pbkdf2_sha256"
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 100_000

_COMMON_WEAK_PASSWORDS = {
    "12345678",
    "123456789",
    "1234567890",
    "password",
    "password123",
    "qwerty123",
    "admin123",
    "zapin123",
    "abcdefgh",
    "abcd1234",
}


def hash_password(password: str, iterations: int = PBKDF2_ITERATIONS) -> str:
    """Menghasilkan hash aman kata sandi menggunakan PBKDF2-HMAC-SHA256 (600.000 iterasi)."""
    salt = os.urandom(16)
    key = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return f"{PBKDF2_ALGORITHM}${iterations}${salt.hex()}${key.hex()}"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Memverifikasi kecocokan kata sandi (mendukung format baru 4-bagian maupun format lama 2-bagian)."""
    if not plain_password or not hashed_password:
        return False
    try:
        parts = hashed_password.split("$")
        if len(parts) == 4 and parts[0] == PBKDF2_ALGORITHM:
            iterations = int(parts[1])
            salt = bytes.fromhex(parts[2])
            expected_key = bytes.fromhex(parts[3])
        elif len(parts) == 2:
            iterations = LEGACY_PBKDF2_ITERATIONS
            salt = bytes.fromhex(parts[0])
            expected_key = bytes.fromhex(parts[1])
        else:
            return False

        key = hashlib.pbkdf2_hmac(
            "sha256",
            plain_password.encode("utf-8"),
            salt,
            iterations,
        )
        return hmac.compare_digest(key, expected_key)
    except Exception:
        return False


def needs_password_rehash(hashed_password: str) -> bool:
    """Menentukan apakah hash kata sandi lama perlu ditingkatkan ke 600.000 iterasi saat login."""
    if not hashed_password:
        return True
    try:
        parts = hashed_password.split("$")
        if len(parts) == 4 and parts[0] == PBKDF2_ALGORITHM:
            return int(parts[1]) < PBKDF2_ITERATIONS
        return True
    except Exception:
        return True


def validate_password_strength(password: str) -> Optional[str]:
    """Memvalidasi kebijakan kekuatan kata sandi (min 8 karakter, huruf + angka, bukan pola umum)."""
    if not password or len(password) < 8:
        return "Kata sandi minimal 8 karakter."
    if len(password) > 128:
        return "Kata sandi maksimal 128 karakter."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"[0-9]", password):
        return "Kata sandi wajib mengandung kombinasi huruf dan angka."
    if password.strip().lower() in _COMMON_WEAK_PASSWORDS:
        return "Kata sandi terlalu umum. Gunakan kombinasi yang lebih unik."
    return None


def generate_session_token() -> str:
    """Menghasilkan token sesi autentikasi mentah berentropi 256-bit."""
    return secrets.token_hex(32)


def hash_session_token(raw_token: str) -> str:
    """Menghasilkan digest SHA-256 64-hex dari token sesi untuk disimpan aman di database."""
    return hashlib.sha256((raw_token or "").encode("utf-8")).hexdigest()


DUMMY_PASSWORD_HASH = hash_password("zapin-timing-defense-dummy-2026")
