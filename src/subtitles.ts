// Subtitle engine (Phase F) — preset phụ đề, wrap 2 dòng, SRT/VTT,
// timing theo WAV thật, sửa tay, kiểm tra safe-zone TikTok.
// Karaoke/word-highlight: tô từ theo TỈ LỆ thời gian trong câu — KHÔNG phải
// timestamp âm vị. Mọi chỗ dùng tỉ lệ đều ghi rõ là ước lượng.
import {fps, subtitleStyles} from './schema.ts';
import {TIKTOK_SAFE_ZONES} from './camera.ts';
import type {Cue} from './schema.ts';

export type SubtitlePresetId = typeof subtitleStyles[number];

export interface SubtitlePreset {
  id: SubtitlePresetId; name: string; description: string;
  fontSize: number; fontWeight: number; backgroundOpacity: number;
  /** Tô từ theo tỉ lệ (ước lượng) hay không. */
  wordHighlight: boolean;
  /** Hiệu ứng kinetic: từng từ hiện dần theo tỉ lệ thời gian. */
  kinetic: boolean;
  /** Hiện tên người nói trên phụ đề thoại. */
  speakerChip: boolean;
}

export const SUBTITLE_PRESETS: Record<SubtitlePresetId, SubtitlePreset> = {
  cinematic: {id: 'cinematic', name: 'Điện ảnh', description: 'Nền tối mờ, vạch màu ở đầu, chữ đậm — mặc định.', fontSize: 22, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: false, kinetic: false, speakerChip: false},
  minimal: {id: 'minimal', name: 'Tối giản', description: 'Nền rất mờ, chữ nhỏ nhẹ.', fontSize: 20, fontWeight: 500, backgroundOpacity: 0.32, wordHighlight: false, kinetic: false, speakerChip: false},
  karaoke: {id: 'karaoke', name: 'Karaoke (tên cũ)', description: 'Tô từ theo tỉ lệ thời gian trong câu — tên cũ, tương đương “Tô từ”.', fontSize: 22, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: true, kinetic: false, speakerChip: false},
  bold: {id: 'bold', name: 'Chữ đậm', description: 'Chữ lớn, nền bo tròn.', fontSize: 25, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: false, kinetic: false, speakerChip: false},
  kinetic: {id: 'kinetic', name: 'Kinetic', description: 'Từng từ hiện dần, phóng to nhẹ khi đến lượt — theo tỉ lệ thời gian (ước lượng, không phải timestamp âm vị).', fontSize: 24, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: true, kinetic: true, speakerChip: false},
  'word-highlight': {id: 'word-highlight', name: 'Tô từ', description: 'Tô màu từng từ khi đến lượt, theo tỉ lệ thời gian trong câu (ước lượng).', fontSize: 22, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: true, kinetic: false, speakerChip: false},
  'dialogue-focus': {id: 'dialogue-focus', name: 'Tập trung thoại', description: 'Hiện tên người nói, chữ lớn — hợp cảnh nhiều thoại.', fontSize: 24, fontWeight: 700, backgroundOpacity: 0.78, wordHighlight: false, kinetic: false, speakerChip: true},
};

export const subtitlePreset = (id?: string): SubtitlePreset =>
  SUBTITLE_PRESETS[(id as SubtitlePresetId) ?? 'cinematic'] ?? SUBTITLE_PRESETS.cinematic;

const maxLine = 32;
/** Ngắt một đoạn text thành tối đa 2 dòng, mỗi dòng ≤ 32 ký tự. */
export function wrapSubtitle(text: string): {lines: string[]; overflow: boolean} {
  const lines: string[] = [];
  let current = '';
  for (const item of text.trim().split(/\s+/u).filter(Boolean)) {
    const parts = item.match(/.{1,32}/gu) ?? [];
    for (const word of parts) {
      if (current && current.length + word.length + 1 > maxLine) { lines.push(current); current = ''; }
      current += (current ? ' ' : '') + word;
    }
  }
  if (current) lines.push(current);
  return {lines, overflow: lines.length > 2};
}

/** Thời điểm bắt đầu/kết thúc ƯỚC LƯỢNG của từng từ trong cue (theo tỉ lệ độ dài). */
export function wordTimings(cue: Cue): {word: string; start: number; end: number; estimated: true}[] {
  const words = cue.text.replace(/\n/g, ' ').split(/\s+/u).filter(Boolean);
  const total = words.reduce((n, w) => n + w.length, 0);
  const span = Math.max(1, cue.end - cue.start);
  let weight = 0;
  return words.map(word => {
    const start = cue.start + Math.floor(span * weight / total);
    weight += word.length;
    const end = cue.start + Math.floor(span * weight / total);
    return {word, start, end: Math.max(start + 1, end), estimated: true as const};
  });
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const pad3 = (n: number) => String(n).padStart(3, '0');
export function frameToSrtTime(frame: number): string {
  const ms = Math.round(frame * 1000 / fps);
  return `${pad2(Math.floor(ms / 3600000))}:${pad2(Math.floor(ms / 60000) % 60)}:${pad2(Math.floor(ms / 1000) % 60)},${pad3(ms % 1000)}`;
}
export function frameToVttTime(frame: number): string {
  return frameToSrtTime(frame).replace(',', '.');
}
/** SRT: giữ nguyên định dạng cũ (số thứ tự, timestamp dấu phẩy, CRLF). */
export function toSrt(cues: Cue[]): string {
  return cues.map((c, i) => [i + 1, `${frameToSrtTime(c.start)} --> ${frameToSrtTime(c.end)}`, c.text, ''].join('\r\n')).join('\r\n');
}
/** VTT: header WEBVTT, timestamp dấu chấm, LF. */
export function toVtt(cues: Cue[]): string {
  return ['WEBVTT', '', ...cues.map(c => `${frameToVttTime(c.start)} --> ${frameToVttTime(c.end)}\n${c.text}`)].join('\n\n');
}

export interface SubtitleEdit { sceneId: string; cueIndex: number; text?: string; startSec?: number; endSec?: number; }

/**
 * Áp sửa tay cho phụ đề của một cảnh: đổi text, dời thời gian bắt đầu/kết
 * thúc của một cue (theo chỉ số trong cảnh). Kẹp vào đúng giới hạn cảnh,
 * sai thì bỏ qua và báo rõ — không lặng lẽ sửa sai.
 */
export function applySubtitleEdits(
  cues: Cue[], sceneStart: number, sceneFrames: number, edits: SubtitleEdit[], sceneId: string,
): {cues: Cue[]; warnings: string[]} {
  const out = cues.map(c => ({...c}));
  const warnings: string[] = [];
  for (const edit of edits.filter(e => e.sceneId === sceneId)) {
    const cue = out[edit.cueIndex];
    if (!cue) { warnings.push(`Phụ đề cảnh ${sceneId}: không có cue số ${edit.cueIndex} — bỏ qua sửa tay.`); continue; }
    if (edit.text !== undefined) {
      if (!edit.text.trim()) { warnings.push(`Phụ đề cảnh ${sceneId} cue ${edit.cueIndex}: text sửa tay rỗng — giữ nguyên.`); }
      else {
        const wrapped = wrapSubtitle(edit.text);
        cue.text = wrapped.lines.slice(0, 2).join('\n');
        if (wrapped.overflow) warnings.push(`Phụ đề cảnh ${sceneId} cue ${edit.cueIndex}: text dài quá 2 dòng — chỉ hiện 2 dòng đầu, hãy rút ngắn.`);
      }
    }
    if (edit.startSec !== undefined || edit.endSec !== undefined) {
      const start = edit.startSec !== undefined ? sceneStart + Math.round(edit.startSec * fps) : cue.start;
      const end = edit.endSec !== undefined ? sceneStart + Math.round(edit.endSec * fps) : cue.end;
      if (end <= start) warnings.push(`Phụ đề cảnh ${sceneId} cue ${edit.cueIndex}: thời gian sửa tay không hợp lệ (kết thúc trước bắt đầu) — giữ nguyên.`);
      else if (start < sceneStart || end > sceneStart + sceneFrames) warnings.push(`Phụ đề cảnh ${sceneId} cue ${edit.cueIndex}: thời gian sửa tay vượt ra ngoài cảnh — giữ nguyên.`);
      else { cue.start = start; cue.end = end; }
    }
  }
  return {cues: out, warnings};
}

/** Kiểm tra cue: chồng lấn, ngoài cảnh, rỗng, dài quá 2 dòng. */
export function checkSubtitleCues(cues: Cue[], sceneStart: number, sceneFrames: number, sceneId: string): string[] {
  const warnings: string[] = [];
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    const cue = sorted[i];
    if (!cue.text.trim()) warnings.push(`Phụ đề cảnh ${sceneId}: có cue rỗng.`);
    if (cue.end <= cue.start) warnings.push(`Phụ đề cảnh ${sceneId}: cue “${cue.text.slice(0, 20)}” có thời lượng không hợp lệ.`);
    if (cue.start < sceneStart || cue.end > sceneStart + sceneFrames) warnings.push(`Phụ đề cảnh ${sceneId}: cue “${cue.text.slice(0, 20)}” nằm ngoài giới hạn cảnh.`);
    if (wrapSubtitle(cue.text).overflow) warnings.push(`Phụ đề cảnh ${sceneId}: cue “${cue.text.slice(0, 20)}” dài quá 2 dòng — sẽ bị cắt khi hiển thị.`);
    if (i > 0 && cue.start < sorted[i - 1].end) warnings.push(`Phụ đề cảnh ${sceneId}: hai cue chồng lấn nhau (${cue.text.slice(0, 15)}…).`);
  }
  return warnings;
}

// --- Safe-zone TikTok cho phụ đề ------------------------------------------------
// Hộp phụ đề trên sân khấu 540×960: dưới cùng y=744, cao 43 (1 dòng) / 68 (2
// dòng). Vị trí 'top' đặt hộp ở y=100. Tính đúng theo cách remotion.tsx vẽ.
export const SUBTITLE_BOX = {bottomY: 744, topY: 100} as const;
export function subtitleBox(lines: number, position: 'bottom' | 'top'): {yMin: number; yMax: number} {
  const height = lines === 1 ? 43 : 68;
  const yMin = position === 'bottom' ? SUBTITLE_BOX.bottomY - (lines - 1) * 14 : SUBTITLE_BOX.topY;
  return {yMin, yMax: yMin + height};
}

/** Cảnh báo khi hộp phụ đề rơi vào vùng UI TikTok (chủ yếu là vùng caption dưới). */
export function subtitleSafeZoneWarnings(lines: number, position: 'bottom' | 'top', sceneId: string): string[] {
  const box = subtitleBox(lines, position);
  const warnings: string[] = [];
  if (box.yMin < TIKTOK_SAFE_ZONES.topNav.yMax) warnings.push(`Phụ đề cảnh ${sceneId} rơi vào ${TIKTOK_SAFE_ZONES.topNav.label} — dời xuống dưới.`);
  if (box.yMax > TIKTOK_SAFE_ZONES.bottomCaption.yMin) warnings.push(`Phụ đề cảnh ${sceneId} rơi vào ${TIKTOK_SAFE_ZONES.bottomCaption.label} — rút ngắn text hoặc dời phụ đề lên trên.`);
  return warnings;
}
