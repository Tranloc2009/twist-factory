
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

**Quyết định kỹ thuật** — SVG có rig 2D chạy theo khung. Lưu trạng thái trong JSON ghi theo cơ chế tệp tạm. TTS tiếng Việt offline bằng eSpeak NG, Ollama chỉ chạy theo yêu cầu và không tải model trong phiên nghiệm thu.

**Lỗi đã sửa** — Bộ FFmpeg đi kèm thiếu một số bộ lọc, vì vậy QA lấy mẫu bằng scale, tốc độ đầu ra và image2pipe. Góc cận ban đầu cắt chữ trên điện thoại. Máy quay hiện căn theo vùng chứa nhân vật và đạo cụ có chữ.

**Đo trên máy thử** — Tập 1: 49,966667 giây, thời gian dựng 221,131 giây, 6 cảnh, 17 đoạn WAV, 18 cue phụ đề. Tập 2: 32,066667 giây, thời gian dựng 107,726 giây, 5 cảnh, 11 đoạn WAV, 11 cue phụ đề. Không phát hiện mẫu đen trong 201 và 130 mẫu kiểm tra tương ứng.

**Còn kiểm thử khi có môi trường** — Chạy Auto/Từ ý tưởng với một model Ollama thật, thử giọng neural có giấy phép phù hợp, đo trên cấu hình i5-12400F / RTX 3050.

**Kiểm tra tích hợp** — Tạo tập từ JSON với ảnh SVG được nạp, dừng máy chủ khi đang dựng, mở lại và hoàn tất phim 5,2 giây mà không tạo lại WAV. Thử HTTP Range 206, duyệt, sửa phiên bản, hủy batch ba tác vụ và khôi phục phim sang kho trống. Mã SVG chủ động bị từ chối. Đã mở trình phát và kiểm tra khung hình tiếng Việt trong trình duyệt. Bản xem trước của tập Full HD cũng được đọc lại ở 540 × 960, 30 fps, H.264/AAC.

**Cập nhật giọng kể** — Đã xác minh bộ cài Piper đọc tiếng Việt trên Windows. Cảnh mở đọc gọn, cảnh tiết lộ có khoảng dừng dài hơn và câu kết giảm nhẹ âm lượng. Bản dựng mới của *Tin nhắn từ ngày mai* dài 49,50 giây, 1080 × 1920, 30 fps. Qua kiểm tra kỹ thuật với 20 lời đọc, 20 đoạn phụ đề và đỉnh âm sau mã hóa −3,56 dBFS. Gói phim lưu model đã dùng để lồng tiếng.
