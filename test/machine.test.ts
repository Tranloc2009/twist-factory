// Phase J: hồ sơ máy (i5-12400F / RTX 3050 / 16GB), giới hạn cache, NVENC opt-in,
// và nội dung kiểm tra trong script Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describeMachineProfile,machineProfile,resolvePreviewEncoder} from '../src/machine.ts';
import {renderCacheMaxBytes} from '../src/incremental.ts';
import {renderConcurrency} from '../src/render.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const GB = 1024 ** 3;

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { return fn(); }
  finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('machine: mặc định hợp lý cho i5-12400F / 16GB', () => {
  withEnv({TWIST_CONCURRENCY: undefined, TWIST_CONTACT_POOL: undefined, TWIST_CACHE_MAX_GB: undefined, TWIST_NODE_HEAP_MB: undefined, TWIST_PREVIEW_ENCODER: undefined}, () => {
    const p = machineProfile();
    assert.ok(p.concurrency >= 2 && p.concurrency <= 8, 'concurrency mặc định trong 2–8, được ' + p.concurrency);
    assert.ok(p.contactPool >= 1 && p.contactPool <= 4 && p.contactPool <= p.concurrency);
    assert.equal(p.cacheMaxBytes, 2 * GB);
    assert.equal(p.nodeHeapMb, 4096);
    assert.equal(p.previewEncoder, 'libx264');
    assert.equal(p.previewEncoderRequested, false);
  });
});

test('machine: TWIST_CONCURRENCY ghi đè và kẹp 1–16', () => {
  withEnv({TWIST_CONCURRENCY: '3'}, () => assert.equal(machineProfile().concurrency, 3));
  withEnv({TWIST_CONCURRENCY: '0'}, () => assert.equal(machineProfile().concurrency, 1));
  withEnv({TWIST_CONCURRENCY: '99'}, () => assert.equal(machineProfile().concurrency, 16));
  withEnv({TWIST_CONCURRENCY: 'abc'}, () => {
    const c = machineProfile().concurrency;
    assert.ok(c >= 2 && c <= 8, 'giá trị rác thì về mặc định, được ' + c);
  });
});

test('machine: TWIST_CONTACT_POOL / TWIST_CACHE_MAX_GB / TWIST_NODE_HEAP_MB kẹp đúng biên', () => {
  withEnv({TWIST_CONTACT_POOL: '2'}, () => assert.equal(machineProfile().contactPool, 2));
  withEnv({TWIST_CONTACT_POOL: '99'}, () => assert.equal(machineProfile().contactPool, 8));
  withEnv({TWIST_CACHE_MAX_GB: '4'}, () => assert.equal(machineProfile().cacheMaxBytes, 4 * GB));
  withEnv({TWIST_CACHE_MAX_GB: '0.1'}, () => assert.equal(machineProfile().cacheMaxBytes, 0.5 * GB));
  withEnv({TWIST_CACHE_MAX_GB: 'xyz'}, () => assert.equal(machineProfile().cacheMaxBytes, 2 * GB));
  withEnv({TWIST_NODE_HEAP_MB: '8192'}, () => assert.equal(machineProfile().nodeHeapMb, 8192));
  withEnv({TWIST_NODE_HEAP_MB: '100'}, () => assert.equal(machineProfile().nodeHeapMb, 512));
  withEnv({TWIST_NODE_HEAP_MB: '99999'}, () => assert.equal(machineProfile().nodeHeapMb, 12288));
});

test('machine: NVENC chỉ dùng khi xin rõ và ffmpeg có encoder', () => {
  assert.equal(resolvePreviewEncoder('h264_nvenc', ['libx264', 'h264_nvenc']), 'h264_nvenc');
  assert.equal(resolvePreviewEncoder('h264_nvenc', ['libx264']), 'libx264');
  assert.equal(resolvePreviewEncoder('libx264', ['libx264', 'h264_nvenc']), 'libx264');
  withEnv({TWIST_PREVIEW_ENCODER: 'h264_nvenc'}, () => {
    const p = machineProfile();
    assert.equal(p.previewEncoder, 'h264_nvenc');
    assert.equal(p.previewEncoderRequested, true);
  });
  withEnv({TWIST_PREVIEW_ENCODER: 'nvenc'}, () => assert.equal(machineProfile().previewEncoder, 'libx264'));
});

test('machine: mô tả hồ sơ ghi rõ số luồng, cache, heap bằng tiếng Việt', () => {
  const text = withEnv({TWIST_CONCURRENCY: undefined, TWIST_CACHE_MAX_GB: undefined, TWIST_NODE_HEAP_MB: undefined, TWIST_PREVIEW_ENCODER: undefined}, () => describeMachineProfile());
  assert.match(text, /luồng/);
  assert.match(text, /GB/);
  assert.match(text, /heap Node 4096 MB/);
  assert.match(text, /libx264/);
});

test('machine: renderConcurrency và giới hạn cache đi theo hồ sơ máy', () => {
  withEnv({TWIST_CONCURRENCY: '5'}, () => assert.equal(renderConcurrency(), 5));
  withEnv({TWIST_CONCURRENCY: undefined}, () => {
    const c = renderConcurrency();
    assert.ok(c >= 2 && c <= 8);
  });
  withEnv({TWIST_CACHE_MAX_GB: '4'}, () => assert.equal(renderCacheMaxBytes(), 4 * GB));
  withEnv({TWIST_CACHE_MAX_GB: undefined}, () => assert.equal(renderCacheMaxBytes(), 2 * GB));
});

test('windows: Setup-Studio.cmd kiểm tra Node, trình duyệt, ổ đĩa, đồng hồ', async () => {
  const script = await readFile(join(repoRoot, 'Setup-Studio.cmd'), 'utf8');
  assert.match(script, /process\.versions\.node.*>=23/, 'Node cũ hơn 23 thì tải bản portable 24');
  assert.match(script, /Chrome/, 'kiểm tra Chrome');
  assert.match(script, /Edge/, 'kiểm tra Edge');
  assert.match(script, /10GB/, 'cảnh báo khi ổ còn dưới 10 GB');
  assert.match(script, /Time/, 'nhắc kiểm tra đồng hồ Windows cho Edge TTS');
  assert.ok(!/[^\x00-\x7F]/.test(script), 'script batch phải ASCII thuần để cmd.exe đọc đúng');
});

test('windows: Start-Studio.cmd kiểm tra cài đặt trước khi chạy', async () => {
  const script = await readFile(join(repoRoot, 'Start-Studio.cmd'), 'utf8');
  assert.match(script, /dist\\index\.html/, 'thiếu giao diện thì báo chạy Setup trước');
  assert.match(script, /@remotion\\renderer/, 'thiếu gói dựng thì báo chạy Setup trước');
  assert.match(script, /127\.0\.0\.1:4177/, 'in rõ địa chỉ Studio');
});

test('windows: launcher truyền heap Node cho tiến trình server', async () => {
  const launcher = await readFile(join(repoRoot, 'launch', 'studio.mjs'), 'utf8');
  assert.match(launcher, /--max-old-space-size=/);
  assert.match(launcher, /TWIST_NODE_HEAP_MB/);
});
