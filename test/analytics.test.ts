// Test Phase I: TikTok Analytics (nhập tay, tính tỉ lệ, so sánh, gợi ý) +
// Dashboard builder (gom dữ liệu thật, không bịa số).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir = await mkdtemp(join(tmpdir(), 'twist-analytics-'));
process.env.TWIST_DATA_DIR = dir;
const {
  computeRates, latestSnapshot, compareBy, suggestFromData, summarizeAnalytics,
  upsertEpisode, upsertSnapshot, deleteSnapshot, deleteEpisode, loadAnalytics,
  analyticsCsv, metricSnapshotSchema, episodeMetaSchema, ANALYTICS_DISCLAIMER, durationBucket,
} = await import('../src/analytics.ts');
const {buildDashboard} = await import('../src/dashboard.ts');
import type {AnalyticsEpisode, MetricSnapshot} from '../src/analytics.ts';

test.after(async () => { await rm(dir, {recursive: true, force: true}); });

function snap(over: Partial<MetricSnapshot> & {episodeId: string}): MetricSnapshot {
  return {
    label: '24h', at: '2026-12-01T10:00:00Z', views: 1000, likes: 100, comments: 20, shares: 30,
    favorites: 50, newFollowers: 10, avgWatchSec: 30, completionRate: 60, durationSec: 50, ...over,
  };
}

function episode(id: string, meta: Partial<AnalyticsEpisode['meta']> = {}): AnalyticsEpisode {
  return {
    meta: {episodeId: id, title: 'Tập ' + id, genre: 'Mystery', durationSec: 50, ...meta},
    snapshots: [],
  };
}

// --- Tỉ lệ -----------------------------------------------------------------------
test('tỉ lệ: engagement/share/save/follower/xem trung bình tính đúng', () => {
  const rates = computeRates(snap({episodeId: 'a'}));
  assert.equal(rates.engagementRate, 20); // (100+20+30+50)/1000
  assert.equal(rates.shareRate, 3);
  assert.equal(rates.saveRate, 5);
  assert.equal(rates.followerConversion, 1);
  assert.equal(rates.avgWatchPct, 60);
  assert.equal(rates.completionRate, 60);
});

test('tỉ lệ: 0 lượt xem thì tỉ lệ là null, không chia cho 0', () => {
  const rates = computeRates(snap({episodeId: 'a', views: 0}));
  assert.equal(rates.engagementRate, null);
  assert.equal(rates.shareRate, null);
  assert.equal(rates.avgWatchPct, 60); // vẫn tính được theo thời lượng
  assert.equal(rates.completionRate, 60);
});

test('validation: số âm, completionRate > 100, durationSec = 0 đều bị từ chối', () => {
  assert.equal(metricSnapshotSchema.safeParse(snap({episodeId: 'a', views: -1})).success, false);
  assert.equal(metricSnapshotSchema.safeParse(snap({episodeId: 'a', completionRate: 101})).success, false);
  assert.equal(metricSnapshotSchema.safeParse(snap({episodeId: 'a', durationSec: 0})).success, false);
  assert.equal(metricSnapshotSchema.safeParse(snap({episodeId: 'a', label: '30d' as never})).success, false);
  assert.equal(episodeMetaSchema.safeParse({episodeId: 'a', title: ''}).success, false);
});

// --- Lưu trữ ----------------------------------------------------------------------
test('lưu trữ: upsert snapshot cùng mốc thì ghi đè, mốc khác thì giữ cả hai', async () => {
  await upsertEpisode(episode('ep1').meta);
  await upsertSnapshot(snap({episodeId: 'ep1', label: '24h', views: 100}));
  await upsertSnapshot(snap({episodeId: 'ep1', label: '72h', views: 300}));
  await upsertSnapshot(snap({episodeId: 'ep1', label: '24h', views: 150}));
  const store = await loadAnalytics(dir);
  const ep = store.episodes.find(e => e.meta.episodeId === 'ep1')!;
  assert.equal(ep.snapshots.length, 2);
  assert.equal(ep.snapshots.find(s => s.label === '24h')!.views, 150);
  assert.equal(latestSnapshot(ep)!.label, '72h');
});

test('lưu trữ: nhập snapshot cho tập chưa có thì lỗi rõ ràng, xoá snapshot/tập đúng', async () => {
  await assert.rejects(upsertSnapshot(snap({episodeId: 'chua-co'})), /Chưa có tập/);
  await upsertEpisode(episode('ep2').meta);
  await upsertSnapshot(snap({episodeId: 'ep2', label: '24h'}));
  assert.equal(await deleteSnapshot('ep2', '24h', dir), true);
  assert.equal(await deleteSnapshot('ep2', '24h', dir), false);
  assert.equal(await deleteEpisode('ep2', dir), true);
  assert.equal(await deleteEpisode('ep2', dir), false);
});

// --- So sánh ----------------------------------------------------------------------
test('so sánh: nhóm theo shot mở đầu, trung bình đúng, tập chưa có số liệu đếm riêng', () => {
  const eps = [
    {...episode('a', {openingShot: 'close'}), snapshots: [snap({episodeId: 'a', views: 1000, avgWatchSec: 40, durationSec: 50})]},
    {...episode('b', {openingShot: 'close'}), snapshots: [snap({episodeId: 'b', views: 2000, avgWatchSec: 30, durationSec: 50})]},
    {...episode('c', {openingShot: 'wide'}), snapshots: [snap({episodeId: 'c', views: 1000, likes: 10, comments: 0, shares: 0, favorites: 0, avgWatchSec: 20, durationSec: 50})]},
    episode('d', {openingShot: 'wide'}),
  ];
  const result = compareBy(eps, 'openingShot');
  assert.equal(result.groups.length, 2);
  assert.equal(result.groups[0].key, 'close');
  assert.equal(result.groups[0].episodes, 2);
  assert.equal(result.groups[0].avgWatchPct, 70); // (80+60)/2
  assert.equal(result.groups[1].avgWatchPct, 40);
  assert.equal(result.episodesWithoutData, 1);
});

test('so sánh: bucket độ dài đúng ngưỡng', () => {
  assert.equal(durationBucket(45), '≤ 45s');
  assert.equal(durationBucket(46), '46–65s');
  assert.equal(durationBucket(90), '66–90s');
  assert.equal(durationBucket(91), '> 90s');
});

// --- Gợi ý ------------------------------------------------------------------------
test('gợi ý: shot mở đầu hơn nhau rõ thì gợi ý kèm số liệu; mẫu nhỏ thì nói chưa đủ', () => {
  const eps = [
    {...episode('a', {openingShot: 'close', title: 'Tập A'}), snapshots: [snap({episodeId: 'a', views: 1000, avgWatchSec: 45, durationSec: 50, likes: 200, comments: 50, shares: 50, favorites: 50})]},
    {...episode('b', {openingShot: 'wide', title: 'Tập B'}), snapshots: [snap({episodeId: 'b', views: 1000, avgWatchSec: 20, durationSec: 50, likes: 50, comments: 10, shares: 10, favorites: 10})]},
  ];
  const suggestions = suggestFromData(eps);
  assert.match(suggestions.map(s => s.text).join(' '), /close/);
  assert.match(suggestions.map(s => s.evidence).join(' '), /90%/); // xem TB của close = 45/50
  assert.equal(suggestFromData([])[0].text.includes('Chưa đủ số liệu'), true);
  assert.equal(suggestFromData([eps[0]])[0].text.includes('Chưa đủ số liệu'), true);
});

test('gợi ý: tập hoàn thành thấp thì nhắc kiểm tra hook/nhịp', () => {
  const eps = [
    {...episode('a', {title: 'Tập A'}), snapshots: [snap({episodeId: 'a', completionRate: 25, views: 500})]},
    {...episode('b', {title: 'Tập B'}), snapshots: [snap({episodeId: 'b', completionRate: 80, views: 500})]},
  ];
  const suggestions = suggestFromData(eps);
  assert.match(suggestions.map(s => s.text).join(' '), /Tập “Tập A” chỉ được xem hết 25%/);
});

test('tóm tắt: tổng lượt xem + disclaimer không claim thuật toán TikTok', () => {
  const eps = [
    {...episode('a'), snapshots: [snap({episodeId: 'a', views: 1000})]},
    {...episode('b'), snapshots: [snap({episodeId: 'b', views: 2000})]},
  ];
  const summary = summarizeAnalytics(eps);
  assert.equal(summary.episodes, 2);
  assert.equal(summary.withData, 2);
  assert.equal(summary.totalViews, 3000);
  assert.equal(summary.comparisons.length, 7);
  assert.match(summary.disclaimer, /không biết thuật toán đề xuất riêng của TikTok/);
  assert.match(ANALYTICS_DISCLAIMER, /Không có gì đảm bảo lượt xem hay thu nhập/);
});

// --- CSV --------------------------------------------------------------------------
test('CSV: header đủ cột, giá trị có dấu phẩy thì bọc ngoặc kép', () => {
  const eps = [{...episode('a', {title: 'Tập "A", hay'}), snapshots: [snap({episodeId: 'a'})]}];
  const csv = analyticsCsv(eps);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Lượt xem,Thích,Bình luận/);
  assert.match(lines[1], /"Tập ""A"", hay"/);
  assert.match(lines[1], /,20,3,5,1,60/); // engagement 20, share 3, save 5, follower 1, xem TB 60
});

// --- Dashboard --------------------------------------------------------------------
test('dashboard: đếm đúng từ dữ liệu thật, tập chưa có QC thì pass = null', () => {
  const data = buildDashboard({
    jobs: [
      {id: 'j1', episodeId: 'episode-0001', title: 'Phim 1', status: 'completed', duration: 50},
      {id: 'j2', episodeId: 'episode-0002', title: 'Phim 2', status: 'failed'},
      {id: 'j3', episodeId: 'episode-0003', title: 'Phim 3', status: 'rendering', progress: 40},
      {id: 'j4', episodeId: 'episode-0004', title: 'Phim 4', status: 'queued'},
    ],
    examples: [{id: 'episode-0001', title: 'Mẫu', status: 'completed', duration: 50}],
    assets: 12, characters: 6,
    cache: {segments: 3, bytes: 12345, maxBytes: 2 * 1024 ** 3},
    storageBytes: 999,
    qcById: {'j1': {pass: true, mandatoryFailed: [], warnings: 2, duration: 50}},
    rendererReady: true, voiceVi: 'edge',
  });
  assert.equal(data.counts.completed, 2); // 1 job + 1 mẫu
  assert.equal(data.counts.active, 1);
  assert.equal(data.counts.queued, 1);
  assert.equal(data.counts.failed, 1);
  assert.equal(data.counts.assets, 12);
  assert.equal(data.qc[0].pass, true);
  assert.equal(data.qc[0].warnings, 2);
  assert.equal(data.qc.find(q => q.episodeId === 'episode-0001')?.pass, true);
  assert.equal(data.cache.segments, 3);
  assert.equal(data.storageBytes, 999);
  assert.equal(data.rendererReady, true);
  assert.equal(data.activeJobs[0].id, 'j4'); // mới nhất (đang chờ) lên trước
  assert.equal(data.activeJobs[1].id, 'j3');
});
