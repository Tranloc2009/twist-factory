// Quality control (Phase H) — kiểm tra kỹ thuật, storyboard, phụ đề và
// hình ảnh sau mỗi lần dựng. Tách rõ 3 thứ:
//   - kết quả đo tự động (pass/fail theo ngưỡng đo được),
//   - cảnh báo (không làm fail nhưng cần xem lại),
//   - mục cần mắt người (humanReview) — KHÔNG bịa điểm chất lượng hình ảnh.
// Video chỉ được đánh dấu thành công khi mọi check bắt buộc đều pass.
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {actions,emotions,locations,moves,people,props,shots} from './schema.ts';
import type {Film,Shot,Story} from './schema.ts';
import {decodePngToRgb} from './render.ts';
import {subtitleSafeZoneWarnings,wrapSubtitle} from './subtitles.ts';

export interface StoryboardResult {errors: string[]; warnings: string[]}

/**
 * Kiểm tra storyboard bằng dữ liệu đã có (không gọi AI, không chấm mỹ thuật).
 * Lỗi = sai cấu trúc/tham chiếu, phải sửa. Cảnh báo = thiếu sót có thể chấp
 * nhận nhưng nên xem lại. validateStory (zod) đã chặn lỗi schema khi nhập —
 * QC kiểm lại ở đây để bắt cả story đi đường khác (checkpoint, project cũ).
 */
export function validateStoryboard(story: Story): StoryboardResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const scenes = story.scenes ?? [];
  if (!scenes.length) return {errors, warnings: ['Phim chưa có cảnh nào để kiểm tra storyboard.']};
  const ids = scenes.map(s => s.id);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) errors.push(`Mã cảnh “${id}” bị trùng — mỗi cảnh cần mã riêng.`);
    seen.add(id);
  }
  for (const [i, scene] of scenes.entries()) {
    const at = `Cảnh ${scene.id || ('thứ ' + (i + 1))}`;
    if (typeof scene.seconds !== 'number' || scene.seconds < 1.5 || scene.seconds > 18) {
      errors.push(`${at}: thời lượng ${scene.seconds}s nằm ngoài 1,5–18s.`);
    }
    if (!(locations as readonly string[]).includes(scene.location)) errors.push(`${at}: bối cảnh “${scene.location}” không hợp lệ.`);
    if (!(shots as readonly string[]).includes(scene.shot)) errors.push(`${at}: góc máy “${scene.shot}” không hợp lệ.`);
    if (!(moves as readonly string[]).includes(scene.move)) errors.push(`${at}: chuyển động máy “${scene.move}” không hợp lệ.`);
    if (!['night', 'day', 'neon', 'flicker', 'window', 'phone'].includes(scene.light)) errors.push(`${at}: ánh sáng “${scene.light}” không hợp lệ.`);
    if (!['clear', 'rain', 'fog'].includes(scene.weather)) errors.push(`${at}: thời tiết “${scene.weather}” không hợp lệ.`);
    const actorIds = new Set<string>();
    for (const actor of scene.actors ?? []) {
      if (!(people as readonly string[]).includes(actor.id)) errors.push(`${at}: nhân vật “${actor.id}” không có trong thư viện.`);
      if (!(actions as readonly string[]).includes(actor.action)) errors.push(`${at}: hành động “${actor.action}” của nhân vật ${actor.id} không hợp lệ.`);
      if (!(emotions as readonly string[]).includes(actor.expression)) errors.push(`${at}: biểu cảm “${actor.expression}” của nhân vật ${actor.id} không hợp lệ.`);
      if (actor.facing !== 'left' && actor.facing !== 'right') errors.push(`${at}: hướng mặt của nhân vật ${actor.id} không hợp lệ.`);
      if (typeof actor.x !== 'number' || actor.x < 65 || actor.x > 475) errors.push(`${at}: vị trí x=${actor.x} của nhân vật ${actor.id} nằm ngoài khung 65–475.`);
      if (typeof actor.seconds === 'number' && actor.seconds > scene.seconds) {
        warnings.push(`${at}: nhân vật ${actor.id} diễn ${actor.seconds}s, dài hơn cảnh ${scene.seconds}s — hành động sẽ bị cắt ở cuối cảnh.`);
      }
      if (actorIds.has(actor.id)) warnings.push(`${at}: nhân vật ${actor.id} xuất hiện 2 lần trong cùng một cảnh.`);
      actorIds.add(actor.id);
    }
    for (const prop of scene.props ?? []) {
      if (!(props as readonly string[]).includes(prop.id)) errors.push(`${at}: đạo cụ “${prop.id}” không hợp lệ.`);
      if (typeof prop.x !== 'number' || prop.x < 45 || prop.x > 495 || typeof prop.y !== 'number' || prop.y < 165 || prop.y > 670) {
        errors.push(`${at}: đạo cụ ${prop.id} ở (${prop.x}, ${prop.y}) nằm ngoài khung an toàn.`);
      }
    }
    for (const line of scene.dialogue ?? []) {
      if (!(people as readonly string[]).includes(line.speaker)) errors.push(`${at}: người nói “${line.speaker}” không hợp lệ.`);
      else if (!actorIds.has(line.speaker)) warnings.push(`${at}: “${line.speaker}” nói nhưng không có mặt trong cảnh — kiểm tra lại phân cảnh.`);
      if (!line.text?.trim()) errors.push(`${at}: có câu thoại rỗng của ${line.speaker}.`);
    }
    if (!scene.visual?.trim()) warnings.push(`${at}: thiếu chỉ dẫn hình ảnh (visual) — cảnh sẽ dùng nền và đạo cụ mặc định.`);
    if (!scene.narration?.trim() && !(scene.dialogue ?? []).length) {
      warnings.push(`${at}: cảnh không có lời kể lẫn thoại — kiểm tra xem có phải cảnh câm chủ đích không.`);
    }
    if (!(scene.actors ?? []).length && !(scene.props ?? []).length) {
      warnings.push(`${at}: cảnh không có nhân vật lẫn đạo cụ — khung hình có thể trống.`);
    }
  }
  // Plot twist: cảnh tiết lộ phải có thật, manh mối phải xuất hiện trước đó,
  // các twist phải theo thứ tự tăng dần của cảnh.
  let prevIndex = -1;
  for (const twist of story.twists ?? []) {
    const index = ids.indexOf(twist.scene);
    if (index < 0) { errors.push(`Cú twist trỏ tới cảnh “${twist.scene}” không có thật.`); continue; }
    if (index < 1) errors.push(`Cú twist ở cảnh “${twist.scene}” quá sớm — cần ít nhất một cảnh trước đó để đặt manh mối.`);
    if (index <= prevIndex) errors.push(`Thứ tự plot twist sai: cảnh “${twist.scene}” không đứng sau twist trước đó.`);
    prevIndex = Math.max(prevIndex, index);
    for (const clue of twist.clueScenes ?? []) {
      const clueIndex = ids.indexOf(clue);
      if (clueIndex < 0) errors.push(`Manh mối “${clue}” của twist ở cảnh “${twist.scene}” không trỏ tới cảnh nào.`);
      else if (clueIndex >= index) errors.push(`Manh mối “${clue}” xuất hiện ở/ngay sau cảnh tiết lộ “${twist.scene}” — manh mối phải xuất hiện trước đó.`);
    }
  }
  if ((story.twists ?? []).length < 2) warnings.push('Phim có ít hơn 2 cú twist — phim mystery nên có ít nhất 2 twist liên kết.');
  if (scenes[0].beat !== 'hook') warnings.push('Cảnh đầu không phải hook — phim có thể mở đầu chậm, người xem dễ lướt qua.');
  if (scenes.at(-1)?.beat !== 'ending') warnings.push('Cảnh cuối không phải ending — phim có thể kết đột ngột, thiếu cảm giác khép lại.');
  return {errors, warnings};
}

// --- Phụ đề (QC) --------------------------------------------------------------
// Phân loại lại cue bằng số liệu, không dùng chuỗi cảnh báo có sẵn:
// chồng lấn / ngoài cảnh / rỗng / kết thúc trước bắt đầu = lỗi;
// dài quá 2 dòng = cảnh báo (hiển thị chỉ hiện 2 dòng đầu).
export function checkCuesForQc(shot: Shot): {errors: string[]; warnings: string[]} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sorted = [...shot.cues].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    const cue = sorted[i];
    const label = `Phụ đề cảnh ${shot.id} “${cue.text.slice(0, 25)}”`;
    if (!cue.text.trim()) errors.push(`${label}: cue rỗng.`);
    if (cue.end <= cue.start) errors.push(`${label}: kết thúc trước bắt đầu (start=${cue.start}, end=${cue.end}).`);
    if (cue.start < shot.start || cue.end > shot.start + shot.frames) {
      errors.push(`${label}: nằm ngoài giới hạn cảnh (${shot.start}–${shot.start + shot.frames}).`);
    }
    if (wrapSubtitle(cue.text).overflow) warnings.push(`${label}: dài quá 2 dòng — khi hiển thị chỉ hiện 2 dòng đầu.`);
    if (i > 0 && cue.start < sorted[i - 1].end) errors.push(`${label}: chồng lấn với cue trước đó.`);
  }
  return {errors, warnings};
}

// --- Thống kê khung hình (từ mẫu 4fps của verifyMedia) -------------------------
export interface FrameStats {
  /** Độ sáng trung bình từng mẫu (0–255). */
  brightness: number[];
  /** Chênh lệch trung bình với mẫu trước (0–255). */
  frameDiff: number[];
  sampleFps: number;
}

/** Chuỗi mẫu đứng yên dài nhất (giây): chênh lệch < 0,5 nghĩa là khung gần
 *  như không đổi. Dùng để phát hiện frame đứng yên — ngưỡng fail là 3 giây
 *  (xem runQualityControl). */
export function longestStaticRunSec(stats: FrameStats, threshold = 0.5): number {
  let run = 0, longest = 0;
  // Mẫu đầu tiên không có khung trước để so (diff = 0) nên bỏ qua.
  for (let i = 1; i < stats.frameDiff.length; i++) {
    const diff = stats.frameDiff[i];
    run = diff < threshold ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest / Math.max(1, stats.sampleFps);
}

export function meanBrightness(stats: FrameStats): number {
  if (!stats.brightness.length) return 0;
  return stats.brightness.reduce((n, v) => n + v, 0) / stats.brightness.length;
}

// --- Kiểm tra hình ảnh từ contact sheet ---------------------------------------
export interface FrameMetric {
  name: string; meanBrightness: number; stddev: number;
  /** Gần như một màu — có thể thiếu lớp hình ảnh. */
  flat: boolean;
  /** Gần như giống hệt khung trước — có thể ảnh bị lặp. */
  duplicateOf: string | null;
}

function frameStats(rgb: Buffer): {mean: number; stddev: number} {
  const step = 16; // lấy mẫu 1/16 pixel cho nhanh, đủ để đo sáng/màu
  let sum = 0, sumSq = 0, n = 0;
  for (let i = 0; i < rgb.length; i += step * 3) {
    const v = (rgb[i] + rgb[i + 1] + rgb[i + 2]) / 3;
    sum += v; sumSq += v * v; n++;
  }
  const mean = n ? sum / n : 0;
  return {mean, stddev: Math.sqrt(Math.max(0, n ? sumSq / n - mean * mean : 0))};
}

function frameDiff(a: Buffer, b: Buffer): number {
  const step = 16;
  let sum = 0, n = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += step * 3) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    n += 3;
  }
  return n ? sum / n : 0;
}

export interface ContactInspection {
  framesChecked: number;
  frames: FrameMetric[];
  warnings: string[];
}

/**
 * Đo thật trên các khung đại diện trong frames/: độ sáng, khung một màu,
 * khung lặp. Không chấm điểm mỹ thuật — chỉ báo số liệu để người xem đối
 * chiếu với contact sheet.
 */
export async function inspectContactFrames(framesDir: string): Promise<ContactInspection> {
  const names = (await readdir(framesDir).catch(() => [] as string[]))
    .filter(n => n.toLowerCase().endsWith('.png')).sort();
  const frames: FrameMetric[] = [];
  const warnings: string[] = [];
  let prev: {name: string; rgb: Buffer} | null = null;
  for (const name of names) {
    try {
      const {rgb} = decodePngToRgb(await readFile(join(framesDir, name)));
      const {mean, stddev} = frameStats(rgb);
      const flat = stddev < 4;
      let duplicateOf: string | null = null;
      if (prev && frameDiff(prev.rgb, rgb) < 1) duplicateOf = prev.name;
      frames.push({name, meanBrightness: Math.round(mean * 10) / 10, stddev: Math.round(stddev * 10) / 10, flat, duplicateOf});
      if (flat) warnings.push(`Khung “${name}” gần như một màu (độ lệch sáng ${stddev.toFixed(1)}) — có thể thiếu lớp hình ảnh, xem lại contact sheet.`);
      if (duplicateOf) warnings.push(`Khung “${name}” gần như giống hệt khung “${duplicateOf}” — có thể hai cảnh dùng chung một ảnh, kiểm tra xem có phải lặp hình không.`);
      prev = {name, rgb};
    } catch (error) {
      warnings.push(`Không đọc được khung “${name}” để kiểm tra: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!names.length) warnings.push('Không có khung đại diện nào trong thư mục frames/ — chưa kiểm được hình ảnh từ contact sheet.');
  return {framesChecked: frames.length, frames, warnings};
}

// --- Checklist cần mắt người ---------------------------------------------------
// Những thứ máy không đo được thành thật: liệt kê rõ để người duyệt tự xem
// contact sheet + video, không bịa điểm số.
export interface HumanReviewItem {topic: string; detail: string; sceneId?: string}

export function humanReviewChecklist(film: Film, visualWarnings: string[]): HumanReviewItem[] {
  const items: HumanReviewItem[] = [];
  for (const shot of film.shots) {
    items.push({topic: 'Bố cục & nhân vật', sceneId: shot.id,
      detail: `Cảnh ${shot.id} (${shot.location}, góc ${shot.shot}): xem khung đại diện — nhân vật có rõ không, có bị cắt khỏi khung không, nền có hợp bối cảnh không?`});
  }
  items.push({topic: 'Ánh sáng', detail: 'Xem các khung đại diện: ánh sáng có hợp bối cảnh (đêm/neon/cửa sổ/điện thoại) không, có cảnh nào tối đến mức không thấy nhân vật không?'});
  items.push({topic: 'Chuyển cảnh', detail: 'Xem video: các cảnh nối nhau có mượt không, có chỗ nào cắt đột ngột hoặc lặp hình không?'});
  items.push({topic: 'Phụ đề', detail: 'Xem video: phụ đề có dễ đọc không, có che mặt nhân vật hay rơi vào vùng UI TikTok không?'});
  if (visualWarnings.length) {
    items.push({topic: 'Cảnh báo hình ảnh cần xem lại', detail: visualWarnings.join(' ')});
  }
  return items;
}

// --- Báo cáo QC tổng hợp -------------------------------------------------------
export interface TechnicalResult {
  pass: boolean; checks: Record<string, boolean>;
  width?: number; height?: number; duration?: number; fps?: string; durationExpected?: number;
  peakDbPreEncode?: number; encodedPeakDb?: number; spokenClips?: number; cueCount?: number;
  samples?: number; blackSamples?: number; movingSamples?: number;
  brightness?: number[]; frameDiff?: number[];
  artistic?: unknown;
}

export interface QualityReport {
  pass: boolean;
  checks: Record<string, boolean>;
  /** Check bắt buộc nào fail — video không được coi là thành công khi còn mục này. */
  mandatoryFailed: string[];
  warnings: string[];
  storyboard: StoryboardResult;
  subtitles: {errors: string[]; warnings: string[]};
  visual: {framesChecked: number; frames: FrameMetric[]; longestFrozenSec: number; meanBrightness: number; darkSamples: number; warnings: string[]};
  humanReview: HumanReviewItem[];
  audioWarnings: string[];
  assetWarnings: string[];
  width?: number; height?: number; duration?: number; fps?: string; durationExpected?: number;
  peakDbPreEncode?: number; encodedPeakDb?: number; spokenClips?: number; cueCount?: number;
  samples?: number; blackSamples?: number; movingSamples?: number; artistic?: unknown;
}

export interface QualityInput {
  file: string;
  film: Film;
  audio: {peakDb: number; spokenClips: number; report?: {warnings?: string[]}};
  technical: TechnicalResult;
  framesDir: string;
  assetWarnings?: string[];
  preview: boolean;
}

/**
 * Ghép kết quả kỹ thuật (verifyMedia) + storyboard + phụ đề + hình ảnh
 * thành một báo cáo QC. `pass` chỉ đúng khi mọi check bắt buộc pass:
 * kỹ thuật (kể cả không đứng yên), storyboard không lỗi, phụ đề không lỗi.
 * Cảnh báo và mục cần mắt người không làm fail.
 */
export async function runQualityControl(input: QualityInput): Promise<QualityReport> {
  const {film, technical} = input;
  const storyboard = validateStoryboard(film.story);
  const subErrors: string[] = [];
  const subWarnings: string[] = [];
  for (const shot of film.shots) {
    const checked = checkCuesForQc(shot);
    subErrors.push(...checked.errors);
    subWarnings.push(...checked.warnings);
    const lines = Math.max(1, ...shot.cues.map(c => c.text.split('\n').length));
    subWarnings.push(...subtitleSafeZoneWarnings(lines, film.subtitlePosition ?? 'bottom', shot.id));
  }
  const stats: FrameStats = {
    brightness: technical.brightness ?? [],
    frameDiff: technical.frameDiff ?? [],
    sampleFps: 4,
  };
  const longestFrozenSec = longestStaticRunSec(stats);
  const mean = meanBrightness(stats);
  const darkSamples = stats.brightness.filter(v => v < 8).length;
  const contact = await inspectContactFrames(input.framesDir);
  const visualWarnings: string[] = [...contact.warnings];
  if (longestFrozenSec >= 3) {
    visualWarnings.push(`Video đứng yên ${longestFrozenSec.toFixed(1)}s liên tục — kiểm tra xem có phải khung hình bị kẹt không (đo ở 4 mẫu/giây).`);
  } else if (longestFrozenSec >= 1.5) {
    visualWarnings.push(`Video đứng yên ${longestFrozenSec.toFixed(1)}s — xem lại đoạn đó có phải cảnh tĩnh chủ đích không.`);
  }
  if (mean > 0 && mean < 12) visualWarnings.push(`Video trung bình quá tối (độ sáng trung bình ${mean.toFixed(1)}/255) — xem lại ánh sáng các cảnh.`);
  if (darkSamples > 0) visualWarnings.push(`Có ${darkSamples} mẫu khung gần như đen hoàn toàn.`);
  const checks: Record<string, boolean> = {
    ...technical.checks,
    noFrozenFrames: longestFrozenSec < 3,
    storyboardValid: storyboard.errors.length === 0,
    subtitlesValid: subErrors.length === 0,
  };
  const mandatoryFailed: string[] = [
    ...Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name),
  ];
  const audioWarnings = input.audio.report?.warnings ?? [];
  const assetWarnings = input.assetWarnings ?? [];
  const warnings = [...storyboard.warnings, ...subWarnings, ...visualWarnings, ...audioWarnings, ...assetWarnings];
  return {
    pass: mandatoryFailed.length === 0,
    checks, mandatoryFailed, warnings,
    storyboard, subtitles: {errors: subErrors, warnings: subWarnings},
    visual: {framesChecked: contact.framesChecked, frames: contact.frames, longestFrozenSec: Math.round(longestFrozenSec * 10) / 10,
      meanBrightness: Math.round(mean * 10) / 10, darkSamples, warnings: visualWarnings},
    humanReview: humanReviewChecklist(film, visualWarnings),
    audioWarnings, assetWarnings,
    width: technical.width, height: technical.height, duration: technical.duration,
    fps: technical.fps, durationExpected: technical.durationExpected,
    peakDbPreEncode: technical.peakDbPreEncode, encodedPeakDb: technical.encodedPeakDb,
    spokenClips: technical.spokenClips, cueCount: technical.cueCount,
    samples: technical.samples, blackSamples: technical.blackSamples,
    movingSamples: technical.movingSamples, artistic: technical.artistic,
  };
}
