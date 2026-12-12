import threading
import time
from typing import Dict, List, Optional, Tuple
from fastapi import Request

_LOCK = threading.Lock()
_RATE_BUCKETS: Dict[str, List[float]] = {}
_LOGIN_FAILURES: Dict[str, dict] = {}


def get_client_ip(request: Optional[Request]) -> str:
    """Mengambil IP klien secara aman dengan dukungan X-Forwarded-For."""
    if request is None:
        return "unknown"
    try:
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            first_ip = forwarded.split(",")[0].strip()
            if first_ip:
                return first_ip
        if request.client and request.client.host:
            return request.client.host
    except Exception:
        pass
    return "unknown"


def check_rate_limit(
    bucket: str,
    key: str,
    max_requests: int,
    window_seconds: int
) -> Tuple[bool, int]:
    """Sliding-window rate limiter per bucket+key. Mengembalikan (allowed, retry_after_seconds)."""
    full_key = f"{bucket}:{key}"
    now = time.monotonic()
    cutoff = now - window_seconds

    with _LOCK:
        timestamps = [ts for ts in _RATE_BUCKETS.get(full_key, []) if ts > cutoff]
        if len(timestamps) >= max_requests:
            oldest = timestamps[0]
            retry_after = max(1, int((oldest + window_seconds) - now))
            _RATE_BUCKETS[full_key] = timestamps
            return False, retry_after

        timestamps.append(now)
        _RATE_BUCKETS[full_key] = timestamps
        return True, 0


def check_login_lockout(key: str) -> int:
    """Mengembalikan sisa detik penguncian akun/IP jika terkunci brute-force (0 jika aman)."""
    now = time.monotonic()
    with _LOCK:
        rec = _LOGIN_FAILURES.get(key)
        if not rec:
            return 0
        locked_until = rec.get("locked_until", 0.0)
        if locked_until > now:
            return max(1, int(locked_until - now))
        if locked_until and locked_until <= now:
            _LOGIN_FAILURES.pop(key, None)
        return 0


def record_login_failure(
    key: str,
    max_attempts: int = 5,
    window_seconds: int = 900,
    lock_seconds: int = 300
) -> Tuple[bool, int]:
    """Mencatat kegagalan login; mengunci setelah 5 kali salah dalam 15 menit."""
    now = time.monotonic()
    cutoff = now - window_seconds

    with _LOCK:
        rec = _LOGIN_FAILURES.get(key, {"timestamps": [], "locked_until": 0.0})
        timestamps = [ts for ts in rec.get("timestamps", []) if ts > cutoff]
        timestamps.append(now)

        if len(timestamps) >= max_attempts:
            locked_until = now + lock_seconds
            _LOGIN_FAILURES[key] = {"timestamps": [], "locked_until": locked_until}
            return True, lock_seconds

        _LOGIN_FAILURES[key] = {"timestamps": timestamps, "locked_until": 0.0}
        return False, 0


def reset_login_failures(key: str):
    """Menghapus catatan kegagalan login untuk key tertentu."""
    with _LOCK:
        _LOGIN_FAILURES.pop(key, None)


def reset_login_failures_for_identifier(identifier: str):
    """Menghapus catatan lockout untuk semua IP yang terkait dengan email/identifier tertentu."""
    clean = (identifier or "").strip().lower()
    if not clean:
        return
    suffix = f":{clean}"
    with _LOCK:
        stale = [k for k in _LOGIN_FAILURES if k.endswith(suffix) or k == clean]
        for k in stale:
            _LOGIN_FAILURES.pop(k, None)


def clear_all_rate_limits():
    """Membersihkan seluruh state rate limit dan lockout (untuk unit test)."""
    with _LOCK:
        _RATE_BUCKETS.clear()
        _LOGIN_FAILURES.clear()
