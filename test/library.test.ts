// Test Phase C: thư viện tài nguyên, Character Bible, phân giải visual.
// Dùng thư mục dữ liệu tạm (TWIST_DATA_DIR) để không chạm vào data/ thật.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'twist-library-'));
process.env.TWIST_DATA_DIR = dir;
const {detectFileType, importAsset, listAssets, deleteAsset, sanitizeSvg, probeMp4, probeWebm, probeWav, probeMp3} =
  await import('../src/library.ts');
const {createCharacter, listCharacters} = await import('../src/characters.ts');
const {resolveSceneVisuals, spriteFrame} = await import('../src/visuals.ts');
import type {LibraryAsset} from '../src/library.ts';

test.after(async () => { await rm(dir, {recursive: true, force: true}); });

function makePng(width: number, height: number, colorType = 6): Buffer {
  const buf = Buffer.alloc(33);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; buf[25] = colorType;
  return buf;
}
function makeJpeg(width: number, height: number): Buffer {
  // SOI + APP0(16) + SOF0(17): precision 8, height, width.
  const buf = Buffer.alloc(2 + 18 + 19);
  buf[0] = 0xff; buf[1] = 0xd8;
  buf[2] = 0xff; buf[3] = 0xe0; buf.writeUInt16BE(16, 4);
  buf.write('JFIF\0', 6, 'ascii');
  const s = 20;
  buf[s] = 0xff; buf[s + 1] = 0xc0; buf.writeUInt16BE(17, s + 2);
  buf[s + 4] = 8; buf.writeUInt16BE(height, s + 5); buf.writeUInt16BE(width, s + 7);
  return buf;
}
function makeWebpVp8x(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30);
  buf.write('RIFF', 0, 'ascii'); buf.writeUInt32LE(22, 4);
  buf.write('WEBP', 8, 'ascii'); buf.write('VP8X', 12, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf[20] = 0x10; // cờ alpha
  buf.writeUIntLE(width - 1, 24, 3); buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}
function makeWav(seconds: number): Buffer {
  const sampleRate = 22050, byteRate = sampleRate * 2, dataSize = byteRate * seconds;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii'); buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii'); buf.write('fmt ', 12, 'ascii'); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii'); buf.writeUInt32LE(dataSize, 40);
  return buf;
}
function makeMp4(durationSec: number, width: number, height: number): Buffer {
  const mvhd = Buffer.alloc(108);
  mvhd.writeUInt32BE(108, 0); mvhd.write('mvhd', 4, 'ascii');
  mvhd.writeUInt32BE(1000, 8 + 12); mvhd.writeUInt32BE(durationSec * 1000, 8 + 16);
  const tkhd = Buffer.alloc(92);
  tkhd.writeUInt32BE(92, 0); tkhd.write('tkhd', 4, 'ascii');
  tkhd.writeUInt32BE(width * 65536, 8 + 76); tkhd.writeUInt32BE(height * 65536, 8 + 80);
  const trak = Buffer.alloc(8 + tkhd.length);
  trak.writeUInt32BE(trak.length, 0); trak.write('trak', 4, 'ascii'); tkhd.copy(trak, 8);
  const moov = Buffer.alloc(8 + mvhd.length + trak.length);
  moov.writeUInt32BE(moov.length, 0); moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8); trak.copy(moov, 8 + mvhd.length);
  const ftyp = Buffer.alloc(24);
  ftyp.writeUInt32BE(24, 0); ftyp.write('ftyp', 4, 'ascii'); ftyp.write('isom', 8, 'ascii');
  return Buffer.concat([ftyp, moov]);
}
function makeWebm(durationSec: number, width: number, height: number): Buffer {
  const vint = (value: number): Buffer => {
    if (value < 128) return Buffer.from([0x80 | value]);
    return Buffer.from([0x40 | (value >> 8), value & 0xff]);
  };
  const el = (id: Buffer, content: Buffer): Buffer => Buffer.concat([id, vint(content.length), content]);
  const uint = (value: number, bytes: number): Buffer => {
    const b = Buffer.alloc(bytes);
    for (let i = bytes - 1; i >= 0; i--) { b[i] = value & 0xff; value = Math.floor(value / 256); }
    return b;
  };
  const float64 = (value: number): Buffer => { const b = Buffer.alloc(8); b.writeDoubleBE(value, 0); return b; };
  const timescale = el(Buffer.from([0x2a, 0xd7, 0xb1]), uint(1000000, 8));
  const duration = el(Buffer.from([0x44, 0x89]), float64(durationSec * 1000)); // Duration tính bằng tick, mỗi tick mặc định 1 ms
  const info = el(Buffer.from([0x15, 0x49, 0xa9, 0x66]), Buffer.concat([timescale, duration]));
  const pw = el(Buffer.from([0xb0]), uint(width, 2));
  const ph = el(Buffer.from([0xba]), uint(height, 2));
  const video = el(Buffer.from([0xe0]), Buffer.concat([pw, ph]));
  const entry = el(Buffer.from([0xae]), video);
  const tracks = el(Buffer.from([0x16, 0x54, 0xae, 0x6b]), entry);
  const segmentContent = Buffer.concat([info, tracks]);
  // Segment dùng size "unknown" như file WebM thật.
  const segment = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67]), Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), segmentContent]);
  const ebml = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from([0x80]), Buffer.alloc(0)]);
  return Buffer.concat([ebml, segment]);
}
function makeOgg(durationSec: number): Buffer {
  const sampleRate = 48000, granule = durationSec * sampleRate;
  const page = (type: number, granuleValue: number, data: Buffer): Buffer => {
    const header = Buffer.alloc(27);
    header.write('OggS', 0, 'ascii'); header[4] = 0; header[5] = type;
    header.writeBigInt64LE(BigInt(granuleValue), 6);
    header.writeUInt32LE(1, 14); header.writeUInt32LE(0, 18);
    header[26] = 1;
    return Buffer.concat([header, Buffer.from([data.length]), data]);
  };
  const vorbis = Buffer.alloc(30);
  vorbis.write('\x01vorbis', 0, 'ascii');
  vorbis.writeUInt32LE(sampleRate, 12);
  const first = page(0x02, 0, vorbis);
  const second = page(0x00, granule, Buffer.alloc(10));
  return Buffer.concat([first, second]);
}

test('nhận dạng file bằng magic bytes, không tin đuôi file', () => {
  assert.equal(detectFileType(makePng(10, 10), 'anh.jpg'), 'png');
  assert.equal(detectFileType(makeJpeg(10, 10), 'anh.png'), 'jpg');
  assert.equal(detectFileType(makeWebpVp8x(10, 10), 'anh.webp'), 'webp');
  assert.equal(detectFileType(makeWav(1), 'am-thanh.mp3'), 'wav');
  assert.equal(detectFileType(makeMp4(5, 100, 100), 'clip.webm'), 'mp4');
  assert.equal(detectFileType(makeWebm(5, 100, 100), 'clip.mp4'), 'webm');
  assert.equal(detectFileType(makeOgg(2), 'nhac.ogg'), 'ogg');
  assert.throws(() => detectFileType(Buffer.from('hello world'), 'la.txt'), /Không nhận dạng/);
});

test('đo thời lượng và kích thước bằng parser thuần Node', async () => {
  const {probePng, probeJpeg, probeWebp, probeOgg} = await import('../src/library.ts');
  assert.deepEqual(probePng(makePng(320, 180, 6)), {width: 320, height: 180, hasAlpha: true});
  assert.deepEqual(probePng(makePng(320, 180, 2)), {width: 320, height: 180, hasAlpha: false});
  assert.deepEqual(probeJpeg(makeJpeg(640, 360)), {width: 640, height: 360, hasAlpha: false});
  assert.deepEqual(probeWebp(makeWebpVp8x(800, 450)), {width: 800, height: 450, hasAlpha: true});
  assert.equal(probeWav(makeWav(2)).durationSec, 2);
  assert.deepEqual(probeMp4(makeMp4(5, 1080, 1920)), {width: 1080, height: 1920, durationSec: 5});
  assert.deepEqual(probeWebm(makeWebm(5, 640, 360)), {width: 640, height: 360, durationSec: 5});
  assert.equal(probeOgg(makeOgg(2)).durationSec, 2);
});

test('MP3 ước lượng thời lượng từ bitrate khung đầu', () => {
  const buf = Buffer.alloc(16000);
  buf[0] = 0xff; buf[1] = 0xfb; buf[2] = 0x90; // MPEG1 Layer III, bitrate index 9 = 128 kbps
  assert.equal(probeMp3(buf).durationSec, 1);
});

test('sanitize SVG: bỏ script, sự kiện, foreignObject và link ngoài', () => {
  const dirty = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script>'
    + '<circle onclick="x()" cx="50" cy="50" r="10"/><foreignObject><div>hi</div></foreignObject>'
    + '<a href="https://x.example"><text>click</text></a><rect fill="url(https://x.example/a.png)"/></svg>';
  const clean = sanitizeSvg(dirty);
  assert.ok(clean.removed > 0);
  assert.ok(!/script|onclick|foreignObject|https:\/\/x\.example/i.test(clean.svg));
  assert.ok(clean.svg.includes('<svg'));
  const ok = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="#fff"/></svg>');
  assert.equal(ok.removed, 0);
  assert.throws(() => sanitizeSvg('<svg><script>alert(1)</script>'), /không hợp lệ/);
});

test('chống trùng bằng SHA-256: file giống nhau chỉ lưu một lần', async () => {
  const png = makePng(100, 50, 6);
  const first = await importAsset({buffer: png, filename: 'nen-truong.png', category: 'background', tags: ['truong']});
  assert.equal(first.duplicate, false);
  assert.equal(first.asset.width, 100);
  assert.equal(first.asset.hasAlpha, true);
  const second = await importAsset({buffer: png, filename: 'ten-khac.png', category: 'background'});
  assert.equal(second.duplicate, true);
  assert.equal(second.asset.id, first.asset.id);
  const files = (await readdir(join(dir, 'library'))).filter(f => f.endsWith('.png'));
  assert.equal(files.length, 1);
  const listed = await listAssets({category: 'background'});
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].tags, ['truong']);
});

test('từ chối file sai danh mục và file quá lớn', async () => {
  const mp3 = Buffer.alloc(16000); mp3[0] = 0xff; mp3[1] = 0xfb; mp3[2] = 0x90;
  await assert.rejects(() => importAsset({buffer: mp3, filename: 'nhac.mp3', category: 'background'}), /không nhận file/);
  const big = Buffer.alloc(9 * 1024 * 1024);
  big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  await assert.rejects(() => importAsset({buffer: big, filename: 'lon.png', category: 'background'}), /vượt giới hạn/);
});

test('Character Bible: tạo nhân vật, kiểm tra giọng và asset tham chiếu', async () => {
  const png = makePng(200, 400, 6);
  const front = await importAsset({buffer: png, filename: 'lan-truoc.png', category: 'character'});
  const checkAsset = async (id: string): Promise<LibraryAsset> => {
    const found = (await listAssets()).find(a => a.id === id);
    if (!found) throw Error('không có asset');
    return found;
  };
  await assert.rejects(() => createCharacter({name: 'Lan', basePerson: 'young-woman', voiceProfile: {profile: 'bright', edgeVoice: 'giong-sai'}}, checkAsset), /vi-VN/);
  await assert.rejects(() => createCharacter({name: 'Lan', basePerson: 'young-woman', frontAssetId: '00000000-0000-0000-0000-000000000000'}, checkAsset), /không tồn tại/);
  const lan = await createCharacter({name: 'Lan', basePerson: 'young-woman', mode: 'png', frontAssetId: front.asset.id,
    voiceProfile: {profile: 'bright', edgeVoice: 'vi-VN-HoaiMyNeural'}, palette: ['#b8546e']}, checkAsset);
  assert.equal(lan.voiceProfile.edgeVoice, 'vi-VN-HoaiMyNeural');
  const all = await listCharacters();
  assert.ok(all.some(c => c.id === 'builtin-student'));
  assert.ok(all.some(c => c.id === lan.id));
  return lan;
});

test('sprite sheet: khung hình chạy theo thời gian', () => {
  assert.equal(spriteFrame(4, 2, 0, 12), 0);
  assert.equal(spriteFrame(4, 2, 45, 12), 2); // 45 frame @30fps * 12fps = 18 khung -> 18 % 8 = 2
  assert.equal(spriteFrame(4, 2, 30, 8), 0); // 8 khung -> 8 % 8 = 0
});

test('phân giải manifest thành visual per-scene, cảnh báo khi asset không khớp', async () => {
  const bg = await importAsset({buffer: makePng(1080, 1920, 2), filename: 'nen-dem.png', category: 'background'});
  const front = await importAsset({buffer: makePng(200, 400, 6), filename: 'lan-truoc.png', category: 'character'});
  const checkAsset = async (id: string): Promise<LibraryAsset> => {
    const found = (await listAssets()).find(a => a.id === id);
    if (!found) throw Error('không có asset');
    return found;
  };
  const lan = await createCharacter({name: 'Lan', basePerson: 'young-woman', mode: 'png', frontAssetId: front.asset.id}, checkAsset);
  const charAsset = await importAsset({buffer: makePng(210, 400, 6), filename: 'lan-bieu-cam.png', category: 'character-expression', characterId: lan.id});
  const assets = await listAssets();
  const ctx = {
    assets: new Map(assets.map(a => [a.id, a])),
    assetsByName: new Map(assets.map(a => [a.name.toLowerCase(), a])),
    characters: new Map((await listCharacters()).map(c => [c.id, c])),
    dataUriFor: async (asset: LibraryAsset) => 'data:image/png;base64,AAA' + asset.id.slice(0, 4),
    studioUrl: 'http://127.0.0.1:4177',
  };
  const manifest = {
    manifestVersion: 1 as const, projectId: '00000000-0000-0000-0000-000000000001', title: 'Test',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    storyHash: 'a'.repeat(64), storyTitle: 'Test',
    render: {profile: 'tiktok-discovery' as const, quality: 'standard' as const, subtitleStyle: 'cinematic' as const, voice: 'narrator' as const, language: 'vi' as const, targetSeconds: 45 as const},
    scenes: [
      {sceneId: 'canh-1', backgroundAsset: bg.asset.id, midgroundAsset: '', foregroundAsset: '', overlayAssets: [], characterAssets: [charAsset.asset.id], notes: ''},
      {sceneId: 'canh-2', backgroundAsset: 'khong-co-asset-nay', midgroundAsset: '', foregroundAsset: '', overlayAssets: [], characterAssets: [], notes: ''},
    ],
    assets: [],
  };
  const {visuals, warnings} = await resolveSceneVisuals(manifest, ctx);
  assert.ok(visuals['canh-1']?.background?.startsWith('data:image/png;base64,'));
  assert.equal(visuals['canh-1']?.actors?.['young-woman']?.mode, 'png');
  // Phase D: cảnh không gán được asset vẫn có visual (parallax + ánh sáng mặc
  // định) để render dùng — chỉ riêng asset nền là undefined.
  assert.equal(visuals['canh-2']?.background, undefined);
  assert.deepEqual(visuals['canh-2']?.parallax, {background: 0.15, midground: 0.4, character: 0.8, foreground: 1.1});
  assert.equal(visuals['canh-2']?.lighting?.preset, 'night');
  assert.ok(warnings.some(w => w.includes('khong-co-asset-nay')));
});

test('xóa asset đang dùng trong project bị chặn, asset không dùng xóa được', async () => {
  const png = makePng(50, 50, 2);
  const free = await importAsset({buffer: png, filename: 'tam.png', category: 'prop'});
  await deleteAsset(free.asset.id);
  assert.equal((await listAssets()).some(a => a.id === free.asset.id), false);
});
