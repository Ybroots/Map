import hashlib
import hmac
import os
import secrets
import time
from collections import defaultdict

N, R, P = 2 ** 14, 8, 1


def hash_pw(pw: str) -> str:
    salt = os.urandom(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=N, r=R, p=P, dklen=32)
    return f"scrypt${salt.hex()}${h.hex()}"


def check_pw(pw: str, stored: str) -> bool:
    try:
        _, salt, h = stored.split("$")
        calc = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=N, r=R, p=P, dklen=32)
        return hmac.compare_digest(calc.hex(), h)
    except Exception:
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


class Throttle:
    """Giới hạn số lần thử trong một cửa sổ thời gian (theo khóa, ví dụ IP + tên đăng nhập)."""

    def __init__(self, limit: int, window: float):
        self.limit, self.window = limit, window
        self.hits: dict[str, list[float]] = defaultdict(list)

    def _clean(self, key):
        now = time.time()
        self.hits[key] = [t for t in self.hits[key] if now - t < self.window]
        return self.hits[key]

    def blocked(self, key) -> bool:
        return len(self._clean(key)) >= self.limit

    def add(self, key) -> None:
        self._clean(key).append(time.time())

    def reset(self, key) -> None:
        self.hits.pop(key, None)
