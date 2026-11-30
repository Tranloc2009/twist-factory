
# TWIST FACTORY

- Làm việc trong một pipeline dữ liệu dùng chung cho mọi phim. Giữ tác vụ dựng chạy tuần tự.
- Kiểm tra storyboard qua schema. Kịch bản chỉ được dùng dưới dạng dữ liệu.
- Dùng checkpoint, cache WAV và đầu ra theo tập. Dựng lại từ giao diện tạo phiên bản mới.
- Ưu tiên kiểm tra video, âm thanh, thời lượng và phụ đề trước khi thêm giao diện.
- Chạy `npm test` và `npm run build`. Khi thay đổi timeline, camera hoặc lồng tiếng, dựng ít nhất một video kiểm tra.
- Không tải model dung lượng lớn khi chưa kiểm tra dung lượng và có sự đồng ý. Luồng nhập kịch bản phải dùng được offline.
- Không lưu thông tin riêng, dữ liệu phim của người dùng hay khóa launcher vào Git. Máy chủ lắng nghe trên loopback.
