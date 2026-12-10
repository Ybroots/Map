#!/usr/bin/env python3
"""Làm sạch, phân loại dữ liệu trạm BTS và xuất cho ứng dụng bản đồ.

Chạy:
    python pipeline/build_data.py --input data/raw/DATA_SITE_202612090805.xlsx --outdir web/data
Kết quả:
    web/data/sites.json        dữ liệu cho bản đồ
    web/data/sites_clean.xlsx  bảng phân loại + tổng hợp để mở bằng Excel
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

OPERATOR_ORDER = ["Viettel", "VinaPhone", "MobiFone", "Vietnamobile", "Gtel"]
LON_RANGE = (104.0, 110.0)
LAT_RANGE = (8.0, 13.5)
PROVINCE_PREFIX = {"LDG": "Lâm Đồng", "BTN": "Bình Thuận", "DCN": "Đắk Nông"}
UNCLASSIFIED = "Chưa phân loại"
HEIGHT_GROUPS = ["Không có (0)", "< 12 m", "12–30 m", "30–45 m", "≥ 45 m"]


# ---------- chuẩn hoá từng trường ----------
def normalize_operator(value) -> str:
    s = str(value or "").strip()
    if s.lower().startswith("gtel"):
        return "Gtel"
    return s or "Không rõ"


def fix_coordinates(lon: pd.Series, lat: pd.Series) -> pd.DataFrame:
    """Đổi chỗ kinh/vĩ độ bị nhập ngược; đánh dấu tọa độ không dùng được."""
    lon = pd.to_numeric(lon, errors="coerce")
    lat = pd.to_numeric(lat, errors="coerce")
    swapped = (lon < 20) & (lat > 100)
    lon2 = lon.where(~swapped, lat)
    lat2 = lat.where(~swapped, lon)
    valid = lon2.between(*LON_RANGE) & lat2.between(*LAT_RANGE)
    status = np.where(~valid, "invalid", np.where(swapped, "swapped", ""))
    return pd.DataFrame(
        {
            "lon": lon2.where(valid),
            "lat": lat2.where(valid),
            "coord_status": status,
        }
    )


def classify_type(note) -> str:
    if not isinstance(note, str) or not note.strip():
        return UNCLASSIFIED
    u = note.upper()
    if "SMALL" in u or "FEMTO" in u:
        return "Small cell / Femto"
    if "IBC" in u or "INBUI" in u:
        return "In-building"
    if u.startswith("RT-"):
        return "Macro"
    if "RRU" in u or "CRAN" in u or "REMOTE" in u:
        return "RRU / CRAN / Remote"
    if "MACRO" in u or u.startswith(("GB-", "EXT-GB", "EXT-RT")):
        return "Macro"
    return "Khác (tổng hợp…)"


def mount_kind(note) -> str:
    if not isinstance(note, str):
        return ""
    u = note.upper()
    if "GB-" in u:
        return "Cột đất (GB)"
    if "RT-" in u:
        return "Mái nhà (RT)"
    return ""


def tech_combo(flags: tuple[int, int, int, int]) -> str:
    names = [n for n, f in zip(("2G", "3G", "4G", "5G"), flags) if f == 1]
    return "+".join(names) if names else "Không có cờ"


def top_tech(flags: tuple[int, int, int, int]) -> str:
    for name, f in zip(("5G", "4G", "3G", "2G"), reversed(flags)):
        if f == 1:
            return name
    return "Không có cờ"


def height_group(h) -> str:
    h = 0 if pd.isna(h) else float(h)
    if h <= 0:
        return HEIGHT_GROUPS[0]
    if h < 12:
        return HEIGHT_GROUPS[1]
    if h < 30:
        return HEIGHT_GROUPS[2]
    if h < 45:
        return HEIGHT_GROUPS[3]
    return HEIGHT_GROUPS[4]


# ---------- phân tích không gian ----------
def _to_meters(lat: np.ndarray, lon: np.ndarray) -> np.ndarray:
    lat0 = np.radians(np.nanmean(lat))
    return np.c_[(lon * 111_320.0 * np.cos(lat0)), lat * 110_540.0]


def infer_old_province(df: pd.DataFrame, k: int = 7) -> pd.Series:
    """Gán tỉnh cũ theo k trạm Viettel gần nhất có tiền tố mã LDG/BTN/DCN."""
    result = pd.Series("Không xác định", index=df.index)
    ok = df["lat"].notna()
    prefix = df["site_name"].str.upper().str[:3]
    ref = ok & (df["operator"] == "Viettel") & prefix.isin(PROVINCE_PREFIX)
    if ref.sum() < k:
        return result
    xy = _to_meters(df["lat"].to_numpy(float), df["lon"].to_numpy(float))
    ref_xy, ref_lbl = xy[ref.to_numpy()], prefix[ref].map(PROVINCE_PREFIX).to_numpy()
    labels = sorted(set(ref_lbl))
    code = np.searchsorted(labels, ref_lbl)
    idx = np.flatnonzero(ok.to_numpy())
    for start in range(0, len(idx), 500):
        chunk = idx[start : start + 500]
        d = ((xy[chunk, None, :] - ref_xy[None, :, :]) ** 2).sum(-1)
        near = np.argpartition(d, k - 1, axis=1)[:, :k]
        votes = np.apply_along_axis(lambda r: np.bincount(r, minlength=len(labels)).argmax(), 1, code[near])
        result.iloc[chunk] = [labels[v] for v in votes]
    return result


def find_neighbors(df: pd.DataFrame, radius_m: float = 50.0) -> tuple[pd.Series, pd.Series]:
    """Trả về (có trạm nhà mạng khác trong bán kính, có trạm cùng nhà mạng trong bán kính)."""
    other = np.zeros(len(df), bool)
    same = np.zeros(len(df), bool)
    ok = df["lat"].notna().to_numpy()
    xy = _to_meters(df["lat"].to_numpy(float), df["lon"].to_numpy(float))
    ops = df["operator"].to_numpy()
    cells: dict[tuple[int, int], list[int]] = {}
    for i in np.flatnonzero(ok):
        cells.setdefault((int(xy[i, 0] // radius_m), int(xy[i, 1] // radius_m)), []).append(i)
    for (cx, cy), members in cells.items():
        cand = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for j in cells.get((cx + dx, cy + dy), [])]
        cand_arr = np.array(cand)
        for i in members:
            d = np.hypot(*(xy[cand_arr] - xy[i]).T)
            near = cand_arr[(d <= radius_m) & (cand_arr != i)]
            if near.size:
                same[i] = (ops[near] == ops[i]).any()
                other[i] = (ops[near] != ops[i]).any()
    return pd.Series(other, df.index), pd.Series(same, df.index)


# ---------- pipeline chính ----------
def build(raw: pd.DataFrame) -> pd.DataFrame:
    col = lambda name: raw[name] if name in raw else pd.Series([None] * len(raw), index=raw.index)  # noqa: E731
    df = pd.DataFrame(index=raw.index)
    df["id"] = col("ID")
    df["site_name"] = col("SITE_NAME").fillna(col("SITE_KEY")).astype(str).str.strip()
    df["operator"] = col("OPERATOR").map(normalize_operator)
    coords = fix_coordinates(col("LONGITUDE"), col("LATITUDE"))
    df = df.join(coords)
    df["area"] = col("PRECINCT").fillna(col("STREET"))
    flags = list(zip(*[pd.to_numeric(col(c), errors="coerce").fillna(0).astype(int) for c in ("IS_2G", "IS_3G", "IS_4G", "IS_5G")]))
    df["tech_flags"] = ["".join(map(str, f)) for f in flags]
    df["tech_combo"] = [tech_combo(f) for f in flags]
    df["tech_top"] = [top_tech(f) for f in flags]
    df["height"] = pd.to_numeric(col("HEIGHT"), errors="coerce").fillna(0)
    df["height_group"] = df["height"].map(height_group)
    df["note"] = col("NOTE")
    df["type"] = df["note"].map(classify_type)
    df["mount"] = df["note"].map(mount_kind)
    df["raw_type"] = col("TYPE")
    sharing = col("SHARING_OPERATOR").fillna("").astype(str).str.strip().replace({"1": "Có", "nan": "", "None": ""})
    df["sharing_declared"] = sharing
    df["province_old"] = infer_old_province(df)
    other, same = find_neighbors(df)
    df["colocated"] = other
    df["duplicate_near"] = same
    order = {o: i for i, o in enumerate(OPERATOR_ORDER)}
    df["_o"] = df["operator"].map(order).fillna(99)
    return df.sort_values(["_o", "type", "site_name"]).drop(columns="_o").reset_index(drop=True)


def to_records(df: pd.DataFrame) -> list[dict]:
    mapped = df[df["lat"].notna()]
    out = []
    for r in mapped.itertuples():
        out.append(
            {
                "id": None if pd.isna(r.id) else int(r.id),
                "name": r.site_name,
                "operator": r.operator,
                "province": r.province_old,
                "area": "" if pd.isna(r.area) else str(r.area).strip(),
                "lat": round(float(r.lat), 6),
                "lon": round(float(r.lon), 6),
                "flags": r.tech_flags,
                "tech_top": r.tech_top,
                "tech_combo": r.tech_combo,
                "height": int(r.height),
                "height_group": r.height_group,
                "type": r.type,
                "mount": r.mount,
                "note": "" if pd.isna(r.note) else str(r.note),
                "sharing": r.sharing_declared,
                "colocated": bool(r.colocated),
                "fixed": r.coord_status == "swapped",
            }
        )
    return out


def write_workbook(df: pd.DataFrame, path: Path) -> None:
    labels = {
        "id": "ID", "site_name": "Tên trạm", "operator": "Nhà mạng", "province_old": "Tỉnh cũ", "area": "Xã/phường",
        "lat": "Vĩ độ", "lon": "Kinh độ", "type": "Loại trạm", "mount": "Kiểu lắp đặt", "note": "Ghi chú gốc",
        "raw_type": "TYPE gốc", "tech_combo": "Công nghệ", "height": "Độ cao (m)", "height_group": "Nhóm độ cao",
        "colocated": "Dùng chung vị trí", "duplicate_near": "Trùng nhà mạng < 50 m", "coord_status": "Tình trạng tọa độ",
    }
    full = df[list(labels)].rename(columns=labels)
    with pd.ExcelWriter(path, engine="openpyxl") as w:
        for name, key in [("Loại trạm", "type"), ("Công nghệ", "tech_combo"), ("Tỉnh cũ", "province_old"), ("Độ cao cột", "height_group")]:
            pd.crosstab(df["operator"], df[key], margins=True, margins_name="Tổng").to_excel(w, sheet_name=f"TH - {name}")
        full.to_excel(w, sheet_name="Tất cả trạm", index=False)
        for op in OPERATOR_ORDER:
            full[full["Nhà mạng"] == op].to_excel(w, sheet_name=op, index=False)
        for ws in w.book.worksheets:
            ws.freeze_panes = "B2"
            for c in ws.columns:
                ws.column_dimensions[c[0].column_letter].width = min(40, max(10, max(len(str(x.value or "")) for x in c[:200]) + 2))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--outdir", default=Path("web/data"), type=Path)
    a = ap.parse_args()
    raw = pd.read_excel(a.input)
    df = build(raw)
    a.outdir.mkdir(parents=True, exist_ok=True)
    records = to_records(df)
    (a.outdir / "sites.json").write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    write_workbook(df, a.outdir / "sites_clean.xlsx")
    bad = int((df["coord_status"] == "invalid").sum())
    print(f"{len(df)} dòng đọc được, {len(records)} trạm lên bản đồ, {int((df['coord_status']=='swapped').sum())} tọa độ đã sửa đảo, {bad} tọa độ hỏng bỏ qua.")


if __name__ == "__main__":
    main()
