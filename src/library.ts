// Thư viện tài nguyên (Phase C) — kho asset thật, lưu trong data/library/
// (data/ đã nằm trong .gitignore nên dữ liệu người dùng không lên Git).
// Mọi file nhập vào đều được kiểm tra bằng magic bytes (không tin đuôi file),
// đo kích thước/thời lượng bằng parser thuần Node, sanitize SVG, và chống
// trùng bằng SHA-256. Không gọi API hay tải gì từ mạng.
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {assetCategories} from './manifest.ts';
import type {AssetCategory} from './manifest.ts';

export const libraryDir = join(dataDir, 'library');
const indexFile = join(libraryDir, 'index.json');

export const fileTypes = ['png', 'jpg', 'jpeg', 'webp', 'svg', 'mp4', 'webm', 'wav', 'mp3', 'm4a', 'ogg', 'woff', 'woff2', 'ttf', 'otf'] as const;
export type FileType = typeof fileTypes[number];

/** Loại file cho phép theo từng danh mục. Font và video/audio tách riêng. */
export const categoryFileTypes: Record<AssetCategory, FileType[]> = {
  character: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  'character-expression': ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  'character-pose': ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  background: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  midground: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  foreground: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  prop: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  overlay: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
  video: ['mp4', 'webm'],
  voice: ['wav', 'mp3', 'm4a', 'ogg'],
  music: ['wav', 'mp3', 'm4a', 'ogg'],
  sfx: ['wav', 'mp3', 'm4a', 'ogg'],
  font: ['woff', 'woff2', 'ttf', 'otf'],
};
const imageTypes: FileType[] = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
const videoTypes: FileType[] = ['mp4', 'webm'];
const audioTypes: FileType[] = ['wav', 'mp3', 'm4a', 'ogg'];

/** Giới hạn kích thước theo nhóm file — báo rõ khi vượt, không cắt lặng. */
export const maxAssetBytes = (fileType: FileType): number =>
  imageTypes.includes(fileType) ? 8 * 1024 * 1024
  : videoTypes.includes(fileType) ? 64 * 1024 * 1024
  : audioTypes.includes(fileType) ? 32 * 1024 * 1024
  : 8 * 1024 * 1024;
/** Ảnh dùng trong render được nhúng dạng data URI — giới hạn để inputProps không phình quá lớn. */
export const maxRenderImageBytes = 4 * 1024 * 1024;

export const categoryNames: Record<AssetCategory, string> = {
  character: 'Nhân vật', 'character-expression': 'Biểu cảm', 'character-pose': 'Tư thế',
  background: 'Ảnh nền', midground: 'Trung cảnh', foreground: 'Tiền cảnh', prop: 'Đạo cụ',
  overlay: 'Overlay', video: 'Footage', voice: 'Giọng', music: 'Nhạc', sfx: 'Hiệu ứng âm thanh', font: 'Font chữ',
};

export const libraryAssetSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(200),
  category: z.enum(assetCategories),
  fileType: z.enum(fileTypes),
  fileName: z.string().min(1).max(80),
  width: z.number().int().min(1).max(8192).optional(),
  height: z.number().int().min(1).max(8192).optional(),
  durationSec: z.number().min(0).max(3600).optional(),
  size: z.number().int().min(0),
  hasAlpha: z.boolean().default(false),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  characterId: z.string().min(1).max(60).optional(),
  source: z.enum(['import', 'builtin', 'user']).default('import'),
  license: z.string().max(200).default(''),
  commercialUse: z.enum(['yes', 'no', 'unknown']).default('unknown'),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.string(),
});
export type LibraryAsset = z.infer<typeof libraryAssetSchema>;

const mimeByType: Record<FileType, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4',
  ogg: 'audio/ogg', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};
export const assetMime = (asset: LibraryAsset): string => mimeByType[asset.fileType];

function isUuid(value: string): boolean {
  return /^[a-f0-9-]{36}$/.test(value);
}

export async function loadLibrary(): Promise<LibraryAsset[]> {
  const raw = await loadJson<unknown[]>(indexFile, []);
  const list: LibraryAsset[] = [];
  for (const item of raw) {
    const parsed = libraryAssetSchema.safeParse(item);
    if (parsed.success) list.push(parsed.data);
  }
  return list;
}
async function saveLibrary(list: LibraryAsset[]): Promise<void> {
  await mkdir(libraryDir, {recursive: true});
  await saveJson(indexFile, list);
}

/** Nhận dạng loại file bằng magic bytes — không tin đuôi file. SVG nhận dạng bằng nội dung text. */
export function detectFileType(buffer: Buffer, filename: string): FileType {
  const ext = filename.split('.').at(-1)?.toLowerCase() ?? '';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'wOFF') return 'woff';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'wOF2') return 'woff2';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'OTTO') return 'otf';
  if (buffer.length >= 4 && buffer[0] === 0x00 && buffer[1] === 0x01 && buffer[2] === 0x00 && buffer[3] === 0x00) return 'ttf';
  if (buffer.length >= 8 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm';
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buffer.toString('ascii', 8, 12);
    if (brand.startsWith('M4A') || brand === 'M4B ') return 'm4a';
    return 'mp4';
  }
  if (buffer.length >= 3 && (buffer.toString('ascii', 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) return 'mp3';
  if (ext === 'svg') {
    const text = buffer.toString('utf8', 0, Math.min(buffer.length, 4096)).replace(/^\uFEFF/, '').trim();
    if (/^(?:<\?xml[\s\S]*?\?>\s*)?<svg(?:\s|>)/i.test(text)) return 'svg';
  }
  throw Error('Không nhận dạng được loại file “' + filename + '”. Studio chỉ nhận PNG/JPG/WebP/SVG, MP4/WebM, WAV/MP3/M4A/OGG và font WOFF/WOFF2/TTF/OTF.');
}

// --- Đo kích thước ảnh (parser thuần Node, không thêm dependency) ------------

export function probePng(buffer: Buffer): {width: number; height: number; hasAlpha: boolean} {
  if (buffer.length < 33 || buffer.toString('ascii', 12, 16) !== 'IHDR') throw Error('Ảnh PNG không có chunk IHDR.');
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  const colorType = buffer[25];
  if (!width || !height || width > 8192 || height > 8192) throw Error('Kích thước PNG nằm ngoài 1–8192 pixel.');
  return {width, height, hasAlpha: colorType === 4 || colorType === 6};
}

export function probeJpeg(buffer: Buffer): {width: number; height: number; hasAlpha: boolean} {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) throw Error('File JPEG hỏng ở byte ' + offset + '.');
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buffer.readUInt16BE(offset + 5), width = buffer.readUInt16BE(offset + 7);
      if (!width || !height) throw Error('Không đọc được kích thước JPEG.');
      return {width, height, hasAlpha: false};
    }
    offset += 2 + length;
  }
  throw Error('Không tìm thấy khung SOF trong file JPEG.');
}

export function probeWebp(buffer: Buffer): {width: number; height: number; hasAlpha: boolean} {
  const fourcc = buffer.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    if (buffer.length < 30) throw Error('File WebP VP8X quá ngắn.');
    const width = buffer.readUIntLE(24, 3) + 1, height = buffer.readUIntLE(27, 3) + 1;
    return {width, height, hasAlpha: (buffer[20] & 0x10) !== 0};
  }
  if (fourcc === 'VP8L') {
    if (buffer.length < 25) throw Error('File WebP VP8L quá ngắn.');
    if (buffer[20] !== 0x2f) throw Error('File WebP lossless không đúng định dạng.');
    const width = (buffer[21] | ((buffer[22] & 0x3f) << 8)) + 1;
    const height = (((buffer[22] >> 6) | (buffer[23] << 2) | ((buffer[24] & 0x0f) << 10))) + 1;
    return {width, height, hasAlpha: true};
  }
  if (fourcc === 'VP8 ') {
    if (buffer.length < 30 || buffer.toString('ascii', 23, 26) !== '\x9d\x01\x2a') throw Error('File WebP lossy không đúng định dạng.');
    return {width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff, hasAlpha: false};
  }
  throw Error('Không đọc được kích thước WebP (chỉ hỗ trợ VP8/VP8L/VP8X).');
}

export function probeSvg(buffer: Buffer): {width?: number; height?: number; hasAlpha: boolean} {
  const text = buffer.toString('utf8');
  const num = (attr: string): number | undefined => {
    const match = text.match(new RegExp(attr + '\\s*=\\s*["\']([0-9]+(?:\\.[0-9]+)?)(?:px)?["\']', 'i'));
    return match ? Number(match[1]) : undefined;
  };
  const width = num('width'), height = num('height');
  return {
    ...(width && width >= 1 && width <= 8192 ? {width: Math.round(width)} : {}),
    ...(height && height >= 1 && height <= 8192 ? {height: Math.round(height)} : {}),
    hasAlpha: /opacity|fill-opacity|stop-opacity|rgba\(|transparent/i.test(text),
  };
}

// --- Đo thời lượng audio/video -------------------------------------------------

export function probeWav(buffer: Buffer): {durationSec: number} {
  if (buffer.length < 44) throw Error('File WAV quá ngắn.');
  let offset = 12, byteRate = 0, dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'fmt ' && offset + 16 <= buffer.length) byteRate = buffer.readUInt32LE(offset + 16);
    if (id === 'data') { dataSize = size; break; }
    offset += 8 + size;
  }
  if (!byteRate || !dataSize) throw Error('Không đọc được thời lượng WAV (thiếu chunk fmt/data).');
  return {durationSec: dataSize / byteRate};
}

export const mp3Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
export function probeMp3(buffer: Buffer): {durationSec: number} {
  let offset = buffer.toString('ascii', 0, 3) === 'ID3' ? 10 + (buffer[6] << 21) + (buffer[7] << 14) + (buffer[8] << 7) + buffer[9] : 0;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] === 0xff && (buffer[offset + 1] & 0xe0) === 0xe0) {
      const bitrate = mp3Bitrates[(buffer[offset + 2] >> 4) & 0x0f];
      if (bitrate) return {durationSec: (buffer.length * 8) / (bitrate * 1000)};
      throw Error('Không đọc được bitrate MP3.');
    }
    offset++;
    if (offset > 65536) break;
  }
  throw Error('Không tìm thấy khung MP3.');
}

/** Đọc box MP4/M4A: mvhd cho thời lượng, tkhd của track video cho kích thước. */
function walkBoxes(buffer: Buffer, start: number, end: number, visit: (type: string, contentStart: number, contentEnd: number) => void): void {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    let header = 8;
    if (size === 1) { size = Number(buffer.readBigUInt64BE(offset + 8)); header = 16; }
    else if (size === 0) size = end - offset;
    if (size < header || offset + size > end) break;
    visit(type, offset + header, offset + size);
    offset += size;
  }
}

export function probeMp4(buffer: Buffer): {width?: number; height?: number; durationSec?: number} {
  let durationSec: number | undefined;
  let width: number | undefined, height: number | undefined;
  walkBoxes(buffer, 0, buffer.length, (type, cs, ce) => {
    if (type !== 'moov') return;
    walkBoxes(buffer, cs, ce, (inner, ics, ice) => {
      if (inner === 'mvhd') {
        const version = buffer[ics];
        const timescale = version === 1 ? buffer.readUInt32BE(ics + 20) : buffer.readUInt32BE(ics + 12);
        const duration = version === 1 ? Number(buffer.readBigUInt64BE(ics + 24)) : buffer.readUInt32BE(ics + 16);
        if (timescale > 0) durationSec = duration / timescale;
      }
      if (inner === 'trak') {
        walkBoxes(buffer, ics, ice, (track, tcs, tce) => {
          if (track !== 'tkhd' || width !== undefined) return;
          const version = buffer[tcs];
          const wOff = version === 1 ? 88 : 76, hOff = version === 1 ? 92 : 80;
          if (tce - tcs >= hOff + 4) {
            width = buffer.readUInt32BE(tcs + wOff) / 65536;
            height = buffer.readUInt32BE(tcs + hOff) / 65536;
          }
        });
      }
    });
  });
  return {width, height, durationSec};
}

/** Đọc EBML tối thiểu cho WebM: Duration + TimestampScale trong Info, PixelWidth/Height trong Track. */
export function probeWebm(buffer: Buffer): {width?: number; height?: number; durationSec?: number} {
  // EBML: ID giữ nguyên cả bit đánh dấu độ dài (là một phần của mã ID),
  // còn size thì bỏ bit đó đi. Hai cách đọc khác nhau nên tách riêng.
  const readId = (offset: number): {value: number; length: number} | undefined => {
    if (offset >= buffer.length) return undefined;
    const first = buffer[offset];
    const length = first >= 0x80 ? 1 : first >= 0x40 ? 2 : first >= 0x20 ? 3 : first >= 0x10 ? 4 : 0;
    if (!length || offset + length > buffer.length) return undefined;
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + buffer[offset + i];
    return {value, length};
  };
  const readVint = (offset: number): {value: number; length: number; unknown: boolean} | undefined => {
    if (offset >= buffer.length) return undefined;
    const first = buffer[offset];
    const length = first >= 0x80 ? 1 : first >= 0x40 ? 2 : first >= 0x20 ? 3 : first >= 0x10 ? 4 : first >= 0x08 ? 5 : first >= 0x04 ? 6 : first >= 0x02 ? 7 : 8;
    if (offset + length > buffer.length) return undefined;
    // Size "unknown" = mọi bit dữ liệu đều là 1 (WebM thật hay dùng cho Segment).
    const unknown = (first & (0xff >> length)) === (0xff >> length) && buffer.subarray(offset + 1, offset + length).every(b => b === 0xff);
    let value = first & (0xff >> length);
    for (let i = 1; i < length; i++) value = value * 256 + buffer[offset + i];
    return {value, length, unknown};
  };
  let timestampScale = 1000000, duration: number | undefined, width: number | undefined, height: number | undefined;
  // Số nguyên EBML có độ dài theo element (PixelWidth thường chỉ 2 byte) — đọc đúng số byte đó.
  const readUint = (start: number, end: number): number => {
    let value = 0;
    for (let i = start; i < end; i++) value = value * 256 + buffer[i];
    return value;
  };
  const scan = (start: number, end: number, depth: number): void => {
    if (depth > 6) return;
    let offset = start;
    while (offset + 2 <= end) {
      const id = readId(offset);
      if (!id) return;
      const size = readVint(offset + id.length);
      if (!size) return;
      const dataStart = offset + id.length + size.length;
      const dataEnd = size.unknown ? end : Math.min(end, dataStart + size.value);
      if (dataEnd > buffer.length) return;
      if (id.value === 0x2ad7b1) timestampScale = readUint(dataStart, dataEnd);
      else if (id.value === 0x4489 && dataEnd - dataStart === 8) duration = buffer.readDoubleBE(dataStart);
      else if (id.value === 0xb0) width = readUint(dataStart, dataEnd);
      else if (id.value === 0xba) height = readUint(dataStart, dataEnd);
      else if ([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0].includes(id.value)) scan(dataStart, dataEnd, depth + 1);
      offset = dataEnd;
    }
  };
  scan(0, Math.min(buffer.length, 1024 * 1024), 0);
  return {width, height, durationSec: duration !== undefined ? (duration * timestampScale) / 1e9 : undefined};
}

export function probeOgg(buffer: Buffer): {durationSec?: number} {
  let sampleRate: number | undefined, lastGranule = 0;
  let offset = 0;
  while (true) {
    const at = buffer.indexOf('OggS', offset);
    if (at < 0 || at + 27 > buffer.length) break;
    const granule = Number(buffer.readBigInt64LE(at + 6));
    if (granule > 0) lastGranule = granule;
    const segments = buffer[at + 26];
    const dataStart = at + 27 + segments;
    if (sampleRate === undefined && dataStart + 16 <= buffer.length && buffer.toString('ascii', dataStart, dataStart + 7) === '\x01vorbis') {
      sampleRate = buffer.readUInt32LE(dataStart + 12);
    }
    let dataLen = 0;
    for (let i = 0; i < segments; i++) dataLen += buffer[at + 27 + i];
    offset = dataStart + dataLen;
  }
  if (!sampleRate || !lastGranule) return {};
  return {durationSec: lastGranule / sampleRate};
}

// --- Sanitize SVG ----------------------------------------------------------------
// Bỏ hẳn các thành phần nguy hiểm thay vì chỉ từ chối file: script/style,
// foreignObject, iframe, image, a, video, audio, animate/set, thẻ use trỏ
// ra ngoài, thuộc tính sự kiện on*, href không bắt đầu bằng #, url() ngoài,
// javascript:, khai báo DOCTYPE/ENTITY và xml-stylesheet. SVG sau khi lọc
// phải còn thẻ <svg> hợp lệ, nếu không sẽ bị từ chối.
export function sanitizeSvg(text: string): {svg: string; removed: number} {
  let removed = 0;
  let out = text.replace(/^\uFEFF/, '');
  const count = (re: RegExp): void => { removed += out.match(re)?.length ?? 0; };
  count(/<!DOCTYPE[^>]*>/gi); out = out.replace(/<!DOCTYPE[^>]*>/gi, '');
  count(/<!ENTITY[^>]*>/gi); out = out.replace(/<!ENTITY[^>]*>/gi, '');
  count(/<\?xml-stylesheet[\s\S]*?\?>/gi); out = out.replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, '');
  for (const tag of ['script', 'style', 'foreignObject', 'iframe', 'image', 'video', 'audio', 'animate', 'animateTransform', 'animateMotion', 'set', 'metadata']) {
    const re = new RegExp('<' + tag + '\\b[\\s\\S]*?</' + tag + '>|<' + tag + '\\b[^>]*/>', 'gi');
    count(re); out = out.replace(re, '');
  }
  count(/<a\b[\s\S]*?<\/a>|<a\b[^>]*\/>/gi); out = out.replace(/<a\b[\s\S]*?<\/a>|<a\b[^>]*\/>/gi, '');
  count(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi);
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  count(/\s+(?:xlink:)?href\s*=\s*(["'])(?!#)[^"']*\1/gi);
  out = out.replace(/\s+(?:xlink:)?href\s*=\s*(["'])(?!#)[^"']*\1/gi, '');
  count(/url\(\s*['"]?(?!#)[^)'"]+['"]?\s*\)/gi);
  out = out.replace(/url\(\s*['"]?(?!#)[^)'"]+['"]?\s*\)/gi, 'none');
  count(/javascript\s*:/gi); out = out.replace(/javascript\s*:/gi, '');
  out = out.trim();
  if (!/^(?:<\?xml[\s\S]*?\?>\s*)?<svg(?:\s|>)/i.test(out) || !/<\/svg>\s*$/i.test(out)) {
    throw Error('SVG không hợp lệ sau khi lọc bỏ thành phần nguy hiểm.');
  }
  return {svg: out, removed};
}

// --- Nhập / đọc / xóa asset ------------------------------------------------------

export interface ImportAssetInput {
  buffer: Buffer;
  filename: string;
  category: AssetCategory;
  tags?: string[];
  characterId?: string;
  source?: 'import' | 'builtin' | 'user';
  license?: string;
  commercialUse?: 'yes' | 'no' | 'unknown';
}

export async function importAsset(input: ImportAssetInput): Promise<{asset: LibraryAsset; duplicate: boolean}> {
  const {buffer, filename, category} = input;
  if (!buffer.length) throw Error('File trống, không nhập được.');
  const fileType = detectFileType(buffer, filename);
  if (!categoryFileTypes[category].includes(fileType)) {
    throw Error(`Danh mục “${categoryNames[category]}” không nhận file .${fileType}. Chỉ nhận: ${categoryFileTypes[category].join(', ')}.`);
  }
  const limit = fileType === 'svg' ? 2 * 1024 * 1024 : maxAssetBytes(fileType);
  if (buffer.length > limit) throw Error(`File “${filename}” nặng ${(buffer.length / 1048576).toFixed(1)} MB, vượt giới hạn ${(limit / 1048576).toFixed(0)} MB cho loại này.`);
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const list = await loadLibrary();
  const existing = list.find(a => a.sha256 === sha256);
  if (existing) {
    // File trùng: trỏ về asset cũ, nhưng bổ sung thông tin mới nếu asset cũ chưa có
    // (vd: lần nhập sau mới gắn nhân vật hoặc thêm tag).
    let changed = false;
    if (!existing.characterId && input.characterId) { existing.characterId = input.characterId; changed = true; }
    const newTags = (input.tags ?? []).map(t => t.trim()).filter(Boolean).filter(t => !existing.tags.includes(t));
    if (newTags.length) { existing.tags = [...existing.tags, ...newTags].slice(0, 20); changed = true; }
    if (changed) await saveLibrary(list);
    return {asset: existing, duplicate: true};
  }

  let stored = buffer;
  let width: number | undefined, height: number | undefined, durationSec: number | undefined, hasAlpha = false;
  if (fileType === 'png') ({width, height, hasAlpha} = probePng(buffer));
  else if (fileType === 'jpg' || fileType === 'jpeg') ({width, height, hasAlpha} = probeJpeg(buffer));
  else if (fileType === 'webp') ({width, height, hasAlpha} = probeWebp(buffer));
  else if (fileType === 'svg') {
    const clean = sanitizeSvg(buffer.toString('utf8'));
    stored = Buffer.from(clean.svg, 'utf8');
    ({width, height, hasAlpha} = probeSvg(stored));
  } else if (fileType === 'wav') ({durationSec} = probeWav(buffer));
  else if (fileType === 'mp3') ({durationSec} = probeMp3(buffer));
  else if (fileType === 'mp4' || fileType === 'm4a') ({width, height, durationSec} = probeMp4(buffer));
  else if (fileType === 'webm') ({width, height, durationSec} = probeWebm(buffer));
  else if (fileType === 'ogg') ({durationSec} = probeOgg(buffer));

  const id = randomUUID();
  const fileName = id + '.' + fileType;
  await mkdir(libraryDir, {recursive: true});
  await writeFile(join(libraryDir, fileName), stored);
  const asset = libraryAssetSchema.parse({
    id, name: filename.split('/').at(-1) ?? filename, category, fileType, fileName,
    ...(width ? {width} : {}), ...(height ? {height} : {}), ...(durationSec !== undefined ? {durationSec: Math.round(durationSec * 100) / 100} : {}),
    size: stored.length, hasAlpha,
    tags: (input.tags ?? []).map(t => t.trim()).filter(Boolean).slice(0, 20),
    ...(input.characterId ? {characterId: input.characterId} : {}),
    source: input.source ?? 'import', license: input.license ?? '', commercialUse: input.commercialUse ?? 'unknown',
    sha256, createdAt: new Date().toISOString(),
  });
  list.push(asset);
  await saveLibrary(list);
  return {asset, duplicate: false};
}

export async function listAssets(filter: {category?: AssetCategory; tag?: string; characterId?: string; q?: string} = {}): Promise<LibraryAsset[]> {
  const list = await loadLibrary();
  const q = filter.q?.trim().toLowerCase();
  return list.filter(a =>
    (!filter.category || a.category === filter.category) &&
    (!filter.characterId || a.characterId === filter.characterId) &&
    (!filter.tag || a.tags.includes(filter.tag)) &&
    (!q || a.name.toLowerCase().includes(q) || a.tags.some(t => t.toLowerCase().includes(q))));
}

export async function getAsset(id: string): Promise<LibraryAsset> {
  if (!isUuid(id)) throw Error('Mã asset không hợp lệ.');
  const found = (await loadLibrary()).find(a => a.id === id);
  if (!found) throw Error('Không tìm thấy asset. Có thể asset đã bị xóa.');
  return found;
}

export async function findAssetByName(name: string): Promise<LibraryAsset | undefined> {
  const lower = name.trim().toLowerCase();
  return (await loadLibrary()).find(a => a.name.toLowerCase() === lower || a.fileName === name);
}

export async function readAssetFile(id: string): Promise<{asset: LibraryAsset; buffer: Buffer}> {
  const asset = await getAsset(id);
  const buffer = await readFile(join(libraryDir, asset.fileName)).catch(() => { throw Error('File của asset “' + asset.name + '” đã mất khỏi ổ đĩa. Hãy nhập lại asset.'); });
  return {asset, buffer};
}

/** Data URI để nhúng ảnh vào render (giới hạn 4 MB — file lớn hơn phải thu nhỏ trước khi dùng). */
export async function assetDataUri(id: string): Promise<string> {
  const {asset, buffer} = await readAssetFile(id);
  if (!imageTypes.includes(asset.fileType)) throw Error('Asset “' + asset.name + '” không phải ảnh nên không nhúng vào cảnh được.');
  if (buffer.length > maxRenderImageBytes) throw Error('Ảnh “' + asset.name + '” nặng ' + (buffer.length / 1048576).toFixed(1) + ' MB, vượt 4 MB cho render. Hãy thu nhỏ ảnh rồi nhập lại.');
  return 'data:' + assetMime(asset) + ';base64,' + buffer.toString('base64');
}

/** Nơi nào đang dùng asset: manifest các project + Character Bible. */
export async function usageOf(id: string): Promise<string[]> {
  const usages: string[] = [];
  const projectsDir = join(dataDir, 'projects');
  const entries = await readdir(projectsDir, {withFileTypes: true}).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const manifest = await loadJson<Record<string, unknown> | null>(join(projectsDir, entry.name, 'production-manifest.json'), null).catch(() => null);
    if (!manifest) continue;
    const text = JSON.stringify(manifest);
    if (text.includes(id)) usages.push('production project “' + String(manifest.title ?? entry.name) + '”');
  }
  const {listCharacters} = await import('./characters.ts');
  for (const character of await listCharacters()) {
    if (JSON.stringify(character).includes(id)) usages.push('nhân vật “' + character.name + '” trong Character Bible');
  }
  return usages;
}

export async function deleteAsset(id: string): Promise<void> {
  const asset = await getAsset(id);
  const usages = await usageOf(id);
  if (usages.length) throw Error('Asset “' + asset.name + '” đang được dùng trong: ' + usages.join(', ') + '. Hãy gỡ asset khỏi các chỗ đó trước rồi mới xóa.');
  await rm(join(libraryDir, asset.fileName), {force: true});
  await saveLibrary((await loadLibrary()).filter(a => a.id !== id));
}
