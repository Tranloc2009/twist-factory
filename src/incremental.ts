// Render tăng dần (Phase H) — cache theo NỘI DUNG, không tin timestamp.
// Mỗi cảnh có một hash SHA-256 từ toàn bộ dữ liệu quyết định hình ảnh của
// cảnh đó; đổi thứ gì thì chỉ dựng lại phần phụ thuộc vào thứ đó:
//   - đổi nền/nhân vật/góc máy của 1 cảnh → chỉ dựng lại cảnh đó;
//   - đổi text phụ đề → chỉ dựng lại cảnh chứa cue đó (phụ đề burn-in theo cảnh);
//   - đổi volume nhạc → chỉ trộn lại audio + mux, dùng lại toàn bộ video;
//   - đổi 1 bản thu giọng → trộn lại audio + dựng lại cảnh dùng giọng đó;
//   - đổi tiêu đề cover → chỉ làm lại cover.
// Segment video được lưu chung trong data/render-cache, key bằng hash nên
// job mới (dựng lại sau khi sửa project) dùng lại được segment của job cũ.
import {createHash} from 'node:crypto';
import {access,mkdir,readFile,readdir,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {dataDir,loadJson,saveJson} from './io.ts';
import type {Film,Shot,Story} from './schema.ts';
import {storyHash} from './manifest.ts';
import {machineProfile} from './machine.ts';

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** JSON ổn định: sort key đệ quy để cùng một nội dung luôn cho cùng một hash. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
}

export function hashJson(value: unknown): string {
  return sha256Hex(canonical(value));
}

export interface RenderSettings {
  quality: 'preview' | 'standard' | 'high';
  fps: 30 | 60;
  preview: boolean;
  crf: number;
}

/** Thu gọn visual của nhân vật thành hash: ảnh data URI chỉ giữ hash SHA-256
 *  (16 ký tự đầu) để plan.json không phình to, nhưng vẫn đổi hash khi ảnh đổi. */
function visualDigest(visual: NonNullable<Film['visuals']>[string]): unknown {
  const actors: Record<string, unknown> = {};
  for (const [id, actor] of Object.entries(visual.actors ?? {})) {
    if (actor.mode === 'svg') actors[id] = {mode: 'svg'};
    else if (actor.mode === 'png') actors[id] = {mode: 'png', image: sha256Hex(actor.image).slice(0, 16), width: actor.width, height: actor.height};
    else if (actor.mode === 'layered') actors[id] = {mode: 'layered', layers: actor.layers.map(l => ({part: l.part, image: sha256Hex(l.image).slice(0, 16), width: l.width, height: l.height}))};
    else if (actor.mode === 'sprite') actors[id] = {mode: 'sprite', image: sha256Hex(actor.image).slice(0, 16), width: actor.width, height: actor.height, cols: actor.cols, rows: actor.rows, frameFps: actor.frameFps};
    else actors[id] = {mode: 'video', url: actor.url};
  }
  return {
    background: visual.background ? sha256Hex(visual.background).slice(0, 16) : null,
    midground: visual.midground ? sha256Hex(visual.midground).slice(0, 16) : null,
    foreground: visual.foreground ? sha256Hex(visual.foreground).slice(0, 16) : null,
    overlays: (visual.overlays ?? []).map(o => sha256Hex(o).slice(0, 16)),
    actors,
    parallax: visual.parallax ?? null,
    lighting: visual.lighting ?? null,
  };
}

/**
 * Toàn bộ dữ liệu quyết định hình ảnh của một cảnh: kịch bản cảnh, cue phụ
 * đề (text + timing + người nói), visual đã phân giải, preset/font/vị trí
 * phụ đề, nền chung của phim, fps/crf/quality. Đổi bất kỳ trường nào thì
 * hash đổi theo — cảnh đó phải dựng lại.
 */
export function sceneVideoInputs(film: Film, shot: Shot, settings: RenderSettings): Record<string, unknown> {
  const visual = film.visuals?.[shot.id];
  return {
    scene: {
      id: shot.id, location: shot.location, actors: shot.actors, props: shot.props,
      shot: shot.shot, move: shot.move, light: shot.light, weather: shot.weather,
      narration: shot.narration, dialogue: shot.dialogue, sounds: shot.sounds,
      music: shot.music, transition: shot.transition, beat: shot.beat,
      subtitle: shot.subtitle ?? null, visual: shot.visual,
    },
    cues: shot.cues.map(c => ({start: c.start, end: c.end, text: c.text, speaker: c.speaker ?? null})),
    visual: visual ? visualDigest(visual) : null,
    filmBackground: film.background ? sha256Hex(film.background).slice(0, 16) : null,
    subtitlePreset: film.story.subtitleStyle,
    subtitleFont: film.subtitleFontFamily ?? null,
    subtitlePosition: film.subtitlePosition ?? 'bottom',
    fps: settings.fps, crf: settings.crf, quality: settings.quality,
  };
}

export function sceneVideoHash(film: Film, shot: Shot, settings: RenderSettings): string {
  return hashJson(sceneVideoInputs(film, shot, settings));
}

// --- So sánh input cũ/mới để nói rõ "đổi cái gì" --------------------------------
const INPUT_LABELS: Record<string, string> = {
  'scene.location': 'bối cảnh', 'scene.actors': 'nhân vật/hành động', 'scene.props': 'đạo cụ',
  'scene.shot': 'góc máy', 'scene.move': 'chuyển động máy', 'scene.light': 'ánh sáng cảnh',
  'scene.weather': 'thời tiết', 'scene.narration': 'lời kể', 'scene.dialogue': 'thoại',
  'scene.sounds': 'hiệu ứng âm thanh', 'scene.music': 'nhạc cảnh', 'scene.transition': 'chuyển cảnh',
  'scene.beat': 'nhịp cảnh', 'scene.subtitle': 'phụ đề gốc', 'scene.visual': 'chỉ dẫn hình ảnh',
  cues: 'phụ đề (text/timing)', visual: 'asset hình ảnh (nền/nhân vật)',
  filmBackground: 'ảnh nền chung', subtitlePreset: 'preset phụ đề', subtitleFont: 'font phụ đề',
  subtitlePosition: 'vị trí phụ đề', fps: 'fps xuất', crf: 'chất lượng mã hoá', quality: 'preset chất lượng',
};

/** Liệt kê các trường đã đổi giữa 2 snapshot input của cùng một cảnh. */
export function diffSceneInputs(prev: Record<string, unknown>, next: Record<string, unknown>): string[] {
  const changed: string[] = [];
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (canonical(prev[key]) === canonical(next[key])) continue;
    if (key === 'scene') {
      const sub = new Set([...Object.keys((prev.scene ?? {}) as object), ...Object.keys((next.scene ?? {}) as object)]);
      for (const field of sub) {
        const a = (prev.scene as Record<string, unknown> | undefined)?.[field];
        const b = (next.scene as Record<string, unknown> | undefined)?.[field];
        if (canonical(a) !== canonical(b)) changed.push(INPUT_LABELS['scene.' + field] ?? 'kịch bản cảnh (' + field + ')');
      }
    } else {
      changed.push(INPUT_LABELS[key] ?? key);
    }
  }
  return changed;
}

// --- Render plan ------------------------------------------------------------------
export interface ScenePlan {
  sceneId: string; hash: string; cached: boolean; reason: string;
  inputs: Record<string, unknown>;
}
export interface RenderPlan {
  /** reuse: toàn bộ video dùng lại. segments: chỉ dựng lại cảnh chưa có cache. full: dựng lại toàn phim. */
  video: 'reuse' | 'segments' | 'full';
  scenes: ScenePlan[];
  reused: number;
  toRender: number;
  /** Hash chung của toàn bộ video — cover dùng để biết video có đổi không. */
  videoHash: string;
  summary: string[];
  snapshot: {scenes: Record<string, {hash: string; inputs: Record<string, unknown>}>};
}

export interface PlanOptions {
  /** Snapshot plan.json của lần chạy trước (cùng job) — để giải thích "đổi cái gì". */
  prevSnapshot?: {scenes?: Record<string, {hash: string; inputs: Record<string, unknown>}>} | null;
  cacheBase?: string;
}

/**
 * Lập kế hoạch dựng: tra cache theo hash từng cảnh. Không tin timestamp —
 * chỉ hash nội dung quyết định dùng lại hay dựng lại.
 */
export async function planRender(film: Film, settings: RenderSettings, opts: PlanOptions = {}): Promise<RenderPlan> {
  const scenes: ScenePlan[] = [];
  for (const shot of film.shots) {
    const inputs = sceneVideoInputs(film, shot, settings);
    const hash = hashJson(inputs);
    const cached = (await lookupSegment(hash, opts.cacheBase)) !== null;
    let reason: string;
    if (cached) {
      reason = 'Đã có trong cache — dùng lại segment đã dựng.';
    } else if (opts.prevSnapshot?.scenes?.[shot.id]) {
      const prev = opts.prevSnapshot.scenes[shot.id];
      if (prev.hash === hash) reason = 'Hash không đổi nhưng segment trong cache đã mất — dựng lại.';
      else {
        const changed = diffSceneInputs(prev.inputs, inputs);
        reason = 'Dựng lại vì đổi ' + (changed.length ? changed.join(', ') : 'nội dung cảnh') + '.';
      }
    } else {
      reason = 'Chưa có trong cache — dựng mới.';
    }
    scenes.push({sceneId: shot.id, hash, cached, reason, inputs});
  }
  const reused = scenes.filter(s => s.cached).length;
  const toRender = scenes.length - reused;
  const video: RenderPlan['video'] = toRender === 0 ? 'reuse' : reused > 0 ? 'segments' : 'full';
  const videoHash = sha256Hex(scenes.map(s => s.hash).join('|'));
  const summary: string[] = [];
  if (video === 'reuse') summary.push(`Render tăng dần: dùng lại toàn bộ video (${reused}/${scenes.length} cảnh đã có trong cache).`);
  else if (video === 'segments') summary.push(`Render tăng dần: dùng lại ${reused}/${scenes.length} cảnh từ cache, chỉ dựng lại ${toRender} cảnh: ${scenes.filter(s => !s.cached).map(s => s.sceneId).join(', ')}.`);
  else summary.push(`Render tăng dần: chưa có cảnh nào trong cache — dựng lại toàn phim (${scenes.length} cảnh).`);
  for (const scene of scenes.filter(s => !s.cached)) summary.push(`Cảnh ${scene.sceneId}: ${scene.reason}`);
  return {
    video, scenes, reused, toRender, videoHash, summary,
    snapshot: {scenes: Object.fromEntries(scenes.map(s => [s.sceneId, {hash: s.hash, inputs: s.inputs}]))},
  };
}

// --- Hash đầu vào audio ------------------------------------------------------------
export interface AudioInputs {
  story: Story;
  voiceProvider: string;
  characterVoices?: [string, string][];
  audioConfig?: unknown;
  subtitleEdits?: unknown;
  /** Nhạc/SFX import: mã asset + hash SHA-256 của file trong Thư viện. */
  musicAsset?: {id: string; sha256: string} | null;
  sfxAssets?: {id: string; sha256: string}[];
  /** Audio WAV import theo cảnh: mã cảnh + hash file. */
  audioImports?: {sceneId: string; sha256: string}[];
  pacingProfile?: string;
}

/**
 * Hash đầu vào của bản trộn audio. Đổi giọng, volume, nhạc, SFX, phụ đề sửa
 * tay hay audio import thì hash đổi → trộn lại; không đổi thì dùng lại mix.wav.
 */
export function audioInputHash(inputs: AudioInputs): string {
  return hashJson({
    story: storyHash(inputs.story),
    voiceProvider: inputs.voiceProvider,
    characterVoices: (inputs.characterVoices ?? []).sort(),
    audioConfig: inputs.audioConfig ?? null,
    subtitleEdits: inputs.subtitleEdits ?? null,
    musicAsset: inputs.musicAsset ?? null,
    sfxAssets: (inputs.sfxAssets ?? []).sort((a, b) => a.id.localeCompare(b.id)),
    audioImports: (inputs.audioImports ?? []).sort((a, b) => a.sceneId.localeCompare(b.sceneId)),
    pacingProfile: inputs.pacingProfile ?? null,
  });
}

/** Hash đầu vào của cover: đổi tiêu đề/màu/vị trí/khung/font hay video đổi thì làm lại cover. */
export function coverHash(input: {title: string; color: string; position: string; frameSeconds?: number; fontAssetId?: string; videoHash: string}): string {
  return hashJson(input);
}

// --- Segment cache (content-addressed, dùng chung giữa các job) --------------------
export const RENDER_CACHE_MAX_BYTES = 2 * 1024 ** 3; // 2 GB — mặc định khi không đặt env.

/** Giới hạn cache segment thật đang dùng (Phase J): mặc định 2 GB, ghi đè bằng TWIST_CACHE_MAX_GB (0,5–16). */
export function renderCacheMaxBytes(): number {
  return machineProfile().cacheMaxBytes;
}

export function renderCacheDir(base: string = dataDir): string {
  return join(base, 'render-cache', 'segments');
}

export interface CacheEntry {sceneId: string; frames: number; bytes: number; createdAt: string; lastUsedAt: string}

async function readCacheIndex(base: string = dataDir): Promise<Record<string, CacheEntry>> {
  return loadJson<Record<string, CacheEntry>>(join(base, 'render-cache', 'index.json'), {});
}

async function writeCacheIndex(index: Record<string, CacheEntry>, base: string = dataDir): Promise<void> {
  await saveJson(join(base, 'render-cache', 'index.json'), index);
}

/** Trả đường dẫn segment trong cache nếu hash đã có, ngược lại null. */
export async function lookupSegment(hash: string, base: string = dataDir): Promise<string | null> {
  const path = join(renderCacheDir(base), hash + '.mp4');
  if (!(await access(path).then(() => true, () => false))) return null;
  const index = await readCacheIndex(base);
  if (index[hash]) {
    index[hash].lastUsedAt = new Date().toISOString();
    await writeCacheIndex(index, base).catch(() => {});
  }
  return path;
}

/** Lưu segment vừa dựng vào cache (ghi qua file tạm + rename để không lưu file dở). */
export async function storeSegment(hash: string, sceneId: string, frames: number, tmpPath: string, base: string = dataDir): Promise<string> {
  const dir = renderCacheDir(base);
  await mkdir(dir, {recursive: true});
  const dest = join(dir, hash + '.mp4');
  const bytes = (await stat(tmpPath)).size;
  await rename(tmpPath, dest);
  const index = await readCacheIndex(base);
  const now = new Date().toISOString();
  index[hash] = {sceneId, frames, bytes, createdAt: index[hash]?.createdAt ?? now, lastUsedAt: now};
  await writeCacheIndex(index, base);
  await pruneRenderCache(renderCacheMaxBytes(), base);
  return dest;
}

/** Xoá segment cũ nhất (theo lastUsedAt) khi cache vượt giới hạn. */
export async function pruneRenderCache(maxBytes: number = renderCacheMaxBytes(), base: string = dataDir): Promise<{removed: number; freedBytes: number}> {
  const index = await readCacheIndex(base);
  let total = Object.values(index).reduce((n, e) => n + e.bytes, 0);
  let removed = 0, freedBytes = 0;
  if (total <= maxBytes) return {removed, freedBytes};
  const ordered = Object.entries(index).sort(([, a], [, b]) => a.lastUsedAt.localeCompare(b.lastUsedAt));
  for (const [hash, entry] of ordered) {
    if (total <= maxBytes) break;
    await rm(join(renderCacheDir(base), hash + '.mp4'), {force: true});
    delete index[hash];
    total -= entry.bytes; freedBytes += entry.bytes; removed++;
  }
  await writeCacheIndex(index, base);
  return {removed, freedBytes};
}

export async function renderCacheStats(base: string = dataDir): Promise<{segments: number; bytes: number; maxBytes: number}> {
  const index = await readCacheIndex(base);
  const entries = Object.values(index);
  return {segments: entries.length, bytes: entries.reduce((n, e) => n + e.bytes, 0), maxBytes: renderCacheMaxBytes()};
}

/** Đọc hash file — dùng cho audio WAV import (file nhỏ, đọc hết vào RAM). */
export async function fileSha256(path: string): Promise<string> {
  return sha256Hex(await readFile(path));
}

/** Liệt kê file segment còn tồn tại trong cache (để dọn dẹp/kiểm tra). */
export async function listCachedSegments(base: string = dataDir): Promise<string[]> {
  return (await readdir(renderCacheDir(base)).catch(() => [] as string[]))
    .filter(n => n.endsWith('.mp4')).sort();
}
