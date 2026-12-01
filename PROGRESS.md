
# Tiến độ triển khai

**Giai đoạn hiện tại** — Nghiệm thu pipeline địa phương và hai phim đầu ra. Các hạng mục phụ thuộc model hoặc đánh giá nghệ thuật được liệt kê trong `KNOWN_ISSUES.md`.

| Giai đoạn | Kết quả |
| --- | --- |
| A — Nền tảng | Remotion dựng MP4 từ SVG theo khung. Build React/Vite chạy. |
| B — Chuyển động | 6 kiểu nhân vật, 12 bối cảnh, động tác theo dữ liệu, máy quay, hiệu ứng và đạo cụ dùng chung. |
| C — Phim hoàn chỉnh | Hai gói phim H.264/AAC, TTS tiếng Việt, SRT, thumbnail, nguồn tài nguyên và báo cáo. |
| D — Tự động hóa | Nhập văn bản và JSON, hàng đợi tuần tự, checkpoint, cache WAV, giới hạn sửa cho Ollama. Kiểm tra Ollama qua fixture cục bộ. |
| E — Studio | Giao diện tiếng Việt, lựa chọn bằng bàn phím và chuột, màn xem phim, thư viện, cài đặt, launcher Windows. |
| F — QA | Kiểm tra khung đại diện, phụ đề và luồng âm. Thử đóng rồi mở lại khi đang render, phát byte-range, duyệt, sao lưu và phục hồi. |
| G — Nâng cấp import & tốc độ (2026-12-01, chưa push) | Sửa `package-lock.json` lệch (`npm ci` chạy được). Import từ AI ngoài chịu được BOM, khối markdown, chữ giải thích, `{story:...}`, mảng cảnh, trường thừa, enum tiếng Việt, mã cảnh có dấu cách, số vượt giới hạn, cảnh dài tự tách, gộp >12 cảnh không mất nội dung; lỗi báo đúng cảnh/trường bằng tiếng Việt. Số luồng dựng theo CPU (2–8, `TWIST_CONCURRENCY` để ép). Trích khung đại diện song song. Camera tách ra `src/camera.ts` và có test giữ đạo cụ có chữ trong khung. Không đổi phần AI, schema, 2 phim mẫu hay định dạng đầu ra. |

**Đo sau nâng cấp (máy Linux kiểm thử, 4 nhân)** — `npm ci` pass (264 gói). `npm test` 14/14 pass (5 test cũ + 9 test mới). `npm run build` pass. `sample --first --audio-only` ra phim 49,97 giây / 17 WAV như trước. Kiểm tra tích hợp: JSON lộn xộn kiểu AI ngoài (BOM + markdown + `{story}` + enum tiếng Việt + mã cảnh có dấu) nhập xong dựng audio được 6 cảnh / 61,9 giây / 17 WAV. Dựng MP4 trọn gói chưa đo được trên máy này vì thiếu Chrome/Edge (giới hạn môi trường, không phải lỗi code); tốc độ dựng thực tế cần đo lại trên máy Windows của người dùng.

**Quyết định kỹ thuật** — SVG có rig 2D chạy theo khung. Lưu trạng thái trong JSON ghi theo cơ chế tệp tạm. TTS tiếng Việt offline bằng eSpeak NG, Ollama chỉ chạy theo yêu cầu và không tải model trong phiên nghiệm thu.

**Lỗi đã sửa** — Bộ FFmpeg đi kèm thiếu một số bộ lọc, vì vậy QA lấy mẫu bằng scale, tốc độ đầu ra và image2pipe. Góc cận ban đầu cắt chữ trên điện thoại. Máy quay hiện căn theo vùng chứa nhân vật và đạo cụ có chữ.

**Đo trên máy thử** — Tập 1: 49,966667 giây, thời gian dựng 221,131 giây, 6 cảnh, 17 đoạn WAV, 18 cue phụ đề. Tập 2: 32,066667 giây, thời gian dựng 107,726 giây, 5 cảnh, 11 đoạn WAV, 11 cue phụ đề. Không phát hiện mẫu đen trong 201 và 130 mẫu kiểm tra tương ứng.

**Còn kiểm thử khi có môi trường** — Chạy Auto/Từ ý tưởng với một model Ollama thật, thử giọng neural có giấy phép phù hợp, đo trên cấu hình i5-12400F / RTX 3050.

**Kiểm tra tích hợp** — Tạo tập từ JSON với ảnh SVG được nạp, dừng máy chủ khi đang dựng, mở lại và hoàn tất phim 5,2 giây mà không tạo lại WAV. Thử HTTP Range 206, duyệt, sửa phiên bản, hủy batch ba tác vụ và khôi phục phim sang kho trống. Mã SVG chủ động bị từ chối. Đã mở trình phát và kiểm tra khung hình tiếng Việt trong trình duyệt. Bản xem trước của tập Full HD cũng được đọc lại ở 540 × 960, 30 fps, H.264/AAC.

**Cập nhật giọng kể** — Đã xác minh bộ cài Piper đọc tiếng Việt trên Windows. Cảnh mở đọc gọn, cảnh tiết lộ có khoảng dừng dài hơn và câu kết giảm nhẹ âm lượng. Bản dựng mới của *Tin nhắn từ ngày mai* dài 49,50 giây, 1080 × 1920, 30 fps. Qua kiểm tra kỹ thuật với 20 lời đọc, 20 đoạn phụ đề và đỉnh âm sau mã hóa −3,56 dBFS. Gói phim lưu model đã dùng để lồng tiếng.
