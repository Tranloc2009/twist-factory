
# TWIST FACTORY

Studio Windows để tạo phim hoạt hình ngắn dọc từ kịch bản hoặc ý tưởng. Studio dựng tại máy, lồng tiếng tiếng Việt hoặc tiếng Anh, trộn nhạc và hiệu ứng, ghi phụ đề trực tiếp lên hình và xuất gói phim. Chế độ **Nhập kịch bản** và các phim mẫu có thể chạy ngoại tuyến sau khi cài đặt.

## Mở và tạo phim

1. Trên Windows x64 có Chrome hoặc Edge, chạy **Setup-Studio.cmd** nếu mới giải nén. Lần này cần mạng. Nếu chưa có Node.js kèm npm, trình cài đặt dùng bản Node.js di động trong chính thư mục dự án.
2. Chạy **Start-Studio.cmd**. Studio mở tại [127.0.0.1:4177](http://127.0.0.1:4177).
3. Trong **Cài đặt**, kiểm tra bộ dựng, chọn ngôn ngữ và thư mục phim. Có thể mở **Thư viện** để dựng thử một phim mẫu.
4. Vào **Tạo phim → Nhập kịch bản**. Dán kịch bản và bấm **Bắt đầu sản xuất**. Có thể bật bản xem trước 540 × 960 trong **Cài đặt nâng cao**.
5. Sang **Phim của tôi**, xem, duyệt và xuất MP4. Khi cần tắt Studio, chạy **Stop-Studio.cmd**. Studio dùng checkpoint đã lưu khi mở lại.

## Kịch bản và tài nguyên

Đối với kịch bản văn bản, tách cảnh bằng dòng trống. Một dòng `Tên nhân vật: câu thoại` gắn lời thoại cho nhân vật đó. Ví dụ:

```text
Tiêu đề: Chiếc chìa khóa đổi màu

Cảnh 1 — Nhà kho
Một chiếc chìa khóa trên bàn vừa đổi màu.
Vy: Chiếc này lúc nãy còn bằng bạc mà.

Cảnh 2 — Văn phòng
Vy mở cửa. Trong phòng, chiếc đồng hồ đang chạy ngược.
Vy: Ai đã chỉnh lại giờ?
```

Đối với kịch bản JSON, dùng **Sao chép prompt mẫu** để lấy schema và hướng dẫn tạo phân cảnh. Storyboard mẫu đầy đủ nằm trong `src/examples.ts` và `outputs/episode-0001/storyboard.json`. Khi muốn nhập lại bản xuất, dùng object `story` bên trong `storyboard.json`. Với văn bản tự do, Studio suy bối cảnh, diễn viên và góc máy qua heuristics đơn giản. JSON cho phép chỉ định chi tiết hơn.

Nhập từ AI ngoài (AI Studio, ChatGPT, Claude...) cũng dùng **Nhập kịch bản → JSON**. Studio tự xử lý các kiểu JSON AI hay trả: bọc trong khối \`\`\`json, kèm chữ giải thích, có ký tự BOM, lồng trong object `story`, thừa trường, tên bối cảnh/góc máy viết bằng tiếng Việt hoặc sai chính tả nhẹ, mã cảnh có dấu cách/chữ hoa, số vượt giới hạn (tự kẹp lại), cảnh quá dài (tự tách thành nhiều cảnh, twist vẫn trỏ đúng). Khi vẫn sai, Studio báo đúng cảnh và đúng trường bằng tiếng Việt.

- **Ảnh nền** nhận PNG hoặc SVG tĩnh tối đa 768 KB trong **Cài đặt nâng cao**. Ảnh được dùng làm lớp nền chung cho phim.
- **Giọng thu sẵn** nhận WAV PCM 16-bit, mono hoặc stereo, 8–96 kHz, tối đa 35 giây cho một cảnh. Dán lời kể tương ứng trong kịch bản để tạo phụ đề. Kịch bản văn bản dùng mã `scene-1`, `scene-2`…
- **Sửa phim** trong cửa sổ xem lại. Có thể đổi lời thoại, giọng kể, bối cảnh, góc máy, chuyển động và biểu cảm. Mỗi lần dựng tạo một thư mục mới.
- **Sao lưu** trong **Cài đặt**. Bản sao có phim do hàng đợi tạo, ảnh nền, WAV nhập và checkpoint. Giữ một bản của thư mục con trong `data/backups`. Chép bản đó vào cùng vị trí của Studio mới rồi chọn **Khôi phục tập còn thiếu**.

## AI biên kịch và giọng đọc

Để bật **Tự động** và **Từ ý tưởng**, cài [Ollama cho Windows](https://docs.ollama.com/windows), dùng model local nhỏ đã tải và nhập chính xác tên model trong **Cài đặt → Lưu và kiểm tra model**. Studio gọi Ollama trên cổng loopback 11434, kiểm tra phản hồi thật rồi mới mở hai chế độ này. Cài model là bước riêng. Không có model được tải tự động. [Ollama Structured Outputs](https://docs.ollama.com/capabilities/structured-outputs)

Giọng Việt mặc định là **Microsoft Edge TTS** (giọng Neural NamMinh cho giọng kể/trầm, HoaiMy cho giọng sáng), không cần khóa API nhưng cần mạng. Nếu mất mạng, Studio tự dùng Piper rồi eSpeak cho câu đó, và không ghi cache hỏng. Ba lựa chọn giọng vẫn là ba hồ sơ narrator/bright/low như trước. Ép một giọng bằng `TWIST_VOICE_PROVIDER=edge/piper/espeak`, tắt Edge bằng `TWIST_EDGE_DISABLED=1`, đổi giọng Edge bằng `TWIST_EDGE_VOICE` (chung) hoặc `TWIST_EDGE_VOICE_NARRATOR` / `TWIST_EDGE_VOICE_BRIGHT` / `TWIST_EDGE_VOICE_LOW` (chỉ nhận tên dạng `vi-VN-…Neural`).

Để dùng giọng tiếng Việt Piper VAIS-1000, chạy `Setup-Voice.cmd` một lần rồi mở lại Studio. Bộ cài tải tệp model 63 MB cùng các thư viện, đọc thử một câu và dùng Piper làm giọng Việt dự phòng khi Edge không dùng được. Khi dựng, Studio điều chỉnh tốc độ theo cảnh, giữ khoảng lặng trước câu thoại và tính lại thời điểm phụ đề theo âm thanh. Ba lựa chọn giọng là ba nhịp đọc trên cùng người đọc của model. [Thẻ model VAIS-1000](https://huggingface.co/rhasspy/piper-voices/blob/main/vi/vi_VN/vais1000/medium/MODEL_CARD)

eSpeak NG cung cấp giọng cơ bản khi chưa cài bộ Piper và cho tiếng Anh. Nếu đã có một bộ Piper CLI riêng, có thể chọn đường dẫn tệp chạy và model qua `TWIST_PIPER_EXE` và `TWIST_PIPER_VI_MODEL`. Đặt tệp `.onnx.json` bên cạnh model. [eSpeak NG](https://github.com/espeak-ng/espeak-ng) · [Thông tin giấy phép giọng Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md)

## Đầu ra và kiểm tra

Bản Full HD có `final.mp4` và `preview.mp4`. Chế độ chỉ xem trước có `preview.mp4`. Cả hai có thumbnail, SRT, kịch bản, storyboard, metadata, giấy phép tài nguyên, báo cáo kỹ thuật và khung đại diện. Bản chính dùng H.264 / AAC, 1080 × 1920, 30 fps. Giữ cả thư mục tập nếu muốn lưu dự án kèm video.

Nếu lấy mã nguồn từ GitHub, dựng các tập mẫu trong **Thư viện**. Khi Piper đã sẵn sàng, chọn **Tin nhắn từ ngày mai** để dựng kịch bản đã chỉnh nhịp kể.

| Tập | Thời lượng | Bản xuất | Thời gian dựng đo được |
| --- | ---: | --- | ---: |
| Tin nhắn từ ngày mai | 49,97 giây | 1080 × 1920 | 221,1 giây |
| Phòng chờ chuyến số không | 32,07 giây | 540 × 960 | 107,7 giây |

Các số liệu đo trên máy Windows của phiên làm việc, Core i3-1115G4, RAM 8 GB, Intel UHD. Thời gian dựng gồm kết xuất hình và ghép âm thanh. Tập Full HD tính cả chuyển mã bản xem trước. Xem `quality-report.json` của từng tập và [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## Dành cho người phát triển

Node.js 24, npm, Chrome hoặc Edge. Các lệnh dự án gồm `npm ci`, `npm run build`, `npm test`, `npm run start` và `npm run studio` để mở Remotion Studio. `npm run sample -- --first --replace` và `npm run sample -- --second --replace` là lệnh dựng lại hai mẫu tại thư mục chuẩn. Dựng phiên bản mới trong giao diện để giữ tệp đã xuất. Số luồng dựng khung theo số nhân CPU (tối thiểu 2, tối đa 8); đặt `TWIST_CONCURRENCY` (1–16) để ép giá trị khác. [Tài liệu bộ dựng Remotion](https://www.remotion.dev/docs/renderer/render-media) · [Điều khoản Remotion](https://www.remotion.dev/assets/files/terms-09260d053887b78e84872e1729ef4b6f.pdf) · [FFmpeg](https://ffmpeg.org/legal.html)

Cổng mặc định 4177. Tệp nhật ký nằm trong `data/studio.log` và `data/studio-error.log`. Gói mã nguồn giữ phiên bản thư viện trong `package-lock.json`. Dữ liệu người dùng, thông tin launcher và thư viện cài trên máy nằm ngoài Git.
