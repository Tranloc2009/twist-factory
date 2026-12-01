# Báo cáo baseline — Twist Factory (Phase 0)

Ngày kiểm tra: 2026-12-01. Nhánh `main` tại `3a32c92` (đã push, gồm sửa import + dựng nhanh + Edge TTS).
Máy kiểm tra: Linux, Node 24.22.1, npm 10.9.4, FFmpeg hệ thống. Không có Chrome/Edge nên
không dựng được MP4 trên máy này — mọi kết luận về MP4 dưới đây dựa vào code + báo cáo
cũ trên Windows, không phải đo mới.

## Luồng dữ liệu (đang chạy thật)

```
Nhập kịch bản (text / JSON) hoặc phim mẫu
  → importStory / validateStory (src/story.ts, src/schema.ts)
  → Hàng đợi tuần tự + checkpoint (src/queue.ts, data/checkpoints)
  → TTS theo câu → đo timeline theo WAV thật → trộn nhạc + hiệu ứng (src/audio.ts, src/voice.ts)
  → Remotion SVG 1080×1920 30fps → FFmpeg H.264/AAC (src/render.ts, src/remotion.tsx)
  → Kiểm tra kỹ thuật + khung đại diện + gói phim (src/render.ts)
  → Giao diện web loopback 127.0.0.1:4177 (src/server.ts, src/app.tsx)
```

## Từng file làm gì

| File | Vai trò | Trạng thái |
| --- | --- | --- |
| `src/schema.ts` (~120 dòng) | Zod schema Story/Scene/Twist, `validateStory`, `assess` | Tốt. Validation twist (mã riêng, manh mối trước cảnh tiết lộ, strict: hook + ending + ≥2 twist) chạy thật. `assess` là heuristic, điểm `originality`/`twistImpact` trả `null` — placeholder thành thật. |
| `src/story.ts` (~430 dòng) | `importStory` text + JSON, chuẩn hoá JSON AI ngoài, `promptTemplate`, Ollama (`generate`/`checkOllama`/`writeStory`/`ollamaProvider`) | Import tốt, test bao phủ cao (BOM, markdown, `{story:…}`, enum tiếng Việt, tách/gộp cảnh, lỗi tiếng Việt đúng cảnh/trường). Ollama là phần duy nhất tạo nội dung bằng AI — gỡ ở Phase A. `promptTemplate` chỉ là chuỗi text copy-paste cho AI ngoài, không gọi API — giữ lại. |
| `src/queue.ts` (~230 dòng) | Hàng đợi tuần tự, checkpoint `story.json`/`audio.json`/`render.json`, cache WAV, backup/restore, `health`, `changeSettings` | Tốt. Chạy 1 job tại a time, resume sau khi mở lại, retry từ checkpoint. Ràng buộc: sửa phim luôn tạo job mới (render lại toàn bộ, chưa có rerender chọn lọc). `Job.model`, `Settings.model/verifiedModel`, `lastKnownAI` chỉ phục vụ Ollama — gỡ ở Phase A. |
| `src/server.ts` (~150 dòng) | HTTP loopback-only, host/origin check, CSP, `/api/state|jobs|settings|prompt|background|audio|backups|restore|pause|ollama-check`, phục vụ media byte-range | Tốt. Không có auth ngoài loopback (đúng thiết kế máy cá nhân). `/api/ollama-check` gỡ ở Phase A. `settingsInput.model` gỡ ở Phase A. |
| `src/app.tsx` (~370 dòng) | React SPA: Tổng quan, Tạo phim, Hàng đợi, Phim của tôi, Thư viện, Cài đặt, màn xem/duyệt/sửa phim | Tốt, giao diện tiếng Việt đầy đủ. Chế độ `auto`/`prompt` + cảnh báo AI + mục "AI biên kịch" trong Cài đặt đều trỏ sang Ollama — gỡ ở Phase A, chỉ giữ Nhập kịch bản + phim mẫu. |
| `src/art.tsx` (~190 dòng) | `SetArt` (12 bối cảnh, 4 kiểu), `PropArt` (12 đạo cụ), `ActorArt` (rig 6 nhân vật), `Atmosphere` (mưa/sương/bụi/vignette) | Chạy thật nhưng hình ảnh đơn giản: rig nhìn trước, dáng + tiếp xúc thô, đi/chạy/ngã là chuyển động định sẵn. 4 phong cách chỉ khác bảng màu trên cùng rig. |
| `src/assets.ts` | `castLibrary` (6 nhân vật: tên, tóc, da, áo, giọng), `locationsLibrary` (12 bối cảnh), `palettes` (4 bảng màu) | Tốt, nhưng nhân vật/bối cảnh hardcode — chưa có Character Bible hay asset nhập theo nhân vật. |
| `src/remotion.tsx` (~65 dòng) | Composition 1080×1920 30fps, camera, phụ đề burn-in 4 preset, karaoke tô từ theo tỉ lệ thời gian | Tốt. Karaoke không có timestamp theo âm vị. Ảnh nền nhập áp chung cả tập (không per-scene). |
| `src/camera.ts` (~45 dòng) | `camera()` thuần: zoom/dịch theo shot + move, giữ đạo cụ có chữ trong khung 540px | Tốt, có test. Yếu: mỗi cảnh tính độc lập, không kế thừa vị trí/hướng mặt từ cảnh trước; không có shot continuity. |
| `src/render.ts` (~190 dòng) | `renderEpisode` (Remotion + FFmpeg mux), `verifyMedia` (ffprobe + mẫu khung + PCM), `contactFrames` song song, `savePackage`, `renderConcurrency` theo CPU | Tốt. Kiểm tra thật: codec, kích thước, fps, thời lượng, peak, khung đen, chuyển động. Tốc độ MP4 chưa đo lại trên máy test (thiếu Chrome/Edge). |
| `src/audio.ts` (~170 dòng) | `prepareAudio`: TTS từng câu, timeline theo WAV thật (không cắt thoại), cue phụ đề theo audio, nhạc tổng hợp (sine), SFX theo công thức, ducking, chuẩn hoá peak, SRT | Tốt — đây là phần mạnh nhất của pipeline. Nhạc/SFX là tổng hợp bằng công thức, không phải thu thật. Không có track riêng cho nhạc/nền/SFX để chỉnh âm lượng độc lập. |
| `src/voice.ts` (~170 dòng) | Hợp đồng `VoiceProvider`, `getProvider`, cache WAV theo hash, fallback theo câu | Tốt. Edge TTS mặc định (NamMinh/HoaiMy, cần mạng, Sec-MS-GEC), dự phòng Piper VAIS-1000 → eSpeak. Edge là dịch vụ đọc, không tạo nội dung — giữ lại. |
| `src/edge-tts.ts` | Client WebSocket Edge Read Aloud, SSML theo nhịp cảnh, MP3→WAV bằng FFmpeg | Tốt, đã xác minh live. Rủi ro: endpoint + `Sec-MS-GEC-Version` do Microsoft quản, có thể đổi (đã đổi 1 lần 2026-10). Đồng hồ máy phải đúng giờ. |
| `src/piper-local.ts` | Worker Python Piper VAIS-1000, tái dùng tiến trình | Tốt. Cần `Setup-Voice.cmd` tải model 63 MB (Windows). Trên máy test Linux không có model nên Piper không chạy được ở đây. |
| `src/background.ts` | Nhập 1 ảnh nền chung (PNG/SVG sanitize, ≤768 KB), lưu base64 | Tốt, sanitize SVG chặt (chặn script/foreignObject/href ngoài). Yếu: 1 ảnh cho cả tập, không per-scene, không midground/foreground. |
| `src/io.ts` | `saveJson` atomic (tmp + rename), `loadJson`, `root`/`dataDir`/`defaultOutput` | Tốt. |
| `src/examples.ts` | 2 phim mẫu: `tomorrow` (6 cảnh, School Mystery, 2 twist), `station` (5 cảnh, Emotional Drama, 2 twist) + bản `tomorrowDirected` | Tốt, dữ liệu mẫu đầy đủ, validate strict pass. |
| `src/sample.ts` | Dựng phim mẫu ra `outputs/` hoặc audio-only | Tốt, là cách kiểm thử chính trên máy không có Chrome. |
| `test/pipeline.test.ts` (19 test) | Twist/schema, import text/JSON, phụ đề, concurrency, camera, Edge TTS | Tốt. Không có test nào cho Ollama (đã kiểm bằng fixture cục bộ trước đây, không còn trong suite). |
| `package.json` | npm scripts (`build`/`start`/`sample`/`studio`/`test`), Remotion 4.0.547, React 19, zod, espeak-ng, ws, https-proxy-agent | Tốt. **Không có bun.lock**, chỉ có `package-lock.json` (264 gói) — chiến lược cài đặt là `npm ci`, không dùng bun. Không có dep Gemini/OpenAI/Claude/Ollama nào. |
| `Setup-Studio.cmd` / `Start-Studio.cmd` / `launch/` | Setup: tìm Node → tải Node portable 24.13.0 (kèm SHA-256) → `npm ci` → `tsc` → `vite build`. Start qua `launch/studio.mjs` | Tốt, giữ nguyên. Launcher token chỉ dùng cho `/api/shutdown`. |

## Cái nào yếu / chỉ là placeholder

1. **Nhân vật SVG đơn giản** — rig nhìn trước, 6 nhân vật hardcode, không có Character Bible,
   không import ảnh nhân vật / sprite / layered artwork.
2. **Không có hệ thống asset per-scene** — 1 ảnh nền chung cho cả tập; không có midground,
   foreground, đạo cụ nhập, video footage, nhạc nhập.
3. **Import text dùng heuristic đơn giản** — suy bối cảnh bằng từ khóa, gán vai theo thứ tự
   `people[]`, góc máy/chuyển động xoay vòng theo `i%3`/`i%4`. JSON thì đầy đủ hơn nhiều.
4. **Camera không có continuity** — mỗi cảnh tính độc lập, không kế thừa vị trí/hướng mặt.
5. **Không rerender chọn lọc** — sửa 1 cảnh vẫn dựng lại toàn bộ phim (checkpoint chỉ
   tái dùng story/audio đã lưu).
6. **Phụ đề karaoke theo tỉ lệ thời gian**, không có timestamp âm vị. Chưa có SRT/VTT
   ngoài SRT, chưa có TikTok safe-zone overlay, chưa có analytics, cover editor, export profile.
7. **Điểm `assess()` là heuristic**, không phải chấm mỹ thuật.
8. **Chưa đo trên i5-12400F / RTX 3050**; tốc độ MP4 sau nâng cấp chưa đo (máy test thiếu Chrome/Edge).

## Rủi ro đã biết (từ KNOWN_ISSUES.md, đã đối chiếu code)

- Endpoint Edge TTS từng đổi (2026-10); `Sec-MS-GEC-Version` có thể phải nâng khi Microsoft đổi.
- `PROGRESS.md` dòng G còn ghi "(2026-12-01, chưa push)" — đã lỗi thời, thực tế đã push ở `3a32c92`.
- `Settings`/`state.json` trên máy user có thể còn trường `model`/`verifiedModel` cũ — code mới
  bỏ qua trường thừa khi đọc (không parse strict), không gây lỗi.
- `changeSettings` yêu cầu `outputDir` phải là đường dẫn tuyệt đối dạng `C:\…` — đúng cho
  Windows, không chạy trên Linux (không phải mục tiêu).

## Xác minh không có AI API khác

Grep toàn repo (`src`, `test`, `*.md`, `*.cmd`, `package.json`) cho
`gemini|genai|openai|claude|API_KEY`: **không có kết quả nào**. AI duy nhất trong runtime
là Ollama qua HTTP tới `127.0.0.1:11434` (không có SDK, không có model tải tự động).
Sau Phase A, pipeline không còn gọi bất kỳ AI nào để tạo nội dung.
