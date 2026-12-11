# Bản đồ trạm BTS Lâm Đồng

Hệ thống bản đồ hiển thị trạm BTS của các nhà mạng (Viettel, VinaPhone, MobiFone, Vietnamobile, Gtel) trên địa bàn tỉnh Lâm Đồng sau sáp nhập. Điểm trên bản đồ được lọc và tô màu theo danh mục.

Gồm ba phần:

1. **Pipeline dữ liệu** (`pipeline/build_data.py`): đọc tệp Excel `DATA_SITE`, làm sạch, phân loại, xuất `sites.json` và một tệp Excel tổng hợp.
2. **Máy chủ** (`server/`, FastAPI + SQLite): lưu dữ liệu trạm, API công khai cho bản đồ, trang quản trị `/admin`, đăng nhập phân quyền, tích hợp Gemini.
3. **Ứng dụng web** (`web/`, HTML/JS thuần + Leaflet): bản đồ, hướng dẫn sử dụng, xem VR 360, hỏi AI.

## Chạy nhanh

> Repo này không kèm dữ liệu trạm. Đặt tệp Excel `DATA_SITE_*.xlsx` vào `data/raw/` rồi chạy `make data INPUT=data/raw/<tên tệp>.xlsx`.

```bash
pip install -r requirements.txt
cp .env.example .env              # điền ADMIN_PASSWORD (và GEMINI_API_KEY nếu dùng AI)
make data                         # tạo web/data/sites.json từ Excel
make serve PORT=8080              # http://localhost:8080  (quản trị: /admin)
```

Lần chạy đầu, máy chủ nạp `web/data/sites.json` vào cơ sở dữ liệu `data/app.db` và tạo tài khoản quản trị từ `ADMIN_USER` / `ADMIN_PASSWORD`. Sau đó dữ liệu sống trong `data/app.db`; `sites.json` chỉ dùng để nạp lần đầu hoặc nạp lại bằng `python -m server.cli import-json web/data/sites.json` (xóa dữ liệu hiện có). Có thể bỏ `ADMIN_PASSWORD` khỏi `.env` sau khi đã đăng nhập được.

`make static` vẫn chạy bản đồ chỉ đọc bằng `http.server` (không có quản trị, VR 360 và AI).

## Quản trị (`/admin`)

- **Vai trò**: quản trị viên sửa mọi thứ; biên tập viên chỉ sửa các trường được bật "Biên tập viên sửa" (mặc định VR 360, ghi chú, dùng chung).
- **Trạm**: tìm, lọc, sắp xếp theo cột, thêm, sửa, xóa, ẩn khỏi bản đồ. Tích chọn nhiều trạm để đặt hàng loạt hiển thị, tỉnh cũ, loại trạm, ghi chú, dùng chung hoặc VR 360 (tối đa 500 trạm một lần). Khi sửa trạm, kéo ghim trên bản đồ nhỏ để đặt lại tọa độ. Công nghệ, nhóm độ cao và "dùng chung vị trí" được tính lại khi sửa.
- **VR 360**: trường `vr360` là đường link `http(s)`. Nhập từng trạm hoặc dán hàng loạt ở tab "Nhập VR 360" (mỗi dòng `mã trạm, link`). Trạm có VR 360 hiện huy hiệu mắt trên bản đồ và nút "Xem VR 360" mở khung nhúng. Nếu trang VR chặn nhúng khung, dùng liên kết "Mở tab mới" trong cửa sổ đó.
- **Trường dữ liệu**: bật/tắt công khai từng trường (trường ẩn không có trong API công khai, popup, bộ lọc), đổi nhãn, thêm hoặc xóa trường bổ sung. Trường gốc chỉ ẩn được, không xóa.
- **Tài khoản** và **nhật ký** thao tác (ai sửa gì, lúc nào) chỉ dành cho quản trị viên.

## Tích hợp Gemini

Cài khóa ở trang quản trị: **/admin → tab "AI (Gemini)"** (chỉ quản trị viên). Dán khóa, chọn mô hình, bấm "Kiểm tra kết nối" để thử trước khi "Lưu". Khóa lưu trong `data/app.db`, không hiển thị lại và không gửi xuống trình duyệt người xem; nhật ký chỉ ghi 4 ký tự đầu và cuối. Cách khác là đặt `GEMINI_API_KEY` trong `.env` (khóa lưu trong trang quản trị được ưu tiên). Khi có khóa, hiện nút "Hỏi AI":

- **Hỏi đáp và lọc bản đồ**: Gemini chỉ chuyển câu hỏi thành bộ lọc có kiểm tra; máy chủ tự đếm trên dữ liệu công khai rồi Gemini diễn đạt kết quả, nên số liệu không bị bịa. Kết quả lọc được áp lên bản đồ.
- **Tóm tắt** một trạm (trong popup) hoặc một khu vực (trong "Quanh bạn"). Chỉ số liệu tổng hợp được gửi cho Gemini; vị trí của bạn không bao giờ được gửi.
- Giới hạn 20 câu hỏi mỗi phút cho mỗi địa chỉ IP. Mô hình mặc định là `gemini-3.5-flash`; đổi ở tab "AI (Gemini)" hoặc bằng `GEMINI_MODEL`. Với Gemini 3 trở lên, máy chủ đặt mức suy luận thấp để trả lời nhanh.

## Điểm cuối API

Công khai: `GET /api/sites`, `GET /api/config`, `POST /api/ai/ask`, `POST /api/ai/summary`. Quản trị (cần đăng nhập, gửi kèm header `x-requested-with: fetch`): `/api/auth/*`, `/api/admin/sites`, `/api/admin/vr360/import`, `/api/admin/fields`, `/api/admin/ai` (+ `/test`), `/api/admin/users`, `/api/admin/audit`, `/api/admin/stats`, `/api/admin/export.csv`. Tài liệu tương tác tại `/api/docs`.

Khi chạy bằng máy chủ này, `/data/*` bị chặn để tệp `sites.json` gốc không lộ các trường đã ẩn.

## Bảo mật khi triển khai

Mặc định máy chủ chỉ nghe `127.0.0.1`. Nếu mở cho mạng nội bộ (`--host 0.0.0.0`) hoặc internet, hãy đặt sau HTTPS (nginx, Caddy…) và đặt `COOKIE_SECURE=1`. Mật khẩu băm bằng scrypt, đăng nhập sai 5 lần bị khóa 5 phút, phiên hết hạn sau 12 giờ.

## Cập nhật dữ liệu

Có tệp Excel mới cùng cấu trúc cột:

```bash
make data INPUT=data/raw/DATA_SITE_moi.xlsx
```

Cột pipeline đọc: `ID, SITE_NAME, OPERATOR, LONGITUDE, LATITUDE, PRECINCT, STREET, IS_2G, IS_3G, IS_4G, IS_5G, HEIGHT, NOTE, TYPE, SHARING_OPERATOR`. Các cột khác bị bỏ qua.

## Giao diện

Bản đồ tràn màn hình với bảng điều khiển nổi (trên điện thoại là bảng trượt từ đáy). Thanh "Tô màu theo" ở phía trên bản đồ đổi cách tô điểm theo danh mục; màu rực chỉ dành cho dữ liệu (nhà mạng, loại trạm…), phần giao diện giữ tông xanh dầu trung tính. Họ chữ Be Vietnam Pro (giấy phép OFL) được đặt sẵn trong `web/vendor/fonts/`, không cần internet để tải font.

Logo các nhà mạng nằm trong `web/img/logos/` (đã cắt viền trắng); chúng thuộc về chủ sở hữu thương hiệu và chỉ dùng để nhận diện nhà mạng trên bản đồ. Muốn đổi logo, thay tệp cùng tên (viettel, vinaphone, mobifone, vietnamobile, gtel).

## Hướng dẫn sử dụng trên bản đồ

Lần đầu mở trang có hướng dẫn từng bước dạng làm nổi bật; bấm nút `?` ở đầu bảng điều khiển để xem lại.

- **Gom nhóm**: ở mức zoom xa, trạm gom thành vòng tròn có số trạm và tỷ lệ màu; bấm vào để phóng to.
- **Tìm kiếm**: gõ không dấu cũng được (`gia hiep`), có gợi ý xã, phường và trạm; phím `/` nhảy vào ô tìm, `Enter` xem toàn bộ kết quả.
- **Lọc**: nhà mạng và VR 360 ở ngoài, các nhóm còn lại nằm trong "Lọc thêm" (có số nhóm đang lọc). Biểu tượng `i` giải thích độ tin cậy của dữ liệu.
- **VR 360**: nút "Chỉ trạm có VR 360" lọc nhanh; trạm có VR hiện thêm nhãn `VR` trong danh sách "Gần nhất".
- **Quanh bạn**: nút "Tải danh sách … (CSV)" xuất các trạm trong bán kính kèm khoảng cách. Trên điện thoại, kéo thanh tay nắm của bảng để thu gọn, nửa màn hình hoặc gần đầy màn hình.
- **Chia sẻ**: bộ lọc, kiểu tô màu và vị trí xem được lưu vào địa chỉ trang; nút "Sao chép liên kết" gửi đúng góc nhìn cho đồng nghiệp. Vị trí của bạn không nằm trong liên kết.

## Tìm trạm quanh vị trí của bạn

Khung "Quanh bạn" ở đầu bảng điều khiển (trên điện thoại có thêm nút định vị tròn luôn hiện):

- **Định vị tôi**: dùng định vị của trình duyệt (trình duyệt sẽ hỏi quyền). Máy tính thường định vị theo Wi-Fi/IP nên có thể lệch vài trăm mét đến vài km; điện thoại có GPS chính xác hơn.
- **Chọn trên bản đồ**: bấm một điểm bất kỳ; dùng khi không định vị được hoặc muốn xem một nơi khác.
- Chọn bán kính 1–20 km (mặc định 5 km). Kết quả: số trạm, thống kê theo nhà mạng và loại trạm, 8 trạm gần nhất (bấm để xem chi tiết). Số đếm theo bộ lọc đang chọn.

Vị trí chỉ được xử lý trong trình duyệt, không gửi đi đâu. Định vị yêu cầu mở trang qua `localhost` hoặc HTTPS. Mỗi dòng dữ liệu là một trạm của một nhà mạng, nên một cột dùng chung bởi 3 nhà mạng được đếm là 3 trạm.

## Các danh mục trên bản đồ

| Danh mục | Cách xác định |
|---|---|
| Nhà mạng | Cột `OPERATOR`; "Gtel Mobile" gộp vào Gtel |
| Tỉnh cũ | Suy ra từ vị trí: 7 trạm Viettel gần nhất có mã bắt đầu `LDG` (Lâm Đồng), `BTN` (Bình Thuận), `DCN` (Đắk Nông) |
| Loại trạm | Từ cột `NOTE`: Macro, RRU/CRAN/Remote, Small cell/Femto, In-building, Khác; ghi chú trống là "Chưa phân loại" |
| Công nghệ cao nhất | Từ cờ `IS_2G…IS_5G` |
| Nhóm độ cao cột | `HEIGHT`: dưới 12 m, 12–30 m, 30–45 m, từ 45 m trở lên, không có |
| Dùng chung vị trí | Có trạm nhà mạng khác trong bán kính 50 m |

Quy tắc làm sạch tọa độ: nếu kinh độ < 20 và vĩ độ > 100 thì coi là nhập ngược và đổi chỗ (190 trạm); tọa độ nằm ngoài khung 104–110°E, 8–13.5°N bị bỏ khỏi bản đồ (3 trạm).

## Hạn chế của dữ liệu nguồn

- **Cờ công nghệ chỉ đáng tin cho Lâm Đồng cũ.** Ở Bình Thuận cũ và Đắk Nông cũ, dữ liệu gốc thiếu hoặc ghi mặc định (Đắk Nông cũ gần như chỉ có 3G).
- **Loại trạm gần như chỉ có ở Bình Thuận cũ.** 3.305 trên 5.200 trạm (64%) để trống `NOTE`, tập trung ở Lâm Đồng cũ và Đắk Nông cũ, nên nằm trong nhóm "Chưa phân loại". Pipeline không đoán loại trạm.
- "Tỉnh cũ" là suy luận; trạm sát ranh giới có thể bị gán nhầm.
- Mỗi dòng là một trạm của một nhà mạng; một cột dùng chung bởi 3 nhà mạng xuất hiện 3 lần.

## Cấu trúc

```
├── data/raw/              tệp Excel nguồn; data/app.db là cơ sở dữ liệu (cả hai không lên GitHub)
├── pipeline/build_data.py Excel → sites.json
├── server/                FastAPI: app.py (API), sites.py (nghiệp vụ trạm), ai.py (Gemini),
│                          security.py, db.py, cli.py (tạo tài khoản, nạp dữ liệu)
├── tests/                 test_pipeline.py, test_server.py, test_ai.py   (make test)
├── web/
│   ├── index.html, admin.html
│   ├── css/app.css, css/admin.css
│   ├── js/app.js (bản đồ), markers.js (ký hiệu trạm), tour.js (hướng dẫn), admin.js
│   ├── data/sites.json    do pipeline tạo
│   └── vendor/            Leaflet, font
├── .env.example           mẫu cấu hình (sao chép thành .env)
└── Makefile, requirements.txt
```

## Triển khai

Chạy `python -m server --host 0.0.0.0 --port 8080` sau một reverse proxy HTTPS và đặt `COOKIE_SECURE=1`. Sao lưu `data/app.db` (SQLite, chế độ WAL: sao chép cả `app.db-wal` nếu máy chủ đang chạy, hoặc dùng `sqlite3 data/app.db ".backup bak.db"`). Thông tin hạ tầng mạng có thể nhạy cảm: chỉ mở cho người cần dùng.

## Hướng phát triển

- Thêm ranh giới xã/phường và thống kê theo từng xã.
- Cụm điểm (clustering) khi thu nhỏ bản đồ.
- Bổ sung nguồn ghi loại trạm cho Lâm Đồng cũ và Đắk Nông cũ, và cờ công nghệ cho hai vùng này.
- Đồng bộ dữ liệu tự động từ hệ thống quản lý hạ tầng thay cho tệp Excel.
