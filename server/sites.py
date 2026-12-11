import json
import math
import re
import time

TECHS = ("2G", "3G", "4G", "5G")
HEIGHT_GROUPS = ["Không có (0)", "< 12 m", "12–30 m", "30–45 m", "≥ 45 m"]
OPERATORS = ["Viettel", "VinaPhone", "MobiFone", "Vietnamobile", "Gtel"]
BOX = (104.0, 110.0, 8.0, 13.5)  # lon_min, lon_max, lat_min, lat_max

# field key -> các cột đầu ra công khai
OUTPUT = {
    "province": ["province"], "area": ["area"], "flags": ["flags", "tech_top", "tech_combo"],
    "height": ["height", "height_group"], "type": ["type"], "mount": ["mount"],
    "note": ["note"], "sharing": ["sharing"], "vr360": ["vr360"],
}
COLUMNS = ["id", "name", "operator", "province", "area", "lat", "lon", "flags", "tech_top", "tech_combo",
           "height", "height_group", "type", "mount", "note", "sharing", "colocated", "fixed", "vr360", "hidden", "extra",
           "updated_at", "updated_by"]
EDITABLE = {"name", "operator", "province", "area", "lat", "lon", "flags", "height", "type", "mount", "note", "sharing", "vr360", "hidden"}


class Invalid(ValueError):
    pass


def tech_top(flags: str) -> str:
    for i in (3, 2, 1, 0):
        if len(flags) > i and flags[i] == "1":
            return TECHS[i]
    return "Không có cờ"


def tech_combo(flags: str) -> str:
    names = [TECHS[i] for i in range(4) if len(flags) > i and flags[i] == "1"]
    return "+".join(names) if names else "Không có cờ"


def height_group(h: float) -> str:
    if h <= 0:
        return HEIGHT_GROUPS[0]
    return HEIGHT_GROUPS[1] if h < 12 else HEIGHT_GROUPS[2] if h < 30 else HEIGHT_GROUPS[3] if h < 45 else HEIGHT_GROUPS[4]


def clean_url(v: str) -> str:
    v = (v or "").strip()
    if v and not re.match(r"^https?://", v, re.I):
        raise Invalid("Liên kết VR 360 phải bắt đầu bằng http:// hoặc https://")
    if len(v) > 2000:
        raise Invalid("Liên kết quá dài")
    return v


def normalize(patch: dict, current: dict | None = None) -> dict:
    """Kiểm tra và chuẩn hóa giá trị người dùng gửi lên; tính lại các cột suy ra."""
    out = {}
    for k, v in patch.items():
        if k not in EDITABLE:
            continue
        if k in ("name", "operator"):
            v = str(v or "").strip()
            if not v:
                raise Invalid("Tên trạm và nhà mạng không được để trống")
        elif k in ("province", "area", "type", "mount", "note", "sharing"):
            v = str(v or "").strip()[:300]
        elif k == "lat":
            v = float(v)
            if not BOX[2] <= v <= BOX[3]:
                raise Invalid("Vĩ độ nằm ngoài vùng hợp lệ (8–13,5)")
        elif k == "lon":
            v = float(v)
            if not BOX[0] <= v <= BOX[1]:
                raise Invalid("Kinh độ nằm ngoài vùng hợp lệ (104–110)")
        elif k == "height":
            v = float(v or 0)
            if not 0 <= v <= 300:
                raise Invalid("Độ cao phải từ 0 đến 300 m")
        elif k == "flags":
            v = str(v or "")
            if not re.fullmatch(r"[01]{4}", v):
                raise Invalid("Công nghệ phải gồm 4 ký tự 0/1 (2G, 3G, 4G, 5G)")
        elif k == "vr360":
            v = clean_url(v)
        elif k == "hidden":
            v = 1 if v in (1, True, "1", "true") else 0
        out[k] = v
    cur = current or {}
    if "flags" in out:
        out["tech_top"], out["tech_combo"] = tech_top(out["flags"]), tech_combo(out["flags"])
    if "height" in out:
        out["height_group"] = height_group(out["height"])
    if "extra" in patch:
        ex = patch["extra"]
        if not isinstance(ex, dict):
            raise Invalid("Trường bổ sung không hợp lệ")
        base = dict(json.loads(cur.get("extra") or "{}")) if cur else {}
        base.update({str(k): str(v)[:500] for k, v in ex.items()})
        out["extra"] = json.dumps(base, ensure_ascii=False)
    return out


def recompute_colocated(con) -> None:
    rows = con.execute("SELECT id, operator, lat, lon FROM sites").fetchall()
    cells: dict[tuple[int, int], list] = {}
    pts = []
    for r in rows:
        x = r["lon"] * 111320 * math.cos(math.radians(r["lat"]))
        y = r["lat"] * 110574
        pts.append((r["id"], r["operator"], x, y))
        cells.setdefault((int(x // 50), int(y // 50)), []).append(len(pts) - 1)
    upd = []
    for i, (sid, op, x, y) in enumerate(pts):
        cx, cy = int(x // 50), int(y // 50)
        co = 0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in cells.get((cx + dx, cy + dy), []):
                    if pts[j][1] != op and math.hypot(pts[j][2] - x, pts[j][3] - y) <= 50:
                        co = 1
        upd.append((co, sid))
    con.executemany("UPDATE sites SET colocated=? WHERE id=?", upd)


def row_to_admin(r) -> dict:
    d = {k: r[k] for k in COLUMNS}
    d["extra"] = json.loads(d["extra"] or "{}")
    d["colocated"] = bool(d["colocated"])
    d["fixed"] = bool(d["fixed"])
    d["hidden"] = bool(d["hidden"])
    return d


def public_rows(con) -> list[dict]:
    fields = {r["key"]: r for r in con.execute("SELECT * FROM fields")}
    show = {k for k, f in fields.items() if f["public"]}
    custom = [k for k, f in fields.items() if f["kind"] == "custom" and f["public"]]
    out = []
    for r in con.execute("SELECT * FROM sites WHERE hidden=0 ORDER BY id"):
        d = {"id": r["id"], "name": r["name"], "operator": r["operator"], "lat": r["lat"], "lon": r["lon"],
             "colocated": bool(r["colocated"]), "fixed": bool(r["fixed"])}
        for fk, cols in OUTPUT.items():
            if fk in show:
                for c in cols:
                    d[c] = r[c]
        if custom:
            ex = json.loads(r["extra"] or "{}")
            e = {k: ex[k] for k in custom if ex.get(k)}
            if e:
                d["extra"] = e
        out.append(d)
    return out


def insert_site(con, data: dict, user: str) -> int:
    data = dict(data)
    data.setdefault("flags", "0000")
    data.setdefault("height", 0)
    n = normalize(data)
    for req in ("name", "operator", "lat", "lon"):
        if req not in n:
            raise Invalid("Thiếu tên trạm, nhà mạng hoặc tọa độ")
    sid = data.get("id")
    if sid in (None, ""):
        sid = (con.execute("SELECT COALESCE(MAX(id),0)+1 FROM sites").fetchone()[0])
    sid = int(sid)
    if con.execute("SELECT 1 FROM sites WHERE id=?", (sid,)).fetchone():
        raise Invalid("ID đã tồn tại")
    n.setdefault("province", "Không xác định")
    n.setdefault("type", "Chưa phân loại")
    cols = ["id"] + list(n) + ["updated_at", "updated_by"]
    con.execute(f"INSERT INTO sites({','.join(cols)}) VALUES({','.join('?' * len(cols))})",
                [sid] + list(n.values()) + [time.time(), user])
    recompute_colocated(con)
    return sid


def update_site(con, sid: int, patch: dict, user: str) -> dict:
    cur = con.execute("SELECT * FROM sites WHERE id=?", (sid,)).fetchone()
    if not cur:
        raise KeyError(sid)
    n = normalize(patch, dict(cur))
    if not n:
        return row_to_admin(cur)
    n["updated_at"], n["updated_by"] = time.time(), user
    con.execute(f"UPDATE sites SET {','.join(k + '=?' for k in n)} WHERE id=?", list(n.values()) + [sid])
    if {"lat", "lon", "operator"} & set(n):
        recompute_colocated(con)
    return row_to_admin(con.execute("SELECT * FROM sites WHERE id=?", (sid,)).fetchone())


def seed_from_json(con, path, replace: bool = False) -> int:
    data = json.loads(open(path, encoding="utf-8").read())
    if replace:
        con.execute("DELETE FROM sites")
    ins = [(
        d["id"], d["name"], d["operator"], d.get("province", ""), d.get("area", ""), d["lat"], d["lon"], d.get("flags", ""),
        d.get("tech_top", ""), d.get("tech_combo", ""), d.get("height") or 0, d.get("height_group", ""),
        d.get("type", ""), d.get("mount", ""), d.get("note", ""), d.get("sharing", ""),
        1 if d.get("colocated") else 0, 1 if d.get("fixed") else 0, d.get("vr360", ""),
    ) for d in data]
    con.executemany(
        "INSERT OR REPLACE INTO sites(id,name,operator,province,area,lat,lon,flags,tech_top,tech_combo,height,height_group,type,mount,note,sharing,colocated,fixed,vr360) "
        "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ins)
    con.commit()
    return len(ins)
