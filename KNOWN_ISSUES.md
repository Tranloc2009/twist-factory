
# Giới hạn đang mở

- **Ollama thật.** Máy nghiệm thu không có Ollama hoặc model đã cài. Đã kiểm tra cổng tích hợp bằng dịch vụ thử cục bộ, gồm xác minh model, dữ liệu sai schema, yêu cầu sửa có giới hạn, cache và batch 3. Chất lượng kịch bản tự sinh và tốc độ trên model thật cần được đo khi cài một model.
- **Giọng đọc.** Các bản mẫu gốc dùng eSpeak NG. Tập dựng lại dùng giọng Piper VAIS-1000 có nhịp kể theo cảnh. Model có một người đọc với ba nhịp đọc. Tùy chọn WAV nhập theo cảnh dùng được cho bản thu do người dùng cung cấp. Phát âm tên riêng và độ biểu cảm vẫn cần nghe lại.
- **Hình ảnh.** Nhân vật SVG là rig gọn, chủ yếu nhìn trước. Mở cửa, gõ cửa và cầm điện thoại có minh họa chuyển động. Các hành động nhặt vật, đi, chạy và ngã dùng chuyển động định sẵn, hình dáng và tiếp xúc còn đơn giản. Bốn phong cách dùng bảng màu riêng trên cùng rig. Góc qua vai, nhìn theo mắt và đổi nét là mô phỏng 2D. Ảnh nền nhập áp dụng chung cho cả tập.
- **Phụ đề.** SRT và chữ trên video dùng thời điểm WAV theo câu. Karaoke tô từ theo tỷ lệ thời gian, không có timestamp theo âm vị. Bản MP4 luôn có chữ ghi trên hình. Có SRT riêng để chỉnh khi đăng. Độ dài phim có thể tăng theo thời lượng đọc.
- **Kiểm tra nội dung.** Điểm là heuristic cấu trúc. Kiểm tra logic của cú twist, tính tự nhiên của lời kể, bố cục và quyết định đăng phim vẫn cần người duyệt. Không có trình chấm mỹ thuật hoặc dự đoán lượt xem. Phát hiện khung đen và chuyển động dùng 4 mẫu/giây.
- **Hiệu năng.** Đã đo trên Windows Core i3-1115G4 và RAM 8 GB có Intel UHD. Chưa có số đo trên i5-12400F / RTX 3050 hoặc đối chiếu với GPU tăng tốc. Studio giới hạn một phim, dùng hai luồng dựng khung.
- **Khôi phục.** Tạm dừng có hiệu lực ở checkpoint kế tiếp. Nếu tắt khi đang dựng, công đoạn dựng đang dở bắt đầu lại, WAV và storyboard đã lưu vẫn được dùng. Bản sao lưu bổ sung các tập còn thiếu, giữ thư mục và cài đặt của bản Studio nhận.
