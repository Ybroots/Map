import csv
import io
import json
import re
import time
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import db as dbm
from . import ai as A
from . import sites as S
from .config import Settings
from .security import Throttle, check_pw, hash_pw, new_token

ROLES = ("admin", "editor")
SORTABLE = {"id", "name", "operator", "area", "tech_combo", "height", "vr360", "hidden", "updated_at"}
BULK_KEYS = {"hidden", "province", "type", "note", "sharing", "vr360"}


class Login(BaseModel):
    username: str
    password: str


def create_app(settings: Settings | None = None, ai_transport=None) -> FastAPI:
    st = settings or Settings.from_env()
    con = dbm.connect(st.db_path)
    dbm.init(con)
    if con.execute("SELECT COUNT(*) FROM sites").fetchone()[0] == 0 and st.seed_json.is_file():
        S.seed_from_json(con, st.seed_json)
    if con.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0 and st.admin_password:
        con.execute("INSERT INTO users(username,pw,role,created_at) VALUES(?,?,?,?)",
                    (st.admin_user, hash_pw(st.admin_password), "admin", time.time()))
        con.commit()

    app = FastAPI(title="Bản đồ trạm sóng", docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
    app.state.settings, app.state.con = st, con
    throttle = Throttle(5, 300)
    ai_throttle = Throttle(20, 60)
    test_throttle = Throttle(10, 60)

    def ai_settings():
        """Khóa lưu trong trang quản trị được ưu tiên; nếu chưa có thì dùng GEMINI_API_KEY trong .env."""
        k, m = dbm.get_setting(con, "gemini_key"), dbm.get_setting(con, "gemini_model")
        return (k or st.gemini_key), (m or st.gemini_model), ("db" if k else "env" if st.gemini_key else "none")

    def current_ai():
        k, m, _ = ai_settings()
        return A.Gemini(k, m, ai_transport, st.gemini_base) if k else None

    # ---------- xác thực ----------
    def current_user(request: Request):
        tok = request.cookies.get("sid")
        if not tok:
            return None
        r = con.execute("SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id "
                        "WHERE s.token=? AND s.expires>? AND u.active=1", (tok, time.time())).fetchone()
        return dict(r) if r else None

    def need_user(request: Request):
        u = current_user(request)
        if not u:
            raise HTTPException(401, "Cần đăng nhập")
        if request.method in ("POST", "PATCH", "PUT", "DELETE") and request.headers.get("x-requested-with") != "fetch":
            raise HTTPException(403, "Yêu cầu không hợp lệ")
        return u

    def need_admin(u=Depends(need_user)):
        if u["role"] != "admin":
            raise HTTPException(403, "Chỉ quản trị viên mới có quyền này")
        return u

    @app.post("/api/auth/login")
    def login(body: Login, request: Request, response: Response):
        key = f"{request.client.host if request.client else '?'}|{body.username.lower()}"
        if throttle.blocked(key):
            raise HTTPException(429, "Đăng nhập sai quá nhiều lần. Hãy thử lại sau 5 phút.")
        r = con.execute("SELECT * FROM users WHERE username=? AND active=1", (body.username,)).fetchone()
        if not r or not check_pw(body.password, r["pw"]):
            throttle.add(key)
            raise HTTPException(401, "Sai tên đăng nhập hoặc mật khẩu")
        throttle.reset(key)
        tok = new_token()
        con.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
        con.execute("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)", (tok, r["id"], time.time() + st.session_hours * 3600))
        dbm.log(con, r["username"], "login")
        con.commit()
        response.set_cookie("sid", tok, httponly=True, samesite="lax", secure=st.cookie_secure, max_age=st.session_hours * 3600, path="/")
        return {"username": r["username"], "role": r["role"]}

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response):
        tok = request.cookies.get("sid")
        if tok:
            con.execute("DELETE FROM sessions WHERE token=?", (tok,))
            con.commit()
        response.delete_cookie("sid", path="/")
        return {"ok": True}

    @app.get("/api/auth/me")
    def me(request: Request):
        u = current_user(request)
        if not u:
            raise HTTPException(401, "Chưa đăng nhập")
        return {"username": u["username"], "role": u["role"]}

    # ---------- công khai ----------
    def fields_public():
        out = []
        for f in con.execute("SELECT * FROM fields WHERE public=1 ORDER BY sort,key"):
            out.append({"key": f["key"], "label": f["label"], "kind": f["kind"], "ftype": f["ftype"]})
        return out

    @app.get("/api/config")
    def config():
        return {"fields": fields_public(), "ai": bool(ai_settings()[0])}

    @app.get("/api/sites")
    def public_sites(response: Response):
        response.headers["Cache-Control"] = "no-cache"
        return S.public_rows(con)

    # ---------- AI (Gemini) ----------
    def ai_guard(request: Request):
        if not current_ai():
            raise HTTPException(503, "Chưa cài khóa Gemini. Quản trị viên vào trang quản trị, tab AI để cài.")
        key = request.client.host if request.client else "?"
        if ai_throttle.blocked(key):
            raise HTTPException(429, "Bạn hỏi quá nhanh. Hãy thử lại sau ít phút.")
        ai_throttle.add(key)

    def latlon(body):
        try:
            la, lo = float(body["lat"]), float(body["lon"])
        except (KeyError, TypeError, ValueError):
            return None
        return (la, lo) if 8 <= la <= 13.5 and 104 <= lo <= 110 else None

    @app.post("/api/ai/ask")
    def ai_ask(body: dict, request: Request):
        ai_guard(request)
        q = str(body.get("question", "")).strip()
        if not q or len(q) > 400:
            raise HTTPException(422, "Câu hỏi cần từ 1 đến 400 ký tự")
        try:
            return A.ask(current_ai(), S.public_rows(con), q, latlon(body.get("here") or {}))
        except A.AIError as e:
            raise HTTPException(e.status, e.msg)

    @app.post("/api/ai/summary")
    def ai_summary(body: dict, request: Request):
        ai_guard(request)
        rows = S.public_rows(con)
        if body.get("kind") == "site":
            site = next((r for r in rows if str(r["id"]) == str(body.get("id"))), None)
            if not site:
                raise HTTPException(404, "Không tìm thấy trạm")
            facts = A.site_facts(rows, site)
        elif body.get("kind") == "area":
            pt = latlon(body)
            km = float(body.get("radius_km") or 5)
            if not pt or not 0 < km <= 20:
                raise HTTPException(422, "Cần tọa độ hợp lệ và bán kính 1–20 km")
            facts = A.area_facts(rows, pt[0], pt[1], km)
        else:
            raise HTTPException(422, "kind phải là site hoặc area")
        try:
            return {"text": current_ai().generate(A.SUMMARY_SYSTEM, "DU_LIEU: " + json.dumps(facts, ensure_ascii=False), None, 450)}
        except A.AIError as e:
            raise HTTPException(e.status, e.msg)

    # ---------- quản trị: cài đặt AI ----------
    MODEL_RE = re.compile(r"^[A-Za-z0-9._-]{3,60}$")

    def mask(k: str) -> str:
        return (k[:4] + "…" + k[-4:]) if len(k) > 12 else "…"

    def ai_status():
        k, m, src = ai_settings()
        return {"configured": bool(k), "source": src, "masked": mask(k) if k else "", "model": m, "default_model": st.gemini_model}

    @app.get("/api/admin/ai")
    def ai_get(u=Depends(need_admin)):
        return ai_status()

    @app.put("/api/admin/ai")
    def ai_put(body: dict, u=Depends(need_admin)):
        if body.get("clear_key"):
            dbm.set_setting(con, "gemini_key", "")
            dbm.log(con, u["username"], "ai_key_clear")
        elif "api_key" in body and str(body["api_key"]).strip():
            k = str(body["api_key"]).strip()
            if not 20 <= len(k) <= 200 or re.search(r"\s", k):
                raise HTTPException(422, "Khóa API không hợp lệ (20–200 ký tự, không có khoảng trắng)")
            dbm.set_setting(con, "gemini_key", k)
            dbm.log(con, u["username"], "ai_key_set", None, mask(k))
        if "model" in body:
            m = str(body["model"] or "").strip()
            if m and not MODEL_RE.match(m):
                raise HTTPException(422, "Tên mô hình không hợp lệ")
            dbm.set_setting(con, "gemini_model", m)
            dbm.log(con, u["username"], "ai_model", None, m or "mặc định")
        con.commit()
        return ai_status()

    @app.post("/api/admin/ai/test")
    def ai_test(body: dict, request: Request, u=Depends(need_admin)):
        key = str(body.get("api_key") or "").strip() or ai_settings()[0]
        model = str(body.get("model") or "").strip() or ai_settings()[1]
        if not key:
            raise HTTPException(422, "Chưa có khóa API để kiểm tra")
        if not MODEL_RE.match(model):
            raise HTTPException(422, "Tên mô hình không hợp lệ")
        tk = f"{u['id']}"
        if test_throttle.blocked(tk):
            raise HTTPException(429, "Kiểm tra quá nhanh, hãy thử lại sau một phút")
        test_throttle.add(tk)
        t0 = time.time()
        try:
            reply = A.Gemini(key, model, ai_transport, st.gemini_base).generate("Chỉ trả lời đúng một từ: OK", "Kiểm tra kết nối", None, 20)
        except A.AIError as e:
            return {"ok": False, "status": e.status, "message": e.msg, "model": model}
        return {"ok": True, "model": model, "ms": round((time.time() - t0) * 1000), "reply": reply[:60]}

    # ---------- quản trị: trạm ----------
    def audit_user(u):
        return u["username"]

    def editor_fields():
        return {r["key"] for r in con.execute("SELECT key FROM fields WHERE editor=1")}

    @app.get("/api/admin/sites")
    def admin_list(q: str = "", operator: str = "", hidden: str = "", vr: str = "", sort: str = "id", dir: str = "asc", page: int = 1, size: int = 50, u=Depends(need_user)):
        size = max(1, min(size, 200))
        where, args = [], []
        if q:
            where.append("(name LIKE ? OR area LIKE ? OR CAST(id AS TEXT)=?)")
            args += [f"%{q}%", f"%{q}%", q]
        if operator:
            where.append("operator=?"); args.append(operator)
        if hidden in ("0", "1"):
            where.append("hidden=?"); args.append(int(hidden))
        if vr == "1":
            where.append("vr360<>''")
        elif vr == "0":
            where.append("vr360=''")
        w = (" WHERE " + " AND ".join(where)) if where else ""
        total = con.execute(f"SELECT COUNT(*) FROM sites{w}", args).fetchone()[0]
        col = sort if sort in SORTABLE else "id"
        order = f"{col} {'DESC' if dir == 'desc' else 'ASC'}, id ASC"
        rows = con.execute(f"SELECT * FROM sites{w} ORDER BY {order} LIMIT ? OFFSET ?", args + [size, (max(page, 1) - 1) * size]).fetchall()
        return {"total": total, "page": page, "size": size, "items": [S.row_to_admin(r) for r in rows]}

    @app.get("/api/admin/sites/{sid}")
    def admin_get(sid: int, u=Depends(need_user)):
        r = con.execute("SELECT * FROM sites WHERE id=?", (sid,)).fetchone()
        if not r:
            raise HTTPException(404, "Không tìm thấy trạm")
        return S.row_to_admin(r)

    @app.post("/api/admin/sites", status_code=201)
    def admin_create(body: dict, u=Depends(need_admin)):
        try:
            sid = S.insert_site(con, body, audit_user(u))
        except (S.Invalid, ValueError, TypeError) as e:
            raise HTTPException(422, str(e))
        dbm.log(con, u["username"], "create", sid, body.get("name", ""))
        con.commit()
        return S.row_to_admin(con.execute("SELECT * FROM sites WHERE id=?", (sid,)).fetchone())

    @app.patch("/api/admin/sites/{sid}")
    def admin_update(sid: int, body: dict, u=Depends(need_user)):
        if u["role"] != "admin":
            allowed = editor_fields() | {"extra"}
            bad = [k for k in body if k not in allowed]
            if bad:
                raise HTTPException(403, f"Bạn không được sửa: {', '.join(bad)}")
        try:
            res = S.update_site(con, sid, body, audit_user(u))
        except KeyError:
            raise HTTPException(404, "Không tìm thấy trạm")
        except (S.Invalid, ValueError, TypeError) as e:
            raise HTTPException(422, str(e))
        dbm.log(con, u["username"], "update", sid, {k: v for k, v in body.items() if k != "extra"} | ({"extra": body["extra"]} if "extra" in body else {}))
        con.commit()
        return res

    @app.post("/api/admin/sites/bulk")
    def admin_bulk(body: dict, u=Depends(need_user)):
        ids = body.get("ids")
        patch = body.get("patch")
        if not isinstance(ids, list) or not ids or len(ids) > 500 or not all(isinstance(i, int) for i in ids):
            raise HTTPException(422, "Cần chọn từ 1 đến 500 trạm")
        if not isinstance(patch, dict) or not patch:
            raise HTTPException(422, "Chưa có thay đổi nào")
        allowed = BULK_KEYS if u["role"] == "admin" else (BULK_KEYS & editor_fields())
        bad = [k for k in patch if k not in allowed]
        if bad:
            raise HTTPException(403, f"Không được sửa hàng loạt: {', '.join(bad)}")
        n = 0
        try:
            for sid in ids:
                try:
                    S.update_site(con, sid, patch, audit_user(u))
                    n += 1
                except KeyError:
                    pass
        except (S.Invalid, ValueError, TypeError) as e:
            con.rollback()
            raise HTTPException(422, str(e))
        dbm.log(con, u["username"], "bulk_update", None, {"so_tram": n, "patch": patch})
        con.commit()
        return {"updated": n}

    @app.delete("/api/admin/sites/{sid}")
    def admin_delete(sid: int, u=Depends(need_admin)):
        r = con.execute("SELECT name FROM sites WHERE id=?", (sid,)).fetchone()
        if not r:
            raise HTTPException(404, "Không tìm thấy trạm")
        con.execute("DELETE FROM sites WHERE id=?", (sid,))
        S.recompute_colocated(con)
        dbm.log(con, u["username"], "delete", sid, r["name"])
        con.commit()
        return {"ok": True}

    @app.post("/api/admin/vr360/import")
    def vr_import(body: dict, u=Depends(need_user)):
        """Nhập hàng loạt link VR 360. text: mỗi dòng `mã trạm hoặc ID` rồi dấu tab, phẩy hoặc chấm phẩy rồi link."""
        text = str(body.get("text", ""))
        ok, missing, bad = 0, [], []
        for ln in text.splitlines():
            ln = ln.strip()
            if not ln:
                continue
            parts = [p.strip() for p in ln.replace("\t", ",").replace(";", ",").split(",", 1)]
            if len(parts) < 2:
                bad.append(ln[:60]); continue
            key, url = parts
            try:
                url = S.clean_url(url)
            except S.Invalid:
                bad.append(ln[:60]); continue
            r = con.execute("SELECT id FROM sites WHERE name=? OR CAST(id AS TEXT)=?", (key, key)).fetchall()
            if not r:
                missing.append(key); continue
            for x in r:
                con.execute("UPDATE sites SET vr360=?, updated_at=?, updated_by=? WHERE id=?", (url, time.time(), u["username"], x["id"]))
            ok += 1
        dbm.log(con, u["username"], "vr360_import", None, f"{ok} cập nhật, {len(missing)} không thấy, {len(bad)} lỗi")
        con.commit()
        return {"updated": ok, "missing": missing[:50], "invalid": bad[:50]}

    @app.get("/api/admin/stats")
    def stats(u=Depends(need_user)):
        g = lambda q: con.execute(q).fetchone()[0]
        return {"sites": g("SELECT COUNT(*) FROM sites"), "hidden": g("SELECT COUNT(*) FROM sites WHERE hidden=1"),
                "vr360": g("SELECT COUNT(*) FROM sites WHERE vr360<>''"),
                "by_operator": {r[0]: r[1] for r in con.execute("SELECT operator,COUNT(*) FROM sites GROUP BY operator ORDER BY 2 DESC")}}

    @app.get("/api/admin/export.csv")
    def export_csv(u=Depends(need_admin)):
        buf = io.StringIO()
        w = csv.writer(buf)
        cols = ["id", "name", "operator", "province", "area", "lat", "lon", "flags", "height", "type", "mount", "note", "sharing", "vr360", "hidden"]
        w.writerow(cols)
        for r in con.execute("SELECT * FROM sites ORDER BY id"):
            w.writerow([r[c] for c in cols])
        return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": "attachment; filename=tram_song.csv"})

    # ---------- quản trị: trường ----------
    @app.get("/api/admin/fields")
    def fields_all(u=Depends(need_user)):
        return [dict(r) for r in con.execute("SELECT * FROM fields ORDER BY sort,key")]

    @app.post("/api/admin/fields", status_code=201)
    def field_add(body: dict, u=Depends(need_admin)):
        label = str(body.get("label", "")).strip()
        if not label:
            raise HTTPException(422, "Cần nhập tên trường")
        key = "x_" + "".join(c for c in label.lower().replace(" ", "_") if c.isalnum() or c == "_")[:30]
        if len(key) < 3 or con.execute("SELECT 1 FROM fields WHERE key=?", (key,)).fetchone():
            raise HTTPException(422, "Tên trường trống hoặc đã tồn tại")
        ft = body.get("ftype", "text")
        ft = ft if ft in ("text", "number", "url") else "text"
        n = con.execute("SELECT COALESCE(MAX(sort),0)+1 FROM fields").fetchone()[0]
        con.execute("INSERT INTO fields(key,label,kind,ftype,public,editor,locked,sort) VALUES(?,?,?,?,?,?,0,?)",
                    (key, label[:60], "custom", ft, 1 if body.get("public", True) else 0, 1 if body.get("editor") else 0, n))
        dbm.log(con, u["username"], "field_add", None, label)
        con.commit()
        return dict(con.execute("SELECT * FROM fields WHERE key=?", (key,)).fetchone())

    @app.patch("/api/admin/fields/{key}")
    def field_edit(key: str, body: dict, u=Depends(need_admin)):
        f = con.execute("SELECT * FROM fields WHERE key=?", (key,)).fetchone()
        if not f:
            raise HTTPException(404, "Không tìm thấy trường")
        sets = {}
        if "label" in body:
            if not str(body["label"]).strip():
                raise HTTPException(422, "Tên trường không được trống")
            sets["label"] = str(body["label"]).strip()[:60]
        if "public" in body:
            if f["locked"] and not body["public"]:
                raise HTTPException(422, "Trường này bắt buộc hiển thị")
            sets["public"] = 1 if body["public"] else 0
        if "editor" in body:
            sets["editor"] = 1 if body["editor"] else 0
        if "sort" in body:
            sets["sort"] = int(body["sort"])
        if sets:
            con.execute(f"UPDATE fields SET {','.join(k + '=?' for k in sets)} WHERE key=?", list(sets.values()) + [key])
            dbm.log(con, u["username"], "field_edit", None, json.dumps({key: sets}, ensure_ascii=False))
            con.commit()
        return dict(con.execute("SELECT * FROM fields WHERE key=?", (key,)).fetchone())

    @app.delete("/api/admin/fields/{key}")
    def field_del(key: str, u=Depends(need_admin)):
        f = con.execute("SELECT * FROM fields WHERE key=?", (key,)).fetchone()
        if not f:
            raise HTTPException(404, "Không tìm thấy trường")
        if f["kind"] != "custom":
            raise HTTPException(422, "Trường gốc chỉ có thể ẩn, không xóa được")
        con.execute("DELETE FROM fields WHERE key=?", (key,))
        for r in con.execute("SELECT id, extra FROM sites WHERE extra<>'{}' AND extra<>''").fetchall():
            ex = json.loads(r["extra"])
            if key in ex:
                ex.pop(key)
                con.execute("UPDATE sites SET extra=? WHERE id=?", (json.dumps(ex, ensure_ascii=False), r["id"]))
        dbm.log(con, u["username"], "field_delete", None, key)
        con.commit()
        return {"ok": True}

    # ---------- quản trị: người dùng ----------
    @app.get("/api/admin/users")
    def users_list(u=Depends(need_admin)):
        return [dict(r) for r in con.execute("SELECT id,username,role,active,created_at FROM users ORDER BY id")]

    @app.post("/api/admin/users", status_code=201)
    def user_add(body: dict, u=Depends(need_admin)):
        name, pw, role = str(body.get("username", "")).strip(), str(body.get("password", "")), body.get("role", "editor")
        if not name or len(pw) < 8 or role not in ROLES:
            raise HTTPException(422, "Cần tên đăng nhập, mật khẩu ít nhất 8 ký tự và vai trò admin hoặc editor")
        if con.execute("SELECT 1 FROM users WHERE username=?", (name,)).fetchone():
            raise HTTPException(422, "Tên đăng nhập đã tồn tại")
        cur = con.execute("INSERT INTO users(username,pw,role,created_at) VALUES(?,?,?,?)", (name, hash_pw(pw), role, time.time()))
        dbm.log(con, u["username"], "user_add", None, f"{name} ({role})")
        con.commit()
        return {"id": cur.lastrowid, "username": name, "role": role, "active": 1}

    @app.patch("/api/admin/users/{uid}")
    def user_edit(uid: int, body: dict, u=Depends(need_admin)):
        r = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        if not r:
            raise HTTPException(404, "Không tìm thấy người dùng")
        sets = {}
        if "password" in body:
            if len(str(body["password"])) < 8:
                raise HTTPException(422, "Mật khẩu ít nhất 8 ký tự")
            sets["pw"] = hash_pw(str(body["password"]))
        if "role" in body:
            if body["role"] not in ROLES:
                raise HTTPException(422, "Vai trò không hợp lệ")
            sets["role"] = body["role"]
        if "active" in body:
            sets["active"] = 1 if body["active"] else 0
        if r["id"] == u["id"] and (sets.get("role", "admin") != "admin" or sets.get("active", 1) == 0):
            raise HTTPException(422, "Không thể tự hạ quyền hoặc khóa chính mình")
        if sets:
            con.execute(f"UPDATE users SET {','.join(k + '=?' for k in sets)} WHERE id=?", list(sets.values()) + [uid])
            if "pw" in sets or sets.get("active") == 0:
                con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            dbm.log(con, u["username"], "user_edit", None, f"{r['username']}: {', '.join(k for k in sets if k != 'pw') or 'mật khẩu'}")
            con.commit()
        return {"ok": True}

    @app.delete("/api/admin/users/{uid}")
    def user_del(uid: int, u=Depends(need_admin)):
        if uid == u["id"]:
            raise HTTPException(422, "Không thể xóa chính mình")
        r = con.execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone()
        if not r:
            raise HTTPException(404, "Không tìm thấy người dùng")
        con.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        con.execute("DELETE FROM users WHERE id=?", (uid,))
        dbm.log(con, u["username"], "user_delete", None, r["username"])
        con.commit()
        return {"ok": True}

    @app.get("/api/admin/audit")
    def audit(limit: int = 100, u=Depends(need_admin)):
        return [dict(r) for r in con.execute("SELECT * FROM audit ORDER BY id DESC LIMIT ?", (max(1, min(limit, 500)),))]

    # ---------- tệp tĩnh ----------
    @app.get("/data/{path:path}")
    def block_raw_data(path: str):
        raise HTTPException(404, "Dữ liệu chỉ phục vụ qua /api/sites")

    @app.get("/admin")
    def admin_page():
        return FileResponse(st.web_dir / "admin.html")

    if st.web_dir.is_dir():
        app.mount("/", StaticFiles(directory=st.web_dir, html=True), name="web")
    return app
