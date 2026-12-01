// Hệ thống nhập kịch bản Phase B: nhận dạng định dạng, parse SRT/VTT,
// Markdown, DOCX (qua ZIP thuần Node) và ZIP production package.
// Mọi parser đều trả về Story qua schema — không tự bịa nội dung, field
// không hỗ trợ được gom vào `warnings` thay vì lặng lẽ bỏ.
import {createHash} from 'node:crypto';
import {applyTextLines,buildStoryFromParts,explainImportError,importStory,inferLocation,parseTextParts} from './story.ts';
import type {ImportWarning,Request,TextPart} from './story.ts';
import {people,validateStory} from './schema.ts';
import type {Scene,Story} from './schema.ts';
import {readProductionZip} from './zip.ts';
import type {ZipEntry} from './zip.ts';

export type ImportFormat = 'json'|'markdown'|'txt'|'srt'|'vtt'|'docx'|'zip';
export type {ImportWarning};

export interface PackageAsset {
  name: string;
  category: 'background'|'character'|'prop'|'music'|'voice'|'sfx'|'video'|'other';
  fileType: string;
  size: number;
  sha256: string;
}

export interface ImportResult {
  story: Story;
  warnings: ImportWarning[];
  format: ImportFormat;
  sourceFiles?: string[];
  assets?: PackageAsset[];
  /** Dữ liệu gốc của asset trong gói ZIP — server dùng để lưu vào Thư viện (Phase C). Không gửi ra client. */
  assetData?: {name: string; data: Buffer}[];
}

const storyKeys = new Set(['title','language','genre','style','subtitleStyle','voice','premise','goal','mystery','alternateTitles','twists','scenes']);
const sceneKeys = new Set(['id','seconds','location','actors','props','shot','move','light','weather','narration','dialogue','sounds','music','transition','beat','subtitle','visual']);
const actorKeys = new Set(['id','x','action','expression','facing','speed','intensity','seconds','delay']);
const propKeys = new Set(['id','x','y','label']);
const dialogueKeys = new Set(['speaker','text']);
const twistKeys = new Set(['scene','belief','truth','clueScenes','cause']);

/** Gom các field lạ trong JSON nhập vào thành cảnh báo (không lặng lẽ bỏ). */
export function collectUnknownFields(raw: unknown): ImportWarning[] {
  const warnings: ImportWarning[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return warnings;
  const input = raw as Record<string, unknown>;
  const story = (input.story && typeof input.story === 'object' ? input.story : input) as Record<string, unknown>;
  for (const key of Object.keys(story)) {
    if (!storyKeys.has(key)) warnings.push({code:'truong-la',message:`Kịch bản có trường lạ “${key}” ở cấp cao nhất — Studio đã bỏ qua trường này khi nhập.`,field:key,suggestion:'Xoá trường này khỏi JSON, hoặc kiểm tra lại tên trường theo JSON schema.'});
  }
  if (Array.isArray(story.scenes)) {
    story.scenes.forEach((rawScene, i) => {
      if (!rawScene || typeof rawScene !== 'object') return;
      const scene = rawScene as Record<string, unknown>;
      for (const key of Object.keys(scene)) {
        if (!sceneKeys.has(key)) warnings.push({code:'truong-la',message:`Cảnh ${i + 1}: trường lạ “${key}” — đã bỏ qua khi nhập.`,scene:i + 1,field:key,suggestion:'Xoá trường này hoặc đổi tên theo JSON schema (id, seconds, location, actors, props, shot, move, narration, dialogue…).'});
      }
      if (Array.isArray(scene.actors)) scene.actors.forEach((a) => {
        if (a && typeof a === 'object') for (const key of Object.keys(a as Record<string, unknown>)) if (!actorKeys.has(key)) warnings.push({code:'truong-la',message:`Cảnh ${i + 1}: trường lạ “${key}” trong nhân vật — đã bỏ qua.`,scene:i + 1,field:key});
      });
      if (Array.isArray(scene.props)) scene.props.forEach((a) => {
        if (a && typeof a === 'object') for (const key of Object.keys(a as Record<string, unknown>)) if (!propKeys.has(key)) warnings.push({code:'truong-la',message:`Cảnh ${i + 1}: trường lạ “${key}” trong đạo cụ — đã bỏ qua.`,scene:i + 1,field:key});
      });
      if (Array.isArray(scene.dialogue)) scene.dialogue.forEach((a) => {
        if (a && typeof a === 'object') for (const key of Object.keys(a as Record<string, unknown>)) if (!dialogueKeys.has(key)) warnings.push({code:'truong-la',message:`Cảnh ${i + 1}: trường lạ “${key}” trong lời thoại — đã bỏ qua.`,scene:i + 1,field:key});
      });
    });
  }
  if (Array.isArray(story.twists)) story.twists.forEach((t, i) => {
    if (t && typeof t === 'object') for (const key of Object.keys(t as Record<string, unknown>)) if (!twistKeys.has(key)) warnings.push({code:'truong-la',message:`Cú twist ${i + 1}: trường lạ “${key}” — đã bỏ qua.`,field:key});
  });
  return warnings;
}

/** Nhận dạng định dạng từ tên file và nội dung. */
export function detectFormat(name: string | undefined, content: string): ImportFormat {
  const lower = (name ?? '').toLowerCase();
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.vtt')) return 'vtt';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.txt')) return 'txt';
  const text = content.replace(/^\uFEFF/, '').trim();
  if (text.startsWith('WEBVTT')) return 'vtt';
  if (/^\d+\s*\n\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}/m.test(text)) return 'srt';
  if (text.startsWith('{') || text.startsWith('[') || /```(?:json)?\s*\{/.test(text)) return 'json';
  if (/^#{1,3}\s+/m.test(text)) return 'markdown';
  return 'txt';
}

// --- SRT / VTT ---------------------------------------------------------------

export interface SubtitleCue {start: number; end: number; text: string; speaker?: string}

function parseTimestamp(value: string): number | null {
  const m = value.trim().match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})$/);
  if (!m) return null;
  const hours = m[1] ? Number(m[1]) : 0;
  return hours * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

function cleanCueText(raw: string): {text: string; speaker?: string} {
  let text = raw;
  const voice = text.match(/<v\s+([^>]+)>([\s\S]*?)<\/v\s*>/i);
  let speaker: string | undefined;
  if (voice) { speaker = voice[1].trim(); text = voice[2]; }
  text = text.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
  const named = text.match(/^([\p{L}][\p{L} ]{0,20}):\s*(.+)$/u);
  if (named && !speaker) { speaker = named[1].trim(); text = named[2].trim(); }
  return {text, speaker};
}

/** Parse SRT hoặc VTT thành danh sách cue có timestamp thật. */
export function parseSubtitleCues(text: string, format: 'srt' | 'vtt'): {cues: SubtitleCue[]; warnings: ImportWarning[]} {
  const warnings: ImportWarning[] = [];
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: SubtitleCue[] = [];
  let i = 0;
  if (format === 'vtt') {
    while (i < lines.length && lines[i].trim() === '') i++;
    if (lines[i]?.trim().startsWith('WEBVTT')) i++;
    // Bỏ phần header (Style/Region) tới dòng trống đầu tiên.
    while (i < lines.length && lines[i].trim() !== '') i++;
  }
  while (i < lines.length) {
    // Bỏ dòng trống, khối NOTE và dòng số thứ tự của SRT.
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().toUpperCase().startsWith('NOTE'))) {
      if (lines[i].trim().toUpperCase().startsWith('NOTE')) { while (i < lines.length && lines[i].trim() !== '') i++; }
      else i++;
    }
    if (i >= lines.length) break;
    // Dòng ID cue (VTT) hoặc số thứ tự (SRT): dòng không chứa --> thì bỏ qua.
    if (!lines[i].includes('-->')) i++;
    if (i >= lines.length) break;
    const timeLine = lines[i].trim();
    const parts = timeLine.split('-->');
    const start = parseTimestamp(parts[0] ?? '');
    const end = parseTimestamp((parts[1] ?? '').trim().split(/\s+/)[0]);
    if (start === null || end === null || end <= start) {
      warnings.push({code:'timestamp-loi', message:`Bỏ qua một khối phụ đề vì timestamp không đọc được: “${timeLine.slice(0, 60)}”.`, suggestion:'Timestamp đúng dạng 00:00:05,000 --> 00:00:08,500 (SRT) hoặc 00:00:05.000 --> 00:00:08.500 (VTT).'});
      i++;
      continue;
    }
    i++;
    const textLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== '') { textLines.push(lines[i]); i++; }
    const {text: clean, speaker} = cleanCueText(textLines.join('\n'));
    if (!clean) continue;
    if (cues.length && start < cues[cues.length - 1].end) {
      warnings.push({code:'cue-chong-lan', message:`Phụ đề bắt đầu lúc ${start.toFixed(1)}s chồng lên phụ đề trước (kết thúc ${cues[cues.length - 1].end.toFixed(1)}s) — Studio vẫn giữ cả hai, kiểm tra lại thời gian.`, suggestion:'Dời cue sau ra sau thời điểm cue trước kết thúc.'});
    }
    cues.push({start, end, text: clean, speaker});
  }
  if (!cues.length) throw Error('Không đọc được phụ đề nào. Kiểm tra lại định dạng SRT/VTT và timestamp.');
  return {cues, warnings};
}

/** Gom cue thành cảnh: giữ đúng thời lượng từ timestamp, không cắt lời thoại để ép độ dài. */
export function buildStoryFromCues(cues: SubtitleCue[], request: Request, title: string): {story: Story; warnings: ImportWarning[]} {
  const warnings: ImportWarning[] = [];
  const totalSeconds = cues[cues.length - 1].end - cues[0].start;
  if (totalSeconds > 120) warnings.push({code:'phim-qua-dai', message:`Phụ đề dài ${Math.round(totalSeconds)} giây, vượt 120 giây tối đa của hồ sơ TikTok — Studio vẫn nhập đủ, bạn nên chia thành nhiều tập.`, suggestion:'Chia phụ đề thành nhiều file, mỗi file dưới 120 giây.'});
  // Nhóm cue: cắt cảnh khi khoảng trống > 2,5s hoặc cảnh đã dài > 16s.
  const groups: SubtitleCue[][] = [];
  let current: SubtitleCue[] = [];
  let groupStart = 0;
  for (const cue of cues) {
    if (current.length) {
      const prev = current[current.length - 1];
      const gap = cue.start - prev.end;
      const groupSeconds = prev.end - groupStart;
      if (gap > 2.5 || groupSeconds >= 16) { groups.push(current); current = []; groupStart = cue.start; }
    } else groupStart = cue.start;
    current.push(cue);
  }
  if (current.length) groups.push(current);
  const castNames = new Map<string, Scene['actors'][number]['id']>();
  const speakerOf = (name: string) => {
    const key = name.toLowerCase();
    if (!castNames.has(key)) castNames.set(key, people[castNames.size % people.length]);
    return castNames.get(key)!;
  };
  // Cảnh nhóm quá 18s thì tách tiếp ở ranh giới cue (không cắt giữa câu).
  const sceneGroups: SubtitleCue[][] = [];
  for (const group of groups) {
    let chunk: SubtitleCue[] = [];
    let chunkStart = group[0].start;
    for (const cue of group) {
      if (chunk.length && cue.end - chunkStart > 18) { sceneGroups.push(chunk); chunk = []; chunkStart = cue.start; }
      chunk.push(cue);
    }
    if (chunk.length) sceneGroups.push(chunk);
  }
  if (sceneGroups.length < 2) throw Error('Phụ đề chỉ đủ làm một cảnh. Cần ít nhất hai cảnh (hai nhóm lời thoại cách nhau, hoặc thêm phụ đề).');
  if (sceneGroups.length > 12) {
    // Gộp nhóm ngắn nhất kề nhau cho tới khi còn ≤12 cảnh — giữ nguyên lời thoại.
    while (sceneGroups.length > 12) {
      let best = 0, bestLen = Infinity;
      for (let i = 0; i < sceneGroups.length - 1; i++) {
        const len = sceneGroups[i].length + sceneGroups[i + 1].length;
        if (len < bestLen) { bestLen = len; best = i; }
      }
      sceneGroups.splice(best, 2, [...sceneGroups[best], ...sceneGroups[best + 1]]);
    }
  }
  let currentLocation: Scene['location'] = 'hallway';
  const scenes: Scene[] = sceneGroups.map((group, i) => {
    const text = group.map(c => c.text).join(' ');
    currentLocation = inferLocation(text, currentLocation);
    const dialogue: Scene['dialogue'] = [];
    const narrationParts: string[] = [];
    for (const cue of group) {
      if (cue.speaker && dialogue.length < 3) dialogue.push({speaker: speakerOf(cue.speaker), text: cue.text});
      else narrationParts.push(cue.text);
    }
    // Lời thoại vượt 3 câu/cảnh thì dồn câu thừa vào lời kể để không mất chữ.
    if (dialogue.length >= 3) {
      for (const cue of group) {
        if (cue.speaker && !dialogue.some(d => d.text === cue.text)) narrationParts.push(cue.text);
      }
    }
    const seconds = Math.max(1.5, Math.min(18, group[group.length - 1].end - group[0].start));
    const action = /điện thoại|tin nhắn|phone|message/i.test(text) ? 'read-message' : /chạy|run/i.test(text) ? 'run' : /mở cửa|open.*door/i.test(text) ? 'open-door' : i % 2 === 0 ? 'walk' : 'look-right';
    const ids = [...new Set(dialogue.map(x => x.speaker))];
    const actorIds = ids.length ? ids : ['student' as const];
    return {
      id: 'scene-' + (i + 1), seconds, location: currentLocation,
      actors: actorIds.map((id, k) => ({id, x: actorIds.length === 1 ? 251 : 154 + k * 110, expression: i === 0 ? 'surprised' : 'tense', action: ids.length ? 'talk' : action, facing: 'right' as const, speed: 1, intensity: 1, seconds: 4, delay: 0})),
      props: action === 'read-message' ? [{id: 'phone', x: 365, y: 485}] : action === 'open-door' ? [{id: 'door', x: 365, y: 490}] : [],
      shot: ['close', 'wide', 'medium'][i % 3] as Scene['shot'],
      move: ['dolly-in', 'track', 'pan', 'reveal'][i % 4] as Scene['move'],
      light: 'night', weather: 'clear', music: 'tense', transition: 'cut', visual: '',
      narration: narrationParts.join(' '), dialogue,
      beat: i === 0 ? 'hook' : i === sceneGroups.length - 1 ? 'ending' : 'escalation',
      sounds: action === 'read-message' ? ['ping'] : action === 'open-door' ? ['door'] : i % 2 === 0 ? ['step'] : [],
    };
  });
  try {
    const allText = cues.map(c => c.text).join(' ');
    const story = validateStory({title, language: request.language, genre: request.genre, style: request.style, voice: request.voice,
      subtitleStyle: request.subtitleStyle, premise: (allText || title).slice(0, 280), scenes});
    return {story, warnings};
  } catch (error) { throw Error(explainImportError(error, {scenes})); }
}

// --- Markdown ----------------------------------------------------------------

interface MarkdownSection {heading: string; body: string}

/** Tách Markdown theo heading (# / ##) hoặc dòng "Cảnh N". */
export function parseMarkdownSections(text: string): MarkdownSection[] {
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection | null = null;
  const flush = () => { if (current) sections.push(current); current = null; };
  for (const line of lines) {
    const heading = line.match(/^(#{1,3})\s+(.+)$/) ?? line.match(/^(?:cảnh|scene)\s*\d+\b.*$/i);
    if (heading) {
      flush();
      current = {heading: heading[2] ?? heading[0], body: ''};
    } else if (current) {
      current.body += (current.body ? '\n' : '') + line;
    } else {
      // Nội dung trước heading đầu tiên: gom thành phần mở đầu.
      current = {heading: '', body: line};
    }
  }
  flush();
  return sections.filter(s => s.heading.trim() || s.body.trim());
}

/** Markdown → các TextPart dùng chung builder với TXT. */
export function markdownToParts(text: string): {parts: TextPart[]; title: string; warnings: ImportWarning[]} {
  const warnings: ImportWarning[] = [];
  const sections = parseMarkdownSections(text);
  const titleMatch = text.match(/^#{1,3}\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim().slice(0, 90) : '';
  // Heading đầu tiên là tiêu đề phim nếu nó không phải "Cảnh N".
  const firstIsTitle = sections.length > 1 && title && !/^(?:cảnh|scene)\s*\d/i.test(title);
  const usable = firstIsTitle ? sections.slice(1) : sections;
  const parts: TextPart[] = usable.map((section, index) => {
    const part: TextPart = {text: ''};
    if (section.heading) {
      const loc = inferLocation(section.heading, 'hallway');
      if (loc !== 'hallway' || /trường|bến xe|nhà kho|hành lang|phòng|căn hộ|đường/i.test(section.heading)) part.location = loc;
    }
    const lines = section.body.split('\n').map(l => l.trim()).filter(Boolean);
    const kept: string[] = [];
    for (const line of lines) {
      // **Tên:** thoại hoặc **Tên**: thoại (bold markdown) → "Tên: thoại" cho parser dialogue.
      const bold = line.match(/^\*\*([^*]+):\*\*\s*(.+)$/) ?? line.match(/^\*\*([^*]+)\*\*:\s*(.+)$/);
      if (bold) { kept.push(bold[1].trim() + ': ' + bold[2].trim()); continue; }
      kept.push(line);
    }
    // Bóc dòng chỉ dẫn (Góc máy:, Đạo cụ:, …) và ghi chú đạo diễn như parser TXT.
    part.text = applyTextLines(kept, part, warnings, index).join('\n');
    return part;
  }).filter(p => p.text.trim());
  return {parts, title: title || 'Phim nhập từ Markdown', warnings};
}

// --- DOCX --------------------------------------------------------------------

/** DOCX là ZIP chứa word/document.xml. Chỉ đọc đoạn văn trong thân bài
 * (bỏ header/footer/bảng phức tạp) — đủ cho kịch bản text/Markdown. */
export function extractDocxText(data: Buffer): string {
  let entries: ZipEntry[];
  try {
    entries = readProductionZip(data).entries;
  } catch (error) {
    throw Error('Không mở được file DOCX: ' + (error instanceof Error ? error.message : String(error)));
  }
  const doc = entries.find(e => e.name === 'word/document.xml');
  if (!doc) throw Error('File DOCX thiếu word/document.xml — không phải tài liệu Word hợp lệ.');
  const xml = doc.data.toString('utf8');
  const paragraphs: string[] = [];
  const blocks = xml.split(/<\/w:p>/);
  for (const block of blocks) {
    const texts: string[] = [];
    const re = /<(w:t|w:tab|w:br)[^>]*\/?>([^<]*)|<(w:br|w:tab)[^>]*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(block)) !== null) {
      if (m[1] === 'w:t') texts.push(m[2].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
      else if (m[1] === 'w:tab' || m[3] === 'w:tab') texts.push(' ');
      else if (m[1] === 'w:br' || m[3] === 'w:br') texts.push('\n');
    }
    const line = texts.join('').trim();
    if (line) paragraphs.push(line);
  }
  if (!paragraphs.length) throw Error('File DOCX không có đoạn văn nào đọc được.');
  return paragraphs.join('\n');
}

// --- ZIP production package --------------------------------------------------

const scriptPriority = ['story.json', 'script.md', 'script.txt', 'script.srt', 'script.vtt'];

function assetCategory(name: string): PackageAsset['category'] {
  const lower = name.toLowerCase();
  if (/\.(png|jpe?g|webp|svg)$/.test(lower)) return lower.includes('character') || lower.includes('nhan-vat') ? 'character' : lower.includes('prop') || lower.includes('dao-cu') ? 'prop' : 'background';
  if (/\.(mp3|wav|m4a|ogg)$/.test(lower)) return lower.includes('music') || lower.includes('nhac') ? 'music' : lower.includes('voice') || lower.includes('giong') ? 'voice' : 'sfx';
  if (/\.(mp4|webm)$/.test(lower)) return 'video';
  return 'other';
}

function assetFileType(name: string): string {
  return name.split('.').at(-1)?.toLowerCase() ?? '';
}

/** Gói ZIP: tìm kịch bản trong gói, ghi nhận asset, báo file không hỗ trợ. */
export async function importZipPackage(data: Buffer, request: Request): Promise<ImportResult> {
  const {entries, warnings} = readProductionZip(data);
  const scriptExts = ['.json', '.md', '.markdown', '.txt', '.srt', '.vtt'];
  const imageExts = ['.png', '.jpg', '.jpeg', '.webp', '.svg'];
  const audioExts = ['.wav', '.mp3', '.m4a', '.ogg'];
  const videoExts = ['.mp4', '.webm'];
  const knownExts = new Set([...scriptExts, ...imageExts, ...audioExts, ...videoExts]);
  const assets: PackageAsset[] = [];
  const assetData: {name: string; data: Buffer}[] = [];
  const sourceFiles: string[] = [];
  let scriptEntry: ZipEntry | undefined;
  let scriptScore = -1;
  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    const base = lower.split('/').at(-1) ?? lower;
    const ext = '.' + (base.split('.').at(-1) ?? '');
    if (!knownExts.has(ext)) {
      warnings.push({code: 'file-khong-ho-tro', message: `File “${entry.name}” trong gói ZIP không được hỗ trợ — Studio đã bỏ qua file này, kịch bản vẫn nhập bình thường.`, suggestion: 'Gói chỉ nhận kịch bản (.json/.md/.txt/.srt/.vtt) và asset ảnh (.png/.jpg/.webp), âm thanh (.wav/.mp3/.m4a/.ogg), video (.mp4/.webm).'});
      continue;
    }
    sourceFiles.push(entry.name);
    if (scriptExts.includes(ext)) {
      const score = scriptPriority.indexOf(base) >= 0 ? 100 - scriptPriority.indexOf(base)
        : ext === '.json' ? 50 : ext === '.md' ? 40 : ext === '.txt' ? 30 : ext === '.srt' ? 20 : 10;
      if (score > scriptScore) { scriptScore = score; scriptEntry = entry; }
    } else {
      assets.push({name: entry.name, category: assetCategory(entry.name), fileType: assetFileType(entry.name), size: entry.size,
        sha256: createHash('sha256').update(entry.data).digest('hex')});
      assetData.push({name: entry.name, data: entry.data});
    }
  }
  if (!scriptEntry) throw Error('Gói ZIP không có file kịch bản (.json/.md/.txt/.srt/.vtt). Thêm story.json hoặc script.md vào gói rồi nhập lại.');
  const scriptName = scriptEntry.name.split('/').at(-1) ?? scriptEntry.name;
  const format = detectFormat(scriptName, scriptEntry.data.toString('utf8').slice(0, 4000));
  const inner = await importScript({name: scriptName, text: scriptEntry.data.toString('utf8'), format}, request);
  return {...inner, warnings: [...warnings, ...inner.warnings], sourceFiles, assets, assetData, format: 'zip'};
}

// --- Entry chính ---------------------------------------------------------------

export async function importScript(input: {name?: string; text?: string; data?: Buffer; format?: ImportFormat}, request: Request): Promise<ImportResult> {
  const format = input.format ?? detectFormat(input.name, input.text ?? (input.data ? input.data.toString('utf8').slice(0, 4000) : ''));
  if (format === 'zip') {
    if (!input.data) throw Error('Nhập gói ZIP cần gửi file nhị phân, không phải văn bản.');
    return importZipPackage(input.data, request);
  }
  if (format === 'docx') {
    if (!input.data) throw Error('Nhập DOCX cần gửi file nhị phân, không phải văn bản.');
    const text = extractDocxText(input.data);
    const innerFormat = detectFormat(undefined, text);
    const inner = await importScript({name: input.name, text, format: innerFormat === 'json' ? 'json' : innerFormat === 'markdown' ? 'markdown' : 'txt'}, request);
    return {...inner, format: 'docx', warnings: [{code: 'docx-gioi-han', message: 'DOCX chỉ đọc đoạn văn trong thân bài — bảng, header/footer và chú thích trong Word không được nhập.', suggestion: 'Viết kịch bản bằng đoạn văn thường trong Word để nhập đầy đủ.'}, ...inner.warnings]};
  }
  const text = input.text ?? '';
  if (!text.trim()) throw Error('Hãy dán kịch bản hoặc chọn file có nội dung.');
  if (format === 'json') {
    const story = importStory({...request, script: text});
    // Gom field lạ (best-effort): chỉ đọc được khi JSON nằm gọn trong văn bản.
    let raw: unknown = null;
    try {
      const jsonText = text.replace(/^\uFEFF/, '').trim();
      const fence = jsonText.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
      raw = JSON.parse(fence ? fence[1] : jsonText);
    } catch { raw = null; }
    const warnings = raw ? collectUnknownFields(raw) : [];
    return {story, warnings, format};
  }
  if (format === 'srt' || format === 'vtt') {
    const {cues, warnings} = parseSubtitleCues(text, format);
    const rawTitle = (input.name ?? '').replace(/\.(srt|vtt)$/i, '').replace(/[-_]/g, ' ').trim();
    const title = rawTitle.length >= 2 ? rawTitle : 'Phim nhập từ phụ đề';
    const built = buildStoryFromCues(cues, request, title);
    return {story: built.story, warnings: [...warnings, ...built.warnings], format};
  }
  if (format === 'markdown') {
    const {parts, title, warnings} = markdownToParts(text);
    if (parts.length < 2) throw Error('Markdown cần ít nhất hai cảnh (hai heading hoặc hai đoạn tách bằng dòng trắng).');
    const built = buildStoryFromParts(parts, request, title);
    return {story: built.story, warnings: [...warnings, ...built.warnings], format};
  }
  // txt
  const parsed = parseTextParts(text);
  const built = buildStoryFromParts(parsed.parts, request, parsed.title);
  return {story: built.story, warnings: [...parsed.warnings, ...built.warnings], format: 'txt'};
}
