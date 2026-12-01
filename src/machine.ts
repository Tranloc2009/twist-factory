// Hồ sơ máy + giới hạn tài nguyên (Phase J) — tối ưu cho máy của người dùng:
// Windows, Intel Core i5-12400F (6 nhân / 12 luồng), RTX 3050 6GB, RAM 16GB DDR4.
// Mọi giá trị đều là mặc định suy từ cấu hình máy + số liệu đã đo, KHÔNG phải
// benchmark — chưa có lần dựng MP4 nào đo được trên máy này, nên không claim
// tốc độ dựng. Mọi giới hạn đều ghi đè được bằng biến môi trường (xem README).
import {spawn} from 'node:child_process';
import {availableParallelism,totalmem} from 'node:os';

export type PreviewEncoder = 'libx264' | 'h264_nvenc';

export interface MachineProfile {
  /** Số khung dựng song song (Remotion concurrency). */
  concurrency: number;
  /** Số khung đại diện trích song song (contact sheet / thumbnail). */
  contactPool: number;
  /** Giới hạn cache segment render (byte). */
  cacheMaxBytes: number;
  /** Heap tối đa cho tiến trình Node của Studio (MB) — launcher truyền cho node. */
  nodeHeapMb: number;
  /** Encoder dùng cho bước hạ độ phân giải bản preview 540×960. */
  previewEncoder: PreviewEncoder;
  /** true khi người dùng chủ động xin NVENC (cần kiểm chứng trên máy thật). */
  previewEncoderRequested: boolean;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function clampFloat(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

/**
 * Mặc định cho i5-12400F / 16GB:
 * - concurrency 8: 12 luồng logic, chừa 4 luồng cho hệ thống + FFmpeg + Edge TTS.
 *   (Trước Phase J đã là min(8, số luồng) nên máy này vốn đã chạy 8 — Phase J
 *   chỉ ghi rõ lý do + cho ghi đè, không đổi hành vi mặc định.)
 * - contactPool 4: trích khung là tác vụ ngắn, chạy song song 4 là đủ, tránh
 *   tranh CPU với bước dựng chính.
 * - cache segment 2 GB: mỗi segment 1080×1920 khoảng 1–3 MB, 2 GB chứa được
 *   hàng trăm cảnh; ổ đầy thì cache tự xoá segment cũ nhất (Phase H).
 * - heap Node 4096 MB: 16GB RAM, chừa chỗ cho Chrome (2–4 GB khi dựng) +
 *   FFmpeg + hệ thống. Heap mặc định của Node trên máy 64-bit thường chỉ
 *   ~2 GB, dễ hết bộ nhớ khi storyboard lớn hoặc nhiều asset data URI.
 */
export function machineProfile(): MachineProfile {
  const concurrency = clampInt(process.env.TWIST_CONCURRENCY, Math.max(2, Math.min(8, availableParallelism())), 1, 16);
  const contactPool = clampInt(process.env.TWIST_CONTACT_POOL, Math.min(4, concurrency), 1, 8);
  const cacheMaxBytes = Math.round(clampFloat(process.env.TWIST_CACHE_MAX_GB, 2, 0.5, 16) * 1024 ** 3);
  const nodeHeapMb = clampInt(process.env.TWIST_NODE_HEAP_MB, 4096, 512, 12288);
  const previewEncoderRequested = (process.env.TWIST_PREVIEW_ENCODER ?? '').trim().toLowerCase() === 'h264_nvenc';
  return {
    concurrency, contactPool, cacheMaxBytes, nodeHeapMb,
    previewEncoder: previewEncoderRequested ? 'h264_nvenc' : 'libx264',
    previewEncoderRequested,
  };
}

/** Tóm tắt hồ sơ máy bằng tiếng Việt — ghi vào nhật ký lúc Studio khởi động. */
export function describeMachineProfile(profile: MachineProfile = machineProfile()): string {
  const ramGb = Math.round(totalmem() / 1024 ** 3);
  return `Máy: ${availableParallelism()} luồng CPU · RAM ${ramGb} GB · dựng ${profile.concurrency} khung song song · ` +
    `cache segment tối đa ${(profile.cacheMaxBytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')} GB · ` +
    `heap Node ${profile.nodeHeapMb} MB · encoder preview: ${profile.previewEncoder}` +
    (profile.previewEncoderRequested ? ' (NVENC theo yêu cầu — chưa kiểm chứng trên máy này)' : '');
}

/**
 * Chọn encoder thật cho bước hạ preview. NVENC chỉ dùng khi người dùng chủ
 * động đặt TWIST_PREVIEW_ENCODER=h264_nvenc VÀ ffmpeg trên máy liệt kê được
 * encoder h264_nvenc — thiếu một trong hai thì về libx264 (đã chạy ổn định).
 * KHÔNG bật NVENC mặc định: chưa từng chạy thử trên máy có RTX 3050, chưa đo
 * được chất lượng/tốc độ, và bản dựng chính (final.mp4) vẫn luôn dùng libx264
 * để giữ chất lượng ổn định — NVENC chỉ ảnh hưởng bản preview 540×960.
 */
export function resolvePreviewEncoder(preferred: PreviewEncoder, available: readonly string[]): PreviewEncoder {
  if (preferred === 'h264_nvenc' && available.includes('h264_nvenc')) return 'h264_nvenc';
  return 'libx264';
}

let encoderProbe: Promise<readonly string[]> | undefined;

/** Liệt kê encoder của ffmpeg đi kèm (cache theo tiến trình, lỗi thì trả rỗng). */
export function probeEncoders(ffmpeg: string): Promise<readonly string[]> {
  encoderProbe ??= new Promise((resolve) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-encoders'], {windowsHide: true});
    let out = '';
    child.stdout.on('data', (chunk) => { out += String(chunk); });
    child.once('error', () => resolve([]));
    child.once('close', (code) => {
      if (code !== 0) return resolve([]);
      const names = out.split('\n')
        .map((line) => line.trim().split(/\s+/)[1])
        .filter((name): name is string => Boolean(name && /^[a-z0-9_]+$/.test(name)));
      resolve(names);
    });
  });
  return encoderProbe;
}
