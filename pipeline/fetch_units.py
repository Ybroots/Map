"""Tải danh mục xã, phường, đặc khu của tỉnh Lâm Đồng (34 tỉnh sau sáp nhập) từ provinces.open-api.vn."""
import argparse
import json
import urllib.request

URL = "https://provinces.open-api.vn/api/v2/p/{code}?depth=2"


def fetch(code: int = 68) -> dict:
    with urllib.request.urlopen(URL.format(code=code), timeout=60) as r:
        d = json.load(r)
    return {
        "province": {"code": d["code"], "name": d["name"]},
        "units": [{"code": w["code"], "name": w["name"], "type": w["division_type"]} for w in d["wards"]],
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--code", type=int, default=68, help="Mã tỉnh (Lâm Đồng = 68)")
    ap.add_argument("--out", default="data/units_lamdong.json")
    a = ap.parse_args()
    data = fetch(a.code)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"{data['province']['name']}: {len(data['units'])} đơn vị -> {a.out}")
