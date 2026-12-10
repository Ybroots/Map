import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_data as b  # noqa: E402


def test_swapped_and_invalid_coords():
    c = b.fix_coordinates(pd.Series([108.1, 11.7, 1.1e8]), pd.Series([11.6, 108.4, 12.5]))
    assert list(c["coord_status"]) == ["", "swapped", "invalid"]
    assert c.loc[1, "lon"] == 108.4 and c.loc[1, "lat"] == 11.7
    assert pd.isna(c.loc[2, "lon"])


def test_classify_type():
    cases = {
        "MACRO": "Macro", "Trạm Macro": "Macro", "CRAN OUT DOOR": "RRU / CRAN / Remote", "REMOTE_SECTOR": "RRU / CRAN / Remote",
        "SMALLCELL": "Small cell / Femto", "Tram Femto cell": "Small cell / Femto", "IBC": "In-building",
        "GB-GMT-45M-A": "Macro", "RT-GMT-21M-B": "Macro", "AGG": "Khác (tổng hợp…)", None: b.UNCLASSIFIED,
    }
    for note, want in cases.items():
        assert b.classify_type(note) == want, note


def test_mount_and_height():
    assert b.mount_kind("GB-SST-47M-A") == "Cột đất (GB)"
    assert b.mount_kind("RT-Pole-9M-A") == "Mái nhà (RT)"
    assert [b.height_group(h) for h in (0, 5, 20, 42, 60)] == b.HEIGHT_GROUPS


def test_tech():
    assert b.tech_combo((1, 1, 1, 0)) == "2G+3G+4G"
    assert b.top_tech((1, 1, 1, 0)) == "4G"
    assert b.top_tech((0, 0, 0, 0)) == "Không có cờ"


def test_build_end_to_end():
    n = 8
    raw = pd.DataFrame(
        {
            "ID": range(2 * n + 1),
            "SITE_NAME": [f"LDG{i}" for i in range(n)] + [f"BTN{i}" for i in range(n)] + ["G0"],
            "OPERATOR": ["Viettel"] * (2 * n) + ["Gtel Mobile"],
            "LONGITUDE": [108.0 + 0.01 * i for i in range(n)] + [108.5 + 0.01 * i for i in range(n)] + [108.0],
            "LATITUDE": [11.6] * n + [10.9] * n + [11.6],
            "NOTE": ["MACRO"] + [None] * (2 * n),
        }
    )
    df = b.build(raw)
    assert set(df["operator"]) == {"Viettel", "Gtel"}
    assert df.loc[df.site_name == "LDG0", "province_old"].iloc[0] == "Lâm Đồng"
    assert df.loc[df.site_name == "BTN0", "province_old"].iloc[0] == "Bình Thuận"
    # trạm Gtel nằm cùng chỗ với LDG0 → dùng chung vị trí; LDG3 thì không
    assert df.loc[df.site_name == "LDG0", "colocated"].iloc[0]
    assert not df.loc[df.site_name == "LDG3", "colocated"].iloc[0]
    assert len(b.to_records(df)) == 2 * n + 1


def test_records_are_valid_json():
    import json

    raw = pd.DataFrame({"ID": [1], "SITE_NAME": ["A"], "OPERATOR": ["Viettel"], "LONGITUDE": [108.0], "LATITUDE": [11.6]})
    json.dumps(b.to_records(b.build(raw)), allow_nan=False)  # không được có NaN
