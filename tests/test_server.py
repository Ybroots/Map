import json

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.config import Settings

H = {"x-requested-with": "fetch"}


def site(i, op="Viettel", lat=11.94, lon=108.44, **kw):
    d = {"id": i, "name": f"S{i}", "operator": op, "province": "Lâm Đồng", "area": "Xã A", "lat": lat, "lon": lon,
         "flags": "0110", "tech_top": "4G", "tech_combo": "3G+4G", "height": 25, "height_group": "12–30 m",
         "type": "Macro", "mount": "", "note": "", "sharing": "", "colocated": False, "fixed": False}
    d.update(kw)
    return d


@pytest.fixture()
def client(tmp_path):
    seed = tmp_path / "s.json"
    seed.write_text(json.dumps([site(1), site(2, "VinaPhone", lon=108.4402), site(3, "MobiFone", lat=11.5, lon=108.0)]), encoding="utf-8")
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<html>ok</html>")
    (web / "admin.html").write_text("<html>admin</html>")
    st = Settings(db_path=tmp_path / "t.db", web_dir=web, seed_json=seed, admin_user="root", admin_password="matkhau-dai-1")
    c = TestClient(create_app(st))
    c.st = st
    return c


def login(c, user="root", pw="matkhau-dai-1"):
    return c.post("/api/auth/login", json={"username": user, "password": pw})


def test_public_api_and_seed(client):
    r = client.get("/api/sites")
    assert r.status_code == 200 and len(r.json()) == 3
    s = r.json()[0]
    assert {"id", "name", "operator", "lat", "lon", "flags", "tech_top", "vr360"} <= set(s)
    assert "hidden" not in s and "updated_by" not in s
    assert client.get("/api/config").json()["ai"] is False
    assert client.get("/").text.startswith("<html>ok")
    assert client.get("/data/sites.json").status_code == 404
    assert client.get("/admin").text == "<html>admin</html>"


def test_colocated_computed_on_seed_edit(client):
    login(client)
    r = client.patch("/api/admin/sites/1", json={"lat": 11.94}, headers=H)
    assert r.status_code == 200
    rows = {s["id"]: s for s in client.get("/api/sites").json()}
    assert rows[1]["colocated"] is True and rows[2]["colocated"] is True and rows[3]["colocated"] is False


def test_auth_required_and_csrf_header(client):
    assert client.get("/api/admin/sites").status_code == 401
    assert client.get("/api/admin/stats").status_code == 401
    assert login(client, pw="sai").status_code == 401
    assert login(client).status_code == 200
    assert client.get("/api/auth/me").json() == {"username": "root", "role": "admin"}
    assert client.patch("/api/admin/sites/1", json={"note": "x"}).status_code == 403  # thiếu header chống CSRF
    assert client.patch("/api/admin/sites/1", json={"note": "x"}, headers=H).status_code == 200
    client.post("/api/auth/logout", headers=H)
    assert client.get("/api/auth/me").status_code == 401


def test_login_throttle(client):
    for _ in range(5):
        assert login(client, pw="sai").status_code == 401
    assert login(client).status_code == 429


def test_crud_site_and_validation(client):
    login(client)
    r = client.post("/api/admin/sites", json={"name": "MỚI", "operator": "Viettel", "lat": 11.9, "lon": 108.4, "flags": "0011", "height": 50, "vr360": "https://v360.example/x"}, headers=H)
    assert r.status_code == 201
    new = r.json()
    assert new["id"] == 4 and new["tech_top"] == "5G" and new["tech_combo"] == "4G+5G" and new["height_group"] == "≥ 45 m"
    assert client.post("/api/admin/sites", json={"name": "X", "operator": "Viettel", "lat": 50, "lon": 108}, headers=H).status_code == 422
    assert client.patch("/api/admin/sites/4", json={"vr360": "javascript:alert(1)"}, headers=H).status_code == 422
    assert client.patch("/api/admin/sites/4", json={"flags": "abc"}, headers=H).status_code == 422
    assert client.patch("/api/admin/sites/99", json={"note": "x"}, headers=H).status_code == 404
    assert client.patch("/api/admin/sites/4", json={"height": 5, "note": "đã sửa"}, headers=H).json()["height_group"] == "< 12 m"
    assert client.delete("/api/admin/sites/4", headers=H).status_code == 200
    assert client.get("/api/admin/sites/4").status_code == 404


def test_hidden_site_and_hidden_field(client):
    login(client)
    client.patch("/api/admin/sites/3", json={"hidden": True}, headers=H)
    assert {s["id"] for s in client.get("/api/sites").json()} == {1, 2}
    client.patch("/api/admin/fields/height", json={"public": False}, headers=H)
    s = client.get("/api/sites").json()[0]
    assert "height" not in s and "height_group" not in s
    assert client.patch("/api/admin/fields/name", json={"public": False}, headers=H).status_code == 422
    assert "Độ cao cột (m)" not in [f["label"] for f in client.get("/api/config").json()["fields"]]


def test_custom_field_lifecycle(client):
    login(client)
    f = client.post("/api/admin/fields", json={"label": "Chủ nhà trạm", "ftype": "text"}, headers=H)
    assert f.status_code == 201
    key = f.json()["key"]
    client.patch("/api/admin/sites/1", json={"extra": {key: "Ông A"}}, headers=H)
    assert client.get("/api/sites").json()[0]["extra"] == {key: "Ông A"}
    client.patch(f"/api/admin/fields/{key}", json={"public": False}, headers=H)
    assert "extra" not in client.get("/api/sites").json()[0]
    assert client.get("/api/admin/sites/1").json()["extra"] == {key: "Ông A"}
    assert client.delete("/api/admin/fields/name", headers=H).status_code == 422
    assert client.delete(f"/api/admin/fields/{key}", headers=H).status_code == 200
    assert client.get("/api/admin/sites/1").json()["extra"] == {}


def test_editor_permissions(client):
    login(client)
    assert client.post("/api/admin/users", json={"username": "bt", "password": "matkhau-bt-1", "role": "editor"}, headers=H).status_code == 201
    assert client.post("/api/admin/users", json={"username": "x", "password": "ngan", "role": "editor"}, headers=H).status_code == 422
    client.post("/api/auth/logout", headers=H)
    assert login(client, "bt", "matkhau-bt-1").json()["role"] == "editor"
    assert client.patch("/api/admin/sites/1", json={"vr360": "https://v360.example/1", "note": "ok"}, headers=H).status_code == 200
    assert client.patch("/api/admin/sites/1", json={"lat": 11.0}, headers=H).status_code == 403
    assert client.post("/api/admin/sites", json={"name": "x", "operator": "Viettel", "lat": 11.9, "lon": 108.4}, headers=H).status_code == 403
    assert client.delete("/api/admin/sites/1", headers=H).status_code == 403
    assert client.get("/api/admin/users").status_code == 403
    assert client.get("/api/admin/audit").status_code == 403
    assert client.get("/api/admin/fields").status_code == 200
    assert client.get("/api/admin/export.csv").status_code == 403


def test_vr360_import(client):
    login(client)
    txt = "S1,https://v360.example/a\n2\thttps://v360.example/b\nKHONGCO,https://v360.example/c\nS3,ftp://bad\ndong-loi"
    r = client.post("/api/admin/vr360/import", json={"text": txt}, headers=H).json()
    assert r["updated"] == 2 and r["missing"] == ["KHONGCO"] and len(r["invalid"]) == 2
    rows = {s["id"]: s for s in client.get("/api/sites").json()}
    assert rows[1]["vr360"].endswith("/a") and rows[2]["vr360"].endswith("/b") and rows[3]["vr360"] == ""
    assert client.get("/api/admin/sites?vr=1").json()["total"] == 2
    assert client.get("/api/admin/stats").json()["vr360"] == 2


def test_user_management_guards(client):
    login(client)
    me = client.get("/api/admin/users").json()[0]["id"]
    assert client.patch(f"/api/admin/users/{me}", json={"role": "editor"}, headers=H).status_code == 422
    assert client.delete(f"/api/admin/users/{me}", headers=H).status_code == 422
    assert client.get("/api/admin/audit").json()[0]["action"]
    csv = client.get("/api/admin/export.csv")
    assert csv.status_code == 200 and "S1" in csv.text


def test_list_filters_and_paging(client):
    login(client)
    r = client.get("/api/admin/sites?operator=Viettel").json()
    assert r["total"] == 1
    assert client.get("/api/admin/sites?q=S&size=2").json()["items"].__len__() == 2


def test_sort_and_bulk(client):
    login(client)
    names = [x["name"] for x in client.get("/api/admin/sites?sort=name&dir=desc").json()["items"]]
    assert names == sorted(names, reverse=True)
    assert client.get("/api/admin/sites?sort=pw;drop").status_code == 200
    r = client.post("/api/admin/sites/bulk", json={"ids": [1, 2, 99], "patch": {"hidden": True, "type": "Macro"}}, headers=H)
    assert r.json() == {"updated": 2}
    assert {s["id"] for s in client.get("/api/sites").json()} == {3}
    assert client.post("/api/admin/sites/bulk", json={"ids": [1], "patch": {"lat": 11.0}}, headers=H).status_code == 403
    assert client.post("/api/admin/sites/bulk", json={"ids": [], "patch": {"hidden": 1}}, headers=H).status_code == 422
    assert client.post("/api/admin/sites/bulk", json={"ids": [3], "patch": {"vr360": "ftp://x"}}, headers=H).status_code == 422
    client.post("/api/admin/users", json={"username": "bt", "password": "matkhau-bt-1", "role": "editor"}, headers=H)
    client.post("/api/auth/logout", headers=H)
    login(client, "bt", "matkhau-bt-1")
    assert client.post("/api/admin/sites/bulk", json={"ids": [3], "patch": {"note": "ok"}}, headers=H).json() == {"updated": 1}
    assert client.post("/api/admin/sites/bulk", json={"ids": [3], "patch": {"hidden": False}}, headers=H).status_code == 403
