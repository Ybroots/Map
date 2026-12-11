# Bản đồ trạm BTS Lâm Đồng

Hệ thống bản đồ hiển thị trạm BTS của các nhà mạng (Viettel, VinaPhone, MobiFone, Vietnamobile, Gtel) trên địa bàn tỉnh Lâm Đồng sau sáp nhập. Điểm trên bản đồ được lọc và tô màu theo danh mục.

Gồm hai phần:

1. **Pipeline dữ liệu** (`pipeline/build_data.py`, Python): đọc tệp Excel `DATA_SITE`, làm sạch, phân loại, xuất `sites.json` cho bản đồ và một tệp Excel tổng hợp.
2. **Ứng dụng web** (`web/`, HTML/JS thuần + Leaflet): bản đồ tương tác, không cần build, không cần Node.

## Chạy nhanh

> Repo này không kèm dữ liệu trạm. Đặt tệp Excel `DATA_SITE_*.xlsx` vào `data/raw/` rồi chạy `make data INPUT=data/raw/<tên tệp>.xlsx` trước khi `make serve`.

```bash
pip install -r requirements.txt   # pandas, numpy, openpyxl, pytest
make data                         # tạo web/data/sites.json và web/data/sites_clean.xlsx
make serve                        # mở http://localhost:8000
```

Phải mở qua máy chủ web (`make serve`), không mở trực tiếp `index.html` bằng đường dẫn tệp, vì trang tải `data/sites.json` bằng `fetch`. Cần có internet để hiện bản đồ nền (OpenStreetMap, Carto hoặc Esri); thư viện Leaflet đã nằm sẵn trong `web/vendor/`.

## Cập nhật dữ liệu

Có tệp Excel mới cùng cấu trúc cột:

```bash
make data INPUT=data/raw/DATA_SITE_moi.xlsx
```

Cột pipeline đọc: `ID, SITE_NAME, OPERATOR, LONGITUDE, LATITUDE, PRECINCT, STREET, IS_2G, IS_3G, IS_4G, IS_5G, HEIGHT, NOTE, TYPE, SHARING_OPERATOR`. Các cột khác bị bỏ qua.

## Giao diện

Bản đồ tràn màn hình với bảng điều khiển nổi (trên điện thoại là bảng trượt từ đáy). Thanh "Tô màu theo" ở phía trên bản đồ đổi cách tô điểm theo danh mục; màu rực chỉ dành cho dữ liệu (nhà mạng, loại trạm…), phần giao diện giữ tông xanh dầu trung tính. Họ chữ Be Vietnam Pro (giấy phép OFL) được đặt sẵn trong `web/vendor/fonts/`, không cần internet để tải font.

Logo các nhà mạng nằm trong `web/img/logos/` (đã cắt viền trắng); chúng thuộc về chủ sở hữu thương hiệu và chỉ dùng để nhận diện nhà mạng trên bản đồ. Muốn đổi logo, thay tệp cùng tên (viettel, vinaphone, mobifone, vietnamobile, gtel).

## Tìm trạm quanh vị trí của bạn

Khung "Quanh bạn" ở đầu bảng điều khiển (trên điện thoại có thêm nút định vị tròn luôn hiện):

- **Định vị tôi**: dùng định vị của trình duyệt (trình duyệt sẽ hỏi quyền). Máy tính thường định vị theo Wi-Fi/IP nên có thể lệch vài trăm mét đến vài km; điện thoại có GPS chính xác hơn.
- **Chọn điểm trên bản đồ** hoặc **nhập tọa độ** (ví dụ `11.94, 108.44`): dùng khi không định vị được hoặc muốn xem một nơi khác.
- Chọn bán kính 1–20 km (mặc định 5 km). Kết quả: số trạm, số vị trí cột xấp xỉ, thống kê theo nhà mạng và loại trạm, 8 trạm gần nhất (bấm để xem chi tiết).
- Tùy chọn "Chỉ tính các trạm đang lọc" để đếm theo bộ lọc hiện tại.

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
bts-map-lamdong/
├── data/raw/            tệp Excel nguồn
├── pipeline/build_data.py
├── tests/test_pipeline.py   make test
├── web/
│   ├── index.html, css/app.css, js/app.js
│   ├── data/            sites.json, sites_clean.xlsx (do pipeline tạo)
│   └── vendor/leaflet/  Leaflet 1.9.4
├── Makefile
└── requirements.txt
```

## Triển khai

`web/` là thư mục tĩnh: đưa nguyên thư mục lên bất kỳ máy chủ web nào (Nginx, IIS, GitHub Pages…). Dữ liệu trạm nằm trong `web/data/sites.json`, hãy cân nhắc quyền truy cập nếu thông tin hạ tầng là nội bộ.

## Hướng phát triển

- Thêm ranh giới xã/phường và thống kê theo từng xã.
- Cụm điểm (clustering) khi thu nhỏ bản đồ.
- Bổ sung nguồn ghi loại trạm cho Lâm Đồng cũ và Đắk Nông cũ, và cờ công nghệ cho hai vùng này.
- Đồng bộ dữ liệu tự động từ hệ thống quản lý hạ tầng thay cho tệp Excel.
