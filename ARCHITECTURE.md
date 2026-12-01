
# Kiến trúc TWIST FACTORY

Ứng dụng dùng React, TypeScript và Vite cho giao diện. Node.js phục vụ giao diện và API cục bộ trên 127.0.0.1:4177. Hàng đợi chạy một tác vụ; trạng thái lưu trong JSON qua tệp tạm và đổi tên. Trình dựng dùng Chrome hoặc Edge, Remotion và FFmpeg đi kèm.

```text
Auto / Từ ý tưởng → Ollama (schema & sửa có giới hạn) ┐
Nhập văn bản / JSON / Kịch bản mẫu                  ├→ Kiểm tra Story
                                                    └→ Kế hoạch cảnh
  → TTS hoặc WAV nhập → Đo timeline → Trộn âm → Cue phụ đề
  → Remotion SVG → FFmpeg H.264/AAC → Đọc và lấy mẫu → Gói phim
```

- `src/schema.ts` kiểm tra danh tính nhân vật, góc máy, đạo cụ, ánh sáng, âm thanh, nhịp truyện và tham chiếu manh mối.
- `src/story.ts` nối Ollama và nhập trực tiếp. Mỗi lần gọi Ollama chỉ gửi schema, tham số phim và một số tóm tắt gần đây. Tối đa ba kết quả cho mỗi tập. Nhập từ AI ngoài được chuẩn hoá trước khi kiểm tra schema: bóc BOM/khối markdown/`{story:...}`, sửa tên enum tiếng Việt, slug hoá mã cảnh, kẹp số vào giới hạn, tách cảnh dài, gộp khi vượt 12 cảnh, trỏ lại twist/manh mối theo mã cảnh mới; lỗi còn lại được dịch thành câu tiếng Việt chỉ đúng cảnh và đúng trường.
- `src/camera.ts` tính zoom/dịch chuyển camera (tách từ `remotion.tsx` để test được việc góc cận có cắt chữ không).
- `src/render.ts` dựng MP4. Số luồng dựng theo CPU qua `renderConcurrency()` (mặc định 2–8, ép bằng `TWIST_CONCURRENCY`); trích khung đại diện chạy song song tối đa 4 khung cùng lúc.
- `src/assets.ts`, `src/art.tsx`, `src/remotion.tsx` lưu rig, phối màu, môi trường nhiều lớp và chuyển động theo khung. Hai phim mẫu là dữ liệu trong `src/examples.ts`.
- `src/voice.ts` dùng hợp đồng provider trả WAV. `src/piper-local.ts` kết nối Piper chạy cục bộ và tái sử dụng tiến trình qua các câu. `src/audio.ts` đo WAV, ghép nhạc và hiệu ứng, giảm nền khi thoại, đồng bộ các khoảng dừng và sinh SRT ở 30 fps.
- `src/queue.ts` giữ công đoạn đã lưu trong `data/checkpoints`, WAV cache trong `data/audio-cache`, kết quả biên kịch trong `data/ai-cache`. Khi sửa lời kể hoặc giọng, Studio tạo thư mục phiên bản mới và dùng lại WAV chưa đổi.
- `src/render.ts` mã hóa, đo luồng và trích khung đại diện. Báo cáo chia kiểm tra đo được với các mục cần người xem.
- `src/server.ts` chỉ nhận host loopback, kiểm tra nguồn ghi, áp danh sách tệp hợp lệ và phát MP4 theo byte-range. JSON kịch bản không thực thi mã.
- Bản sao lưu cục bộ giữ phim do hàng đợi tạo, checkpoint và WAV nhập. Khôi phục chỉ bổ sung những tập chưa có, giữ cài đặt của studio hiện tại.
