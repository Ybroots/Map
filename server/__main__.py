import argparse

import uvicorn

from .app import create_app
from .config import Settings


def main():
    ap = argparse.ArgumentParser(description="Máy chủ bản đồ trạm sóng")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    a = ap.parse_args()
    app = create_app(Settings.from_env())
    st = app.state.settings
    n = app.state.con.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if n == 0:
        print("Chưa có tài khoản quản trị. Đặt ADMIN_PASSWORD trong .env rồi chạy lại, hoặc: python -m server.cli create-user")
    print(f"Bản đồ: http://{a.host}:{a.port}   Quản trị: http://{a.host}:{a.port}/admin   AI: {'bật' if st.gemini_key else 'tắt (chưa có GEMINI_API_KEY)'}")
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
