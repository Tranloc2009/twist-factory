# Acceptance test — 2 phim thật trên Windows (Phase J + Phase 19)

> **Trạng thái: CHƯA HOÀN THÀNH.** Bộ test này chỉ mới được *chuẩn bị*.
> Máy kiểm thử Linux không có Chrome/Edge nên chưa dựng được MP4 thật nào —
> chưa đo được thời gian dựng, chưa nghe được giọng, chưa xem được hình.
> Mọi ô số trong `docs/acceptance-results.md` đang để trống là có lý do:
> chỉ điền số đo thật trên máy Windows, không điền số ước lượng hay số cũ.
> Số đo cũ trên máy i3-1115G4 (221,1s / 107,7s) chỉ để tham khảo, không phải
> kết quả acceptance của máy i5-12400F này.

## 0. Điều kiện trước khi chạy

- [ ] Nhánh `offline-production-upgrade` đã được **push lên GitHub**
      (hiện tại nhánh vẫn chỉ nằm local — chưa push thì chưa làm được bước 1).
- [ ] Máy Windows: i5-12400F / RTX 3050 6GB / RAM 16GB, đã cài Chrome hoặc Edge.
- [ ] Đồng hồ Windows đúng giờ (Cài đặt → Time & language → Set time
      automatically bật). Sai giờ quá 5 phút thì giọng Edge TTS bị từ chối
      (401/403) và Studio tự rơi về Piper/eSpeak — ghi rõ vào kết quả nếu
      giọng nghe không phải Edge.
- [ ] Có mạng cho lần chạy đầu (tải Node portable nếu chưa có, npm ci,
      giọng Edge TTS). Sau đó dựng offline được, trừ giọng Edge.

## 1. Cài đặt + mở Studio

```cmd
git pull origin offline-production-upgrade
Setup-Studio.cmd
Start-Studio.cmd
```

- [ ] `Setup-Studio.cmd` chạy xong không lỗi, có dòng “Da thay trinh duyet
      de dung phim: Chrome/Edge.” (nếu báo chưa thấy trình duyệt thì cài
      Chrome rồi chạy lại).
- [ ] `Setup-Studio.cmd` không cảnh báo ổ đĩa dưới 10 GB trống.
- [ ] `Start-Studio.cmd` mở trình duyệt tại http://127.0.0.1:4177.
- [ ] Màn **Cài đặt** hiện: Bộ dựng “Sẵn sàng”, Lồng tiếng “Edge TTS ·
      Giọng Neural Việt”.
- [ ] File `data/studio.log` có dòng `Máy: 12 luồng CPU · RAM 16 GB ·
      dựng 8 khung song song · cache segment tối đa 2 GB · heap Node 4096 MB`.

## 2. Phim 1 — “Tin nhắn từ ngày mai” (bí ẩn học đường)

Kịch bản mẫu có sẵn trong **Thư viện → Phim mẫu**. Thông tin đã biết
trước (đo bằng audio-only trên máy test, không phải kết quả MP4):

| Mục | Giá trị biết trước |
| --- | --- |
| Thể loại / giọng | School Mystery / narrator (NamMinh) |
| Số cảnh / twist | 6 cảnh / 2 twist |
| Thời lượng kịch bản | 49,5 giây (tổng số giây trong kịch bản) |
| Audio đo được | 50,20 giây / 17 WAV / 18 cue phụ đề |
| Hồ sơ TikTok phù hợp | Discovery 30–60s |

Các bước:

1. **Thư viện → Phim mẫu → “Tin nhắn từ ngày mai” → Dựng bản xem trước**
   (540×960). Ghi thời gian dựng preview vào file kết quả.
2. Xem bản preview: nghe giọng, đọc phụ đề, xem thumbnail.
3. **Phim của tôi → mở phim → Dựng lại bản Full HD** (1080×1920, 30fps,
   chất lượng Chuẩn). Ghi thời gian dựng final vào file kết quả.
4. Mở `outputs/episode-0001/quality-report.json`, ghi `pass` và
   `renderSeconds` vào file kết quả.

Checklist phim 1 (đánh dấu sau khi xem/nghe thật):

- [ ] QC pass = true (mọi check bắt buộc đạt; cảnh báo thì ghi rõ).
- [ ] Thời lượng video đúng khoảng 50 giây (lệch dưới 0,5s so với audio).
- [ ] Độ phân giải 1080×1920, 30fps, H.264/AAC (đọc từ quality-report).
- [ ] Giọng NamMinh nghe tự nhiên, phát âm tên riêng (Minh, Lan) rõ,
      nhịp kể có nhanh/chậm theo cảnh (hook gọn, reveal lặng hơn).
- [ ] Phụ đề đúng giờ với lời nói, tối đa 2 dòng, không tràn vùng
      caption TikTok (bật overlay safe-zone ở màn xem lại để kiểm).
- [ ] Góc insert vào điện thoại ở cảnh 1 đúng vị trí (chữ trên điện thoại
      không bị cắt — lỗi này từng xảy ra ở bản cũ).
- [ ] Parallax mượt, phone glow đúng vị trí người cầm khi camera zoom.
- [ ] Nhân vật đi/chạy ở cảnh 2–3 có bám camera (không trôi khỏi khung).
- [ ] Thumbnail + cover.png + contact-sheet.png đủ khung, không khung đen.
- [ ] Caption + hashtag trong `tiktok-caption.txt` / `hashtags.txt` đọc
      hợp lý, không claim gì sai.

## 3. Phim 2 — “Phòng chờ chuyến số không” (tình cảm)

| Mục | Giá trị biết trước |
| --- | --- |
| Thể loại / giọng | Emotional Drama / bright (HoaiMy) |
| Số cảnh / twist | 5 cảnh / 2 twist |
| Thời lượng kịch bản | 31,0 giây (tổng số giây trong kịch bản) |
| Audio đo được | 34,07 giây / 11 WAV / 11 cue phụ đề (giọng Edge HoaiMy; thời eSpeak cũ là 32,07 giây — chênh 2 giây do giọng + nhịp SSML theo beat, đã chạy lại 2 lần đều ra 34,07 giây) |
| Hồ sơ TikTok phù hợp | Discovery 30–60s (vừa đủ trên mức tối thiểu 30s) |

Các bước: làm giống phim 1 (preview 540×960 trước, rồi final Full HD),
ghi số vào file kết quả.

Checklist phim 2:

- [ ] QC pass = true.
- [ ] Thời lượng video đúng khoảng 34 giây (audio đo được 34,07 giây).
- [ ] Độ phân giải 1080×1920, 30fps, H.264/AAC.
- [ ] Giọng HoaiMy nghe tự nhiên, khác rõ giọng NamMinh ở phim 1
      (giọng riêng từng nhân vật — Phase F).
- [ ] Phụ đề đúng giờ, không tràn dòng.
- [ ] Cảnh mưa + neon ở bến xe: ánh sáng không bị tối quá, hạt mưa/
      hiệu ứng (nếu có) không che mặt nhân vật.
- [ ] Kết phim (cảnh gọi điện) có khoảng lặng + nhạc nền vừa tai,
      ducking êm (nhạc giảm khi có thoại, không giật).
- [ ] Thumbnail + cover + contact sheet đủ khung.

## 4. Render tăng dần — sửa 1 cảnh, chỉ dựng lại cảnh đó (Phase H)

1. Mở phim 1 ở màn xem lại, sửa **1 chữ trong phụ đề của 1 cảnh**
   (vd cảnh 1), bấm **Lưu chỉnh sửa và dựng**.
2. Đọc nhật ký job (màn **Hàng đợi render** → Nhật ký):
   - [ ] Nhật ký ghi rõ đã dùng lại 5/6 cảnh từ cache, chỉ dựng lại
         đúng cảnh đã sửa (ghi tên cảnh vào file kết quả).
   - [ ] Thời gian dựng lần 2 **ngắn hơn rõ** lần dựng full đầu tiên
         (ghi số giây vào file kết quả — không so bằng cảm giác).
3. Mở **Tổng quan** hoặc gọi `GET /api/render-cache`:
   - [ ] Số segment trong cache tăng sau lần dựng đầu, không tăng
         (hoặc tăng đúng 1) sau lần dựng lại 1 cảnh.
4. Xem lại video sau khi sửa:
   - [ ] Chỉ cảnh sửa đổi khác (phụ đề mới), các cảnh khác giống hệt
         bản trước (không lệch thời lượng, không mất tiếng).

## 5. Analytics nhập tay (Phase I)

1. Mở **TikTok Analytics**, thêm tập phim 1, nhập số liệu thật từ
   TikTok Studio ở mốc 24h (sau khi đăng 1 ngày).
   - [ ] Số liệu lưu được, bảng hiện đúng số đã nhập.
   - [ ] Engagement / share / save / follower conversion tính đúng
         (tự chia tay kiểm tra 1 dòng).
2. Nhập tiếp mốc 72h và 7 ngày khi tới hạn (không cần làm ngay trong
   buổi acceptance).
3. Nếu muốn thử trước khi đăng: nhập số test, kiểm tra xong thì **xóa
   tập test** để không lẫn với số thật.

## 6. Ghi kết quả

- Điền đầy đủ vào **`data/acceptance-results.md`** (copy từ
  `docs/acceptance-results.md`, thư mục `data/` đã gitignore nên số
  liệu không lên Git).
- Mỗi mục checklist chưa đạt thì ghi rõ **đã thấy gì** (vd “phụ đề
  cảnh 3 chậm 0,4s”) thay vì chỉ ghi “chưa đạt”.
- Gửi file kết quả + `quality-report.json` của 2 phim cho người
  phụ trách để quyết định: **đạt / sửa rồi test lại / chưa đạt**.

## 7. Dọn dẹp (khi đầy ổ)

- Segment cache: xóa tay thư mục `data/render-cache/segments/` để dựng
  lại toàn bộ (job sau sẽ dựng full 1 lần rồi cache lại).
- Cache WAV: `data/audio-cache/` — xóa được, lần sau trộn lại audio.
- Giảm giới hạn cache vĩnh viễn: đặt `TWIST_CACHE_MAX_GB=1` trong
  biến môi trường trước khi chạy `Start-Studio.cmd`.
- Không xóa `data/projects/` hay `data/library/` nếu còn cần phim/asset.

## Biến môi trường (Phase J)

| Biến | Mặc định (máy i5-12400F/16GB) | Ghi chú |
| --- | --- | --- |
| `TWIST_CONCURRENCY` | 8 (2–8 theo CPU) | 1–16. Ép thấp hơn nếu máy nóng/lag. |
| `TWIST_CONTACT_POOL` | 4 | 1–8. Số khung đại diện trích song song. |
| `TWIST_CACHE_MAX_GB` | 2 | 0,5–16. Giới hạn cache segment render. |
| `TWIST_NODE_HEAP_MB` | 4096 | 512–12288. Heap Node của Studio. |
| `TWIST_PREVIEW_ENCODER` | `libx264` | Đặt `h264_nvenc` để thử NVENC cho **bản preview** — **chưa kiểm chứng** trên RTX 3050, chỉ bật khi đã đọc mục NVENC dưới đây. |

## NVENC — chưa kiểm chứng, đừng bật mặc định

- Bản final (`final.mp4`) **luôn dùng libx264**, không có đường nào đổi
  sang NVENC — để giữ chất lượng ổn định.
- `TWIST_PREVIEW_ENCODER=h264_nvenc` chỉ đổi encoder của bước hạ bản
  preview 540×960. Nếu ffmpeg trên máy không có `h264_nvenc`, Studio
  tự về libx264 và ghi cảnh báo vào nhật ký — không lỗi phim.
- Chưa từng chạy thử NVENC trên máy này: chưa đo tốc độ, chưa so chất
  lượng preview NVENC vs libx264. Muốn thử thì đặt biến, dựng 1 bản
  preview, so bằng mắt rồi mới quyết định giữ hay bỏ.
- Kiểm tra ffmpeg có NVENC không (chạy trong cmd):
  `ffmpeg -encoders | findstr nvenc` (ffmpeg hệ thống) — ffmpeg đi kèm
  Remotion là bản tối giản, thường **không** có NVENC.
