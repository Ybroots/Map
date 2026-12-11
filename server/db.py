import json
import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS sites(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, operator TEXT NOT NULL,
  province TEXT DEFAULT '', area TEXT DEFAULT '', lat REAL NOT NULL, lon REAL NOT NULL,
  flags TEXT DEFAULT '', tech_top TEXT DEFAULT '', tech_combo TEXT DEFAULT '',
  height REAL DEFAULT 0, height_group TEXT DEFAULT '', type TEXT DEFAULT '', mount TEXT DEFAULT '',
  note TEXT DEFAULT '', sharing TEXT DEFAULT '', colocated INTEGER DEFAULT 0, fixed INTEGER DEFAULT 0,
  vr360 TEXT DEFAULT '', hidden INTEGER DEFAULT 0, extra TEXT DEFAULT '{}',
  updated_at REAL DEFAULT 0, updated_by TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_sites_op ON sites(operator);
CREATE TABLE IF NOT EXISTS fields(
  key TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'core',
  ftype TEXT NOT NULL DEFAULT 'text', public INTEGER NOT NULL DEFAULT 1,
  editor INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, pw TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor', active INTEGER NOT NULL DEFAULT 1, created_at REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, username TEXT, action TEXT, site_id INTEGER, detail TEXT
);
"""

# key, nhãn, kiểu, công khai, biên tập viên được sửa, khóa (không ẩn/xóa được)
CORE_FIELDS = [
    ("name", "Tên trạm", "text", 1, 0, 1),
    ("operator", "Nhà mạng", "select", 1, 0, 1),
    ("province", "Tỉnh cũ", "select", 1, 0, 0),
    ("area", "Xã, phường", "text", 1, 0, 0),
    ("lat", "Vĩ độ", "number", 1, 0, 1),
    ("lon", "Kinh độ", "number", 1, 0, 1),
    ("flags", "Công nghệ", "tech", 1, 0, 0),
    ("height", "Độ cao cột (m)", "number", 1, 0, 0),
    ("type", "Loại trạm", "select", 1, 0, 0),
    ("mount", "Kiểu lắp đặt", "text", 1, 0, 0),
    ("note", "Ghi chú", "text", 1, 1, 0),
    ("sharing", "Dùng chung (khai báo)", "text", 1, 1, 0),
    ("vr360", "VR 360", "url", 1, 1, 0),
]


def _open(path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(path, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA foreign_keys=ON")
    return con


class ThreadConn:
    """Mỗi luồng xử lý yêu cầu dùng kết nối SQLite riêng (kết nối sqlite3 không an toàn khi dùng chung giữa các luồng)."""

    def __init__(self, path: Path):
        self._path = path
        self._local = threading.local()

    def _con(self) -> sqlite3.Connection:
        c = getattr(self._local, "c", None)
        if c is None:
            c = self._local.c = _open(self._path)
        return c

    def __getattr__(self, name):
        return getattr(self._con(), name)


def connect(path: Path) -> ThreadConn:
    path.parent.mkdir(parents=True, exist_ok=True)
    return ThreadConn(path)


def init(con: sqlite3.Connection) -> None:
    con.executescript(SCHEMA)
    for i, (k, label, ft, pub, ed, lock) in enumerate(CORE_FIELDS):
        con.execute(
            "INSERT OR IGNORE INTO fields(key,label,kind,ftype,public,editor,locked,sort) VALUES(?,?,?,?,?,?,?,?)",
            (k, label, "core", ft, pub, ed, lock, i),
        )
    con.commit()


def log(con, username, action, site_id=None, detail=""):
    con.execute("INSERT INTO audit(ts,username,action,site_id,detail) VALUES(?,?,?,?,?)",
                (time.time(), username, action, site_id, detail if isinstance(detail, str) else json.dumps(detail, ensure_ascii=False)))


def get_setting(con, key, default=""):
    r = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


def set_setting(con, key, value):
    if value in (None, ""):
        con.execute("DELETE FROM settings WHERE key=?", (key,))
    else:
        con.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))
