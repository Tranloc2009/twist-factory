# Twist Factory — image cho GitHub Codespaces.
# Chỉ cài phần hệ thống (Chromium + FFmpeg + font tiếng Việt); gói Node
# được cài trong postCreateCommand của devcontainer.json, vì thư mục làm
# việc của Codespaces được mount đè lên /app sau khi image build xong.
FROM node:24-bookworm-slim

ENV TWIST_CHROME=/usr/bin/chromium \
  TWIST_FFMPEG=/usr/bin/ffmpeg \
  TWIST_FFPROBE=/usr/bin/ffprobe

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    ca-certificates \
    fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*
