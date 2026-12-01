import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {importScript,detectFormat,parseSubtitleCues,collectUnknownFields,extractDocxText} from '../src/import-formats.ts';
import {requestSchema} from '../src/story.ts';
import {tomorrow} from '../src/examples.ts';
import {createManifest,validateManifest,storyHash} from '../src/manifest.ts';
import {toolkitItems,jsonSchemaText,repairPrompt} from '../src/toolkit.ts';

const req = () => requestSchema.parse({mode:'import',script:''});

// --- Helper: tạo ZIP tối thiểu (stored hoặc deflate) để test, không cần lib ngoài ---
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipStored(entries: {name: string; data: Buffer; deflate?: boolean; unixMode?: number}[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = entry.deflate ? deflateRawSync(entry.data) : entry.data;
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(entry.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(raw.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, raw);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(entry.deflate ? 8 : 0, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(raw.length, 20);
    cen.writeUInt32LE(entry.data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(((entry.unixMode ?? 0o100644) << 16) >>> 0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += 30 + name.length + raw.length;
  }
  const cdStart = offset;
  const cdSize = central.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdStart, 16);
  return Buffer.concat([...chunks, ...central, eocd]);
}
function docxXml(paragraphs: string[]): string {
  const body = paragraphs.map(p => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('');
  return `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
}

// --- JSON: tương thích ngược + field lạ hiện cảnh báo ---
test('Phase B: JSON cũ vẫn nhập được, field lạ hiện cảnh báo thay vì lặng lẽ bỏ', async () => {
  const result = await importScript({name: 'story.json', text: JSON.stringify({...tomorrow, extraField: 123, scenes: tomorrow.scenes.map(s => ({...s, extraScene: 'x'}))}), format: 'json'}, req());
  assert.equal(result.story.title, 'Tin nhắn từ ngày mai');
  assert.equal(result.format, 'json');
  assert(result.warnings.some(w => w.field === 'extraField'), 'thiếu cảnh báo field lạ cấp story');
  assert(result.warnings.some(w => w.field === 'extraScene' && w.scene === 1), 'thiếu cảnh báo field lạ cấp cảnh');
  assert.equal('extraField' in result.story, false);
});
test('Phase B: nhận dạng định dạng từ tên file và nội dung', () => {
  assert.equal(detectFormat('a.srt', ''), 'srt');
  assert.equal(detectFormat('a.vtt', ''), 'vtt');
  assert.equal(detectFormat('a.md', ''), 'markdown');
  assert.equal(detectFormat('a.zip', ''), 'zip');
  assert.equal(detectFormat('a.docx', ''), 'docx');
  assert.equal(detectFormat(undefined, 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nChào.'), 'vtt');
  assert.equal(detectFormat(undefined, '1\n00:00:01,000 --> 00:00:02,000\nChào.'), 'srt');
  assert.equal(detectFormat(undefined, '# Tiêu đề\n\nNội dung.'), 'markdown');
  assert.equal(detectFormat(undefined, '{"title": "X"}'), 'json');
});

// --- Markdown ---
test('Phase B: Markdown — heading thành cảnh, bold speaker, chỉ dẫn góc máy, ghi chú đạo diễn', async () => {
  const md = `# Bàn cuối không ai ngồi

## Cảnh 1 — Trường học
Góc máy: cận cảnh
**Lan:** Sao bàn cuối trống hoài vậy?
(đạo diễn: Lan nhìn về phía bàn cuối lớp)

## Cảnh 2 — Hành lang
Minh chạy tới và kể lại chuyện lạ ở trường.
`;
  const result = await importScript({name: 'script.md', text: md, format: 'markdown'}, req());
  assert.equal(result.story.title, 'Bàn cuối không ai ngồi');
  assert.equal(result.story.scenes.length, 2);
  assert.equal(result.story.scenes[0].location, 'school');
  assert.equal(result.story.scenes[0].shot, 'close');
  assert.equal(result.story.scenes[0].dialogue[0].speaker, 'student');
  assert.match(result.story.scenes[0].visual, /bàn cuối/);
  assert.equal(result.format, 'markdown');
});

// --- TXT với chỉ dẫn ---
test('Phase B: TXT — dòng chỉ dẫn đạo cụ/nhạc/âm thanh được hiểu, giá trị lạ báo warning', async () => {
  const txt = `Tiêu đề: Đêm ở nhà kho

Cảnh 1 — Nhà kho
Đạo cụ: điện thoại, chìa khóa
Nhạc: căng thẳng
Âm thanh: mưa
Lan: Ai đó đang ở đây sao?

Cảnh 2 — Hành lang
Đạo cụ: cái nón lạ
Minh chạy ra ngoài và hét lên.
`;
  const result = await importScript({name: 'script.txt', text: txt, format: 'txt'}, req());
  assert.equal(result.story.scenes.length, 2);
  assert.deepEqual(result.story.scenes[0].props.map(p => p.id), ['phone', 'key']);
  assert.equal(result.story.scenes[0].music, 'tense');
  assert.deepEqual(result.story.scenes[0].sounds, ['rain']);
  assert(result.warnings.some(w => w.code === 'dao-cu-khong-biet'), 'thiếu warning đạo cụ lạ');
});

// --- SRT / VTT ---
test('Phase B: SRT — thời lượng cảnh lấy từ timestamp, không cắt lời thoại', async () => {
  const srt = `1
00:00:00,000 --> 00:00:03,500
Lan: Điện thoại tôi rung.

2
00:00:04,000 --> 00:00:07,000
Minh: Ai nhắn cho cậu vậy?

3
00:00:10,000 --> 00:00:14,000
Đêm đó, cả trường đều nghe thấy tiếng chuông lạ.
`;
  const result = await importScript({name: 'phim.srt', text: srt, format: 'srt'}, req());
  assert.equal(result.story.scenes.length, 2);
  assert.equal(result.story.scenes[0].seconds, 7);
  assert.equal(result.story.scenes[1].seconds, 4);
  assert.equal(result.story.scenes[0].dialogue[0].speaker, 'student');
  assert.equal(result.story.scenes[0].dialogue[1].speaker, 'young-man');
  assert.match(result.story.scenes[1].narration, /Đêm đó/);
});
test('Phase B: VTT — header WEBVTT, thẻ <v>, khối NOTE được bỏ qua', async () => {
  const vtt = `WEBVTT

00:00:00.000 --> 00:00:03.000
<v Lan>Điện thoại tôi rung.</v>

00:00:04.000 --> 00:00:06.000
<v Minh>Ai nhắn vậy?</v>

NOTE ghi chú này không phải phụ đề

00:00:09.000 --> 00:00:12.000
Tôi bước ra hành lang tối.
`;
  const result = await importScript({name: 'phim.vtt', text: vtt, format: 'vtt'}, req());
  assert.equal(result.story.scenes.length, 2);
  assert.equal(result.story.scenes[0].dialogue[0].speaker, 'student');
  const {cues} = parseSubtitleCues(vtt, 'vtt');
  assert.equal(cues.length, 3);
});
test('Phase B: SRT chỉ một cue thì lỗi rõ ràng (cần ít nhất hai cảnh)', async () => {
  await assert.rejects(importScript({name: 'a.srt', text: '1\n00:00:00,000 --> 00:00:03,000\nChào bạn.', format: 'srt'}, req()), /ít nhất hai cảnh/);
});
test('Phase B: cue chồng lấn thời gian được cảnh báo', () => {
  const {cues, warnings} = parseSubtitleCues('1\n00:00:00,000 --> 00:00:05,000\nCâu một.\n\n2\n00:00:04,000 --> 00:00:08,000\nCâu hai.\n\n3\n00:00:12,000 --> 00:00:15,000\nCâu ba.', 'srt');
  assert.equal(cues.length, 3);
  assert(warnings.some(w => w.code === 'cue-chong-lan'));
});

// --- DOCX ---
test('Phase B: DOCX — đọc đoạn văn trong thân bài thành kịch bản text', async () => {
  const xml = docxXml([
    'Tiêu đề: Phim docx',
    'Lan bước vào trường học và thấy điện thoại mình rung liên tục.',
    'Minh chạy tới hỏi chuyện gì đã xảy ra, Lan kể lại tin nhắn lạ từ số của chính mình.',
  ]);
  const buf = zipStored([{name: 'word/document.xml', data: Buffer.from(xml, 'utf8')}]);
  assert.match(extractDocxText(buf), /Tiêu đề: Phim docx/);
  const result = await importScript({name: 'kich-ban.docx', data: buf, format: 'docx'}, req());
  assert.equal(result.story.title, 'Phim docx');
  assert(result.story.scenes.length >= 2);
  assert.equal(result.format, 'docx');
  assert(result.warnings.some(w => w.code === 'docx-gioi-han'));
});
test('Phase B: DOCX không có document.xml thì lỗi rõ ràng', () => {
  const buf = zipStored([{name: 'word/other.xml', data: Buffer.from('<x/>', 'utf8')}]);
  assert.throws(() => extractDocxText(buf), /document\.xml/);
});

// --- ZIP package ---
test('Phase B: ZIP — gói hợp lệ nhập story.json, ghi nhận asset, báo file không hỗ trợ', async () => {
  const buf = zipStored([
    {name: 'story.json', data: Buffer.from(JSON.stringify(tomorrow), 'utf8'), deflate: true},
    {name: 'assets/bg-school.png', data: Buffer.from('fakepngdata', 'utf8')},
    {name: 'notes.pdf', data: Buffer.from('pdf', 'utf8')},
  ]);
  const result = await importScript({name: 'goi.zip', data: buf, format: 'zip'}, req());
  assert.equal(result.format, 'zip');
  assert.equal(result.story.title, 'Tin nhắn từ ngày mai');
  assert.equal(result.assets?.length, 1);
  assert.equal(result.assets?.[0].category, 'background');
  assert.match(result.assets?.[0].sha256 ?? '', /^[a-f0-9]{64}$/);
  assert(result.warnings.some(w => w.code === 'file-khong-ho-tro' && w.message.includes('notes.pdf')));
  assert(result.sourceFiles?.includes('story.json'));
});
test('Phase B: ZIP — chặn zip-slip và file thực thi', async () => {
  const slip = zipStored([
    {name: 'story.json', data: Buffer.from(JSON.stringify(tomorrow), 'utf8')},
    {name: '../evil.txt', data: Buffer.from('x', 'utf8')},
  ]);
  await assert.rejects(importScript({name: 'goi.zip', data: slip, format: 'zip'}, req()), /không an toàn|zip-slip/);
  const exe = zipStored([
    {name: 'story.json', data: Buffer.from(JSON.stringify(tomorrow), 'utf8')},
    {name: 'setup.exe', data: Buffer.from('MZ', 'utf8')},
  ]);
  await assert.rejects(importScript({name: 'goi.zip', data: exe, format: 'zip'}, req()), /thực thi/);
  const symlink = zipStored([
    {name: 'story.json', data: Buffer.from(JSON.stringify(tomorrow), 'utf8')},
    {name: 'link', data: Buffer.from('story.json', 'utf8'), unixMode: 0o120777},
  ]);
  await assert.rejects(importScript({name: 'goi.zip', data: symlink, format: 'zip'}, req()), /symlink/);
});
test('Phase B: ZIP không có kịch bản thì lỗi rõ ràng', async () => {
  const buf = zipStored([{name: 'assets/bg.png', data: Buffer.from('x', 'utf8')}]);
  await assert.rejects(importScript({name: 'goi.zip', data: buf, format: 'zip'}, req()), /không có file kịch bản/);
});

// --- Manifest ---
test('Phase B: manifest v1 — tách story khỏi cấu hình render, hash ổn định, sai version bị từ chối', () => {
  const manifest = createManifest(tomorrow, {profile: 'tiktok-story', quality: 'standard'});
  assert.equal(manifest.manifestVersion, 1);
  assert.equal(manifest.render.profile, 'tiktok-story');
  assert.equal(manifest.storyHash, storyHash(tomorrow));
  assert.equal(manifest.storyHash, storyHash(tomorrow), 'hash phải ổn định');
  assert(!('scenes' in manifest && typeof (manifest as unknown as {scenes: unknown}).scenes === 'object' && 'narration' in ((manifest as unknown as {scenes: {narration?: string}[]}).scenes[0] ?? {})), 'manifest không được chứa nội dung lời kể');
  assert.equal(manifest.scenes.length, tomorrow.scenes.length);
  assert.equal(validateManifest(manifest).projectId, manifest.projectId);
  assert.throws(() => validateManifest({...manifest, manifestVersion: 2}), /version 2 chưa được hỗ trợ/);
  assert.throws(() => validateManifest({...manifest, storyHash: 'xyz'}), /Manifest không hợp lệ/);
});

// --- Toolkit ---
test('Phase B: toolkit sinh từ schema thật — đủ 7 mục, schema parse được, prompt chứa enum thật', () => {
  const items = toolkitItems();
  assert.equal(items.length, 7);
  assert.deepEqual(items.map(i => i.id), ['screenplay', 'storyboard', 'character', 'visual-asset', 'scene', 'schema', 'repair']);
  const schema = JSON.parse(jsonSchemaText());
  assert.equal(schema.properties.scenes.minItems, 2);
  const screenplay = items[0].text;
  assert.match(screenplay, /school/);
  assert.match(screenplay, /close/);
  assert.match(screenplay, /dolly-in/);
  assert.match(screenplay, /phone/);
  const repaired = repairPrompt('{"title": "X"}', 'Cảnh 2 · bối cảnh có giá trị “Sao Hỏa” không hợp lệ.');
  assert.match(repaired, /Sao Hỏa/);
  assert.match(repaired, /CHỈ sửa lỗi kỹ thuật/);
});

// --- collectUnknownFields trực tiếp ---
test('Phase B: collectUnknownFields chỉ báo field lạ, không báo field đúng', () => {
  const warnings = collectUnknownFields({title: 'X', scenes: [{id: 'scene-1', seconds: 5, location: 'school', actors: [], props: [], shot: 'wide', move: 'hold', narration: 'A', dialogue: [], weird: 1}], bogus: 2});
  assert(warnings.some(w => w.field === 'bogus'));
  assert(warnings.some(w => w.field === 'weird' && w.scene === 1));
  assert(!warnings.some(w => w.field === 'title' || w.field === 'location'));
});
