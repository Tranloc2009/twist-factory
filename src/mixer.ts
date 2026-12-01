// Audio mixer (Phase F) — thuật toán trộn nhiều track, thuần và test được.
// Track riêng: lời kể / thoại nhân vật / nhạc nền / ambience / hiệu ứng.
// Không tải model, không gọi API. Nhạc nền chỉ dùng file người dùng import
// hoặc nhạc tổng hợp bằng công thức trong Studio — không tự thêm nhạc ngoài.
import {fps, sounds} from './schema.ts';
import type {Scene} from './schema.ts';

export const sampleRateHz = 22050;
export type AudioTrackName = 'narration' | 'dialogue' | 'music' | 'ambience' | 'sfx';
export const trackNames: AudioTrackName[] = ['narration', 'dialogue', 'music', 'ambience', 'sfx'];
export const trackLabels: Record<AudioTrackName, string> = {
  narration: 'Lời kể', dialogue: 'Thoại nhân vật', music: 'Nhạc nền', ambience: 'Âm thanh môi trường', sfx: 'Hiệu ứng',
};

export interface DuckingConfig { enabled: boolean; amount: number; attackSec: number; releaseSec: number; }
export interface AudioConfig {
  narrationVolume: number; dialogueVolume: number; musicVolume: number; ambienceVolume: number; sfxVolume: number;
  ducking: DuckingConfig; musicAssetId?: string;
}
export const defaultAudioConfig = (): AudioConfig => ({
  narrationVolume: 1, dialogueVolume: 1, musicVolume: 1, ambienceVolume: 1, sfxVolume: 1,
  ducking: {enabled: true, amount: 0.74, attackSec: 0.16, releaseSec: 0.16}, musicAssetId: '',
});

/** Âm thanh nào thuộc track ambience (dài, nền) và track sfx (ngắn, điểm nhấn). */
export const ambienceSounds = new Set(['rain', 'wind', 'room']);
export const trackOfSound = (sound: Scene['sounds'][number]): AudioTrackName =>
  ambienceSounds.has(sound) ? 'ambience' : 'sfx';

export interface MixReport {
  durationSec: number; peak: number; peakDb: number;
  /** Độ lớn trung bình theo RMS (dBFS) — KHÔNG phải LUFS, không có K-weighting. */
  rmsDb: number; loudnessDb: number;
  clippedSamples: number; clippedSec: number;
  silenceSec: number; silenceRatio: number;
  /** Âm lượng từng track sau khi trộn (đỉnh, tuyến tính 0–1). */
  trackPeaks: Record<AudioTrackName, number>;
  warnings: string[];
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Fade in/out tuyến tính ở hai đầu buffer (tránh tiếng "tách" khi cắt). */
export function applyFades(samples: Float32Array, fadeInSec: number, fadeOutSec: number, sr = sampleRateHz): Float32Array<ArrayBufferLike> {
  const out = Float32Array.from(samples);
  const fadeIn = Math.min(out.length, Math.round(Math.max(0, fadeInSec) * sr));
  const fadeOut = Math.min(out.length, Math.round(Math.max(0, fadeOutSec) * sr));
  for (let i = 0; i < fadeIn; i++) out[i] *= i / Math.max(1, fadeIn);
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i] *= i / Math.max(1, fadeOut);
  return out;
}

/**
 * Crossfade equal-power giữa hai buffer nối tiếp: cuối a mờ dần, đầu b rõ
 * dần trong crossSec giây. Dùng cho mối nối loop nhạc nhập (không cắt cụt
 * giữa vòng) và chuyển nhạc giữa hai cảnh. Độ dài kết quả = a + b − cross.
 */
export function crossfade(a: Float32Array, b: Float32Array, crossSec: number, sr = sampleRateHz): Float32Array {
  const n = Math.min(a.length, b.length, Math.round(Math.max(0, crossSec) * sr));
  const out = new Float32Array(a.length + b.length - n);
  out.set(a.subarray(0, a.length - n), 0);
  for (let i = 0; i < n; i++) {
    const t = n <= 1 ? 1 : i / (n - 1);
    out[a.length - n + i] = a[a.length - n + i] * Math.cos(t * Math.PI / 2) + b[i] * Math.sin(t * Math.PI / 2);
  }
  out.set(b.subarray(n), a.length);
  return out;
}

/** Lặp một buffer nhạc để phủ đủ `length` mẫu, crossfade ở mỗi mối nối. */
export function loopAudio(samples: Float32Array, length: number, crossSec = 0.5, sr = sampleRateHz): Float32Array {
  if (!samples.length || length <= 0) return new Float32Array(Math.max(0, length));
  let out: Float32Array = new Float32Array(samples);
  while (out.length < length) out = crossfade(out, samples, crossSec, sr);
  return out.subarray(0, length);
}

/**
 * Đường cong ducking: nhạc giảm còn (1 − amount) khi có giọng nói, trở lại
 * 1 khi hết giọng. Attack/release làm mượt để không nghe "bơm" âm lượng.
 * voiceActive: Uint8Array 0/1 theo từng mẫu (1 = đang có lời kể/thoại).
 */
export function duckingGain(voiceActive: Uint8Array, amount: number, attackSec: number, releaseSec: number, sr = sampleRateHz): Float32Array {
  const gain = new Float32Array(voiceActive.length);
  const attack = Math.max(1, Math.round(attackSec * sr));
  const release = Math.max(1, Math.round(releaseSec * sr));
  const target = 1 - clamp01(amount);
  let current = 1;
  for (let i = 0; i < voiceActive.length; i++) {
    const goal = voiceActive[i] ? target : 1;
    const step = goal < current ? 1 / attack : 1 / release;
    current += Math.max(-step, Math.min(step, goal - current));
    gain[i] = current;
  }
  return gain;
}

/** Đo peak/RMS/clipping/silence của một buffer đã trộn xong. */
export function measureAudio(samples: Float32Array, sr = sampleRateHz): Omit<MixReport, 'trackPeaks' | 'warnings' | 'durationSec'> & {durationSec: number} {
  let peak = 0, sumSq = 0, clipped = 0, silent = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
    sumSq += samples[i] * samples[i];
    if (v >= 0.999) clipped++;
    if (v < 0.01) silent++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const rmsDb = 20 * Math.log10(Math.max(0.00001, rms));
  return {
    durationSec: samples.length / sr, peak, peakDb: 20 * Math.log10(Math.max(0.00001, peak)),
    rmsDb, loudnessDb: rmsDb, clippedSamples: clipped, clippedSec: clipped / sr,
    silenceSec: silent / sr, silenceRatio: silent / Math.max(1, samples.length),
  };
}

/** Chuẩn hoá đỉnh về targetPeak (mặc định 0.87 như hành vi cũ). Trả về gain đã áp. */
export function normalizeToPeak(samples: Float32Array, targetPeak = 0.87): {gain: number} {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const gain = peak > targetPeak ? targetPeak / peak : 1;
  if (gain !== 1) for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return {gain};
}

/** Các đoạn im lặng dài hơn minSec giây (ngưỡng biên độ 0.01). */
export function detectSilence(samples: Float32Array, minSec = 0.5, sr = sampleRateHz): {startSec: number; endSec: number}[] {
  const minLen = Math.round(minSec * sr);
  const regions: {startSec: number; endSec: number}[] = [];
  let start = -1;
  for (let i = 0; i <= samples.length; i++) {
    const quiet = i < samples.length && Math.abs(samples[i]) < 0.01;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if (i - start >= minLen) regions.push({startSec: start / sr, endSec: i / sr});
      start = -1;
    }
  }
  return regions;
}

// --- Thư viện SFX tái dùng ----------------------------------------------------
// Danh mục cố định, mỗi mục gắn với một âm thanh tổng hợp sẵn trong Studio
// hoặc một asset import (danh mục 'sfx' trong Thư viện). Không tự bịa SFX
// vào cảnh không có lý do — suggestSfx chỉ gợi ý khi dữ liệu cảnh khớp.
export interface SfxEntry {
  id: string; category: string; name: string; description: string;
  /** Âm thanh tổng hợp tương ứng (null = chỉ dùng được khi có asset import). */
  sound: Scene['sounds'][number] | null;
}
export const SFX_CATALOG: SfxEntry[] = [
  {id: 'footsteps', category: 'Bước chân', name: 'Bước chân', description: 'Tiếng bước chân trên sàn, 4 nhịp.', sound: 'step'},
  {id: 'door', category: 'Cửa', name: 'Mở/đóng cửa', description: 'Tiếng cửa mở, bản lề kéo dài.', sound: 'door'},
  {id: 'knock', category: 'Cửa', name: 'Gõ cửa', description: 'Ba tiếng gõ cửa.', sound: 'knock'},
  {id: 'elevator', category: 'Thang máy', name: 'Thang máy', description: 'Tiếng chuông thang máy.', sound: 'elevator'},
  {id: 'phone-notification', category: 'Thông báo điện thoại', name: 'Tin nhắn đến', description: 'Tiếng "ping" khi có tin nhắn.', sound: 'ping'},
  {id: 'rain', category: 'Mưa', name: 'Mưa', description: 'Tiếng mưa nền 4 giây.', sound: 'rain'},
  {id: 'wind', category: 'Gió', name: 'Gió', description: 'Tiếng gió nền 2 giây.', sound: 'wind'},
  {id: 'heartbeat', category: 'Nhịp tim', name: 'Nhịp tim', description: 'Ba nhịp tim dồn dập.', sound: 'heart'},
  {id: 'suspense', category: 'Suspense', name: 'Nhạc căng thẳng dâng', description: 'Âm dâng 1,3 giây trước reveal.', sound: 'rise'},
  {id: 'impact', category: 'Impact', name: 'Va chạm', description: 'Tiếng va chạm mạnh.', sound: 'impact'},
  {id: 'mechanical', category: 'Cơ khí', name: 'Tiếng máy móc', description: 'Tiếng cơ khí đều, kim loại.', sound: 'mechanical'},
  {id: 'room-ambience', category: 'Ambience phòng', name: 'Tiếng phòng', description: 'Tiếng nền trong phòng 3 giây.', sound: 'room'},
  {id: 'transition', category: 'Transition', name: 'Chuyển cảnh', description: 'Tiếng cắt ngắn khi chuyển cảnh.', sound: 'cut'},
];
export const sfxById = (id: string): SfxEntry | undefined => SFX_CATALOG.find(e => e.id === id);

/**
 * Gợi ý SFX cho một cảnh từ dữ liệu cảnh có sẵn (đạo cụ, thời tiết, bối
 * cảnh, beat, sounds đã có). Không có dữ liệu khớp thì trả về [] — không
 * tự thêm hiệu ứng vào cảnh không có lý do.
 */
export function suggestSfx(scene: Scene): {entry: SfxEntry; reason: string}[] {
  const out: {entry: SfxEntry; reason: string}[] = [];
  const push = (id: string, reason: string) => {
    const entry = sfxById(id);
    if (entry && !out.some(o => o.entry.id === id)) out.push({entry, reason});
  };
  const propIds = new Set(scene.props.map(p => p.id));
  if (propIds.has('phone')) push('phone-notification', 'Cảnh có điện thoại.');
  if (propIds.has('door')) push('door', 'Cảnh có cửa.');
  if (scene.location === 'elevator') push('elevator', 'Bối cảnh thang máy.');
  if (scene.weather === 'rain') push('rain', 'Thời tiết mưa.');
  if (scene.beat === 'reveal') push('suspense', 'Cảnh tiết lộ — âm dâng trước reveal.');
  if (scene.beat === 'ending') push('transition', 'Cảnh kết — tiếng chuyển cảnh.');
  if (scene.actors.some(a => a.action === 'walk' || a.action === 'run')) push('footsteps', 'Nhân vật đang đi/chạy.');
  if (scene.actors.some(a => a.action === 'knock')) push('knock', 'Nhân vật gõ cửa.');
  if (scene.actors.some(a => a.action === 'open-door')) push('door', 'Nhân vật mở cửa.');
  if (scene.actors.some(a => a.action === 'fear' || a.action === 'shock')) push('heartbeat', 'Nhân vật sợ hãi/giật mình.');
  if (scene.actors.some(a => a.action === 'fall')) push('impact', 'Nhân vật ngã.');
  if (scene.location === 'warehouse' || scene.location === 'office') push('mechanical', 'Bối cảnh kho/văn phòng có máy móc.');
  return out;
}

/** Frame bắt đầu của một giây (fps = 30 theo schema). */
export const secToFrame = (sec: number): number => Math.round(sec * fps);
