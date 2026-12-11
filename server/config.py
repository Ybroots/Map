import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env(path: Path) -> None:
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


@dataclass
class Settings:
    db_path: Path
    web_dir: Path
    seed_json: Path
    admin_user: str = "admin"
    admin_password: str = ""
    gemini_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    gemini_base: str = "https://generativelanguage.googleapis.com/v1beta"
    cookie_secure: bool = False
    session_hours: int = 12

    @classmethod
    def from_env(cls) -> "Settings":
        load_env(ROOT / ".env")
        g = os.environ.get
        return cls(
            db_path=Path(g("DB_PATH", ROOT / "data" / "app.db")),
            web_dir=Path(g("WEB_DIR", ROOT / "web")),
            seed_json=Path(g("SEED_JSON", ROOT / "web" / "data" / "sites.json")),
            admin_user=g("ADMIN_USER", "admin"),
            admin_password=g("ADMIN_PASSWORD", ""),
            gemini_key=g("GEMINI_API_KEY", ""),
            gemini_model=g("GEMINI_MODEL", "gemini-3.5-flash"),
            gemini_base=g("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta").rstrip("/"),
            cookie_secure=g("COOKIE_SECURE", "") == "1",
            session_hours=int(g("SESSION_HOURS", "12")),
        )
