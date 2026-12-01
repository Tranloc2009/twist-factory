# Twist Factory — chạy trên cloud (Railway / Render / Fly.io) bằng Docker.
#
# Cách dùng nhanh:
#   docker build -t twist-factory .
#   docker run -p 4177:4177 -v twist-data:/app/data twist-factory
#   Mở http://localhost:4177 — lưu ý: Studio không có đăng nhập, ai có link
#   cũng dùng được. Đừng public link nếu không muốn người lạ xài ké.
#
# Vì sao image này chạy được:
# - Remotion tự truyền --no-sandbox khi mở Chrome nên chạy root trong
#   container vẫn dựng được (đã kiểm chứng trong code @remotion/renderer).
# - TWIST_CHROME trỏ sang chromium của Debian; TWIST_FFMPEG/TWIST_FFPROBE
#   trỏ sang ffmpeg hệ thống (đầy đủ filter hơn ffmpeg đi kèm Remotion).
# - Dữ liệu (thư viện, project, analytics, cache) + phim xuất ra đều nằm
#   dưới /app/data — mount volume vào đó thì dữ liệu sống qua lần redeploy.
#   Không mount volume thì mọi thứ mất khi container khởi động lại.
# - Edge TTS cần mạng ra ngoài (wss://api.msedgeservices.com); mất mạng thì
#   Studio tự về Piper/eSpeak như trên PC.
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
  PORT=4177 \
  TWIST_CHROME=/usr/bin/chromium \
  TWIST_FFMPEG=/usr/bin/ffmpeg \
  TWIST_FFPROBE=/usr/bin/ffprobe \
  TWIST_DATA_DIR=/app/data \
  TWIST_OUTPUT_DIR=/app/data/outputs

# Chromium + FFmpeg đầy đủ + CA cho HTTPS (Edge TTS) + font Noto để phụ đề
# tiếng Việt hiển thị đúng trong Chrome headless.
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    ca-certificates \
    fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Cài gói trước để tận dụng layer cache: đổi code không phải cài lại.
COPY package.json package-lock.json ./
RUN npm ci

COPY . ./
RUN npm run build && npm prune --omit=dev

VOLUME ["/app/data"]
EXPOSE 4177

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4177)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Heap Node lấy từ TWIST_NODE_HEAP_MB (mặc định 4096 MB, xem src/machine.ts).
CMD ["sh","-c","node --max-old-space-size=${TWIST_NODE_HEAP_MB:-4096} --experimental-strip-types src/server.ts"]
