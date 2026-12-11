import argparse
import getpass
import time

from . import db as dbm
from . import sites as S
from .config import Settings
from .security import hash_pw


def main():
    ap = argparse.ArgumentParser(prog="python -m server.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    cu = sub.add_parser("create-user", help="Tạo tài khoản")
    cu.add_argument("username")
    cu.add_argument("--role", choices=["admin", "editor"], default="admin")
    pw = sub.add_parser("set-password", help="Đặt lại mật khẩu")
    pw.add_argument("username")
    im = sub.add_parser("import-json", help="Nạp lại dữ liệu trạm từ JSON do pipeline tạo (xóa dữ liệu hiện có)")
    im.add_argument("path")
    a = ap.parse_args()
    st = Settings.from_env()
    con = dbm.connect(st.db_path)
    dbm.init(con)
    if a.cmd == "create-user":
        p = getpass.getpass("Mật khẩu (ít nhất 8 ký tự): ")
        if len(p) < 8:
            raise SystemExit("Mật khẩu quá ngắn")
        con.execute("INSERT INTO users(username,pw,role,created_at) VALUES(?,?,?,?)", (a.username, hash_pw(p), a.role, time.time()))
        con.commit()
        print("Đã tạo", a.username)
    elif a.cmd == "set-password":
        p = getpass.getpass("Mật khẩu mới: ")
        if len(p) < 8:
            raise SystemExit("Mật khẩu quá ngắn")
        con.execute("UPDATE users SET pw=? WHERE username=?", (hash_pw(p), a.username))
        con.commit()
        print("Đã đổi mật khẩu", a.username)
    else:
        print("Đã nạp", S.seed_from_json(con, a.path, replace=True), "trạm")


if __name__ == "__main__":
    main()
