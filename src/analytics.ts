// TikTok Analytics (Phase I) — số liệu nhập TAY từ TikTok Studio, lưu local.
// Không dùng TikTok API, không tự động lấy số liệu, không hứa hẹn lượt xem
// hay thu nhập, không claim biết thuật toán đề xuất của TikTok.
// Mọi tỉ lệ tính từ số liệu người dùng nhập; gợi ý chỉ là so sánh theo
// rule minh bạch kèm số liệu chứng minh — tương quan, không phải nhân quả.
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {shots, styles, subtitleStyles} from './schema.ts';
import {renderProfiles} from './manifest.ts';
import type {RenderProfile} from './manifest.ts';

export const snapshotLabels = ['24h', '72h', '7d'] as const;
export type SnapshotLabel = typeof snapshotLabels[number];
export const snapshotLabelHours: Record<SnapshotLabel, number> = {'24h': 24, '72h': 72, '7d': 168};
export const snapshotLabelNames: Record<SnapshotLabel, string> = {'24h': '24 giờ', '72h': '72 giờ', '7d': '7 ngày'};

/** Một lần chụp số liệu của một tập, nhập tay từ TikTok Studio. */
export const metricSnapshotSchema = z.object({
  episodeId: z.string().min(1).max(120),
  label: z.enum(snapshotLabels),
  /** Ngày giờ chụp số liệu (ISO) — do người dùng nhập, không tự sinh từ TikTok. */
  at: z.string().min(1).max(40),
  views: z.number().int().min(0).max(1_000_000_000),
  likes: z.number().int().min(0).max(1_000_000_000),
  comments: z.number().int().min(0).max(1_000_000_000),
  shares: z.number().int().min(0).max(1_000_000_000),
  favorites: z.number().int().min(0).max(1_000_000_000),
  newFollowers: z.number().int().min(0).max(1_000_000_000),
  avgWatchSec: z.number().min(0).max(3600),
  completionRate: z.number().min(0).max(100),
  durationSec: z.number().min(1).max(3600),
  searchTraffic: z.number().int().min(0).max(1_000_000_000).optional(),
});
export type MetricSnapshot = z.infer<typeof metricSnapshotSchema>;

/** Thuộc tính của một tập dùng để so sánh — lấy từ story/manifest khi tạo,
 *  hoặc nhập tay. Không tự suy ra từ số liệu. */
export const episodeMetaSchema = z.object({
  episodeId: z.string().min(1).max(120),
  title: z.string().min(1).max(120),
  genre: z.string().min(0).max(60).default(''),
  profile: z.enum(renderProfiles).optional(),
  durationSec: z.number().min(0).max(3600).default(0),
  openingShot: z.enum(shots).optional(),
  subtitleStyle: z.enum(subtitleStyles).optional(),
  visualStyle: z.enum(styles).optional(),
  endingBeat: z.string().max(30).default(''),
  seriesName: z.string().max(90).default(''),
  jobId: z.string().max(60).optional(),
  notes: z.string().max(500).default(''),
});
export type EpisodeMeta = z.infer<typeof episodeMetaSchema>;

export interface AnalyticsEpisode {
  meta: EpisodeMeta;
  snapshots: MetricSnapshot[];
}
export interface AnalyticsStore {
  version: 1;
  episodes: AnalyticsEpisode[];
}

const analyticsFile = (base: string = dataDir) => join(base, 'analytics.json');

export async function loadAnalytics(base: string = dataDir): Promise<AnalyticsStore> {
  const store = await loadJson<AnalyticsStore>(analyticsFile(base), {version: 1, episodes: []});
  if (!Array.isArray(store.episodes)) return {version: 1, episodes: []};
  return {version: 1, episodes: store.episodes};
}

export async function saveAnalytics(store: AnalyticsStore, base: string = dataDir): Promise<void> {
  await saveJson(analyticsFile(base), store);
}

export async function upsertEpisode(meta: EpisodeMeta, base: string = dataDir): Promise<AnalyticsEpisode> {
  const store = await loadAnalytics(base);
  const existing = store.episodes.find(e => e.meta.episodeId === meta.episodeId);
  if (existing) {
    existing.meta = {...existing.meta, ...meta, episodeId: existing.meta.episodeId};
    await saveAnalytics(store, base);
    return existing;
  }
  const created: AnalyticsEpisode = {meta, snapshots: []};
  store.episodes.push(created);
  await saveAnalytics(store, base);
  return created;
}

export async function deleteEpisode(episodeId: string, base: string = dataDir): Promise<boolean> {
  const store = await loadAnalytics(base);
  const before = store.episodes.length;
  store.episodes = store.episodes.filter(e => e.meta.episodeId !== episodeId);
  if (store.episodes.length === before) return false;
  await saveAnalytics(store, base);
  return true;
}

/** Một tập chỉ có tối đa một snapshot cho mỗi mốc — nhập lại thì ghi đè mốc đó. */
export async function upsertSnapshot(snapshot: MetricSnapshot, base: string = dataDir): Promise<AnalyticsEpisode> {
  const store = await loadAnalytics(base);
  const episode = store.episodes.find(e => e.meta.episodeId === snapshot.episodeId);
  if (!episode) throw Error(`Chưa có tập “${snapshot.episodeId}” trong Analytics — thêm tập trước rồi mới nhập số liệu.`);
  const index = episode.snapshots.findIndex(s => s.label === snapshot.label);
  if (index >= 0) episode.snapshots[index] = snapshot;
  else episode.snapshots.push(snapshot);
  episode.snapshots.sort((a, b) => snapshotLabelHours[a.label] - snapshotLabelHours[b.label]);
  await saveAnalytics(store, base);
  return episode;
}

export async function deleteSnapshot(episodeId: string, label: SnapshotLabel, base: string = dataDir): Promise<boolean> {
  const store = await loadAnalytics(base);
  const episode = store.episodes.find(e => e.meta.episodeId === episodeId);
  if (!episode) return false;
  const before = episode.snapshots.length;
  episode.snapshots = episode.snapshots.filter(s => s.label !== label);
  if (episode.snapshots.length === before) return false;
  await saveAnalytics(store, base);
  return true;
}

// --- Tỉ lệ ----------------------------------------------------------------------
export interface SnapshotRates {
  /** null khi chưa có lượt xem — không chia cho 0, không bịa tỉ lệ. */
  engagementRate: number | null;
  shareRate: number | null;
  saveRate: number | null;
  followerConversion: number | null;
  avgWatchPct: number | null;
  completionRate: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeRates(s: MetricSnapshot): SnapshotRates {
  const pct = (part: number) => (s.views > 0 ? round2((part / s.views) * 100) : null);
  return {
    engagementRate: pct(s.likes + s.comments + s.shares + s.favorites),
    shareRate: pct(s.shares),
    saveRate: pct(s.favorites),
    followerConversion: pct(s.newFollowers),
    avgWatchPct: s.durationSec > 0 ? round2((s.avgWatchSec / s.durationSec) * 100) : null,
    completionRate: s.completionRate,
  };
}

/** Snapshot mới nhất theo thứ tự 7 ngày → 72 giờ → 24 giờ. */
export function latestSnapshot(episode: AnalyticsEpisode): MetricSnapshot | null {
  const order: SnapshotLabel[] = ['7d', '72h', '24h'];
  for (const label of order) {
    const found = episode.snapshots.find(s => s.label === label);
    if (found) return found;
  }
  return null;
}

// --- So sánh ---------------------------------------------------------------------
export type CompareDimension = 'genre' | 'profile' | 'openingShot' | 'subtitleStyle' | 'visualStyle' | 'durationBucket' | 'endingBeat';
export const compareDimensions: {id: CompareDimension; name: string}[] = [
  {id: 'genre', name: 'Thể loại'},
  {id: 'profile', name: 'Hồ sơ TikTok'},
  {id: 'openingShot', name: 'Shot mở đầu'},
  {id: 'subtitleStyle', name: 'Kiểu phụ đề'},
  {id: 'visualStyle', name: 'Phong cách hình ảnh'},
  {id: 'durationBucket', name: 'Độ dài video'},
  {id: 'endingBeat', name: 'Kiểu kết'},
];
export const compareDimensionNames: Record<CompareDimension, string> =
  Object.fromEntries(compareDimensions.map(d => [d.id, d.name])) as Record<CompareDimension, string>;

export function durationBucket(durationSec: number): string {
  if (durationSec <= 45) return '≤ 45s';
  if (durationSec <= 65) return '46–65s';
  if (durationSec <= 90) return '66–90s';
  return '> 90s';
}

export interface CompareGroup {
  key: string;
  episodes: number;
  views: number;
  avgEngagement: number | null;
  avgWatchPct: number | null;
  avgCompletion: number | null;
}
export interface CompareResult {
  dimension: CompareDimension;
  groups: CompareGroup[];
  episodesWithoutData: number;
}

function dimensionKey(episode: AnalyticsEpisode, dimension: CompareDimension): string {
  const meta = episode.meta;
  switch (dimension) {
    case 'genre': return meta.genre || '(chưa ghi thể loại)';
    case 'profile': return meta.profile ?? '(chưa ghi hồ sơ)';
    case 'openingShot': return meta.openingShot ?? '(chưa ghi shot mở đầu)';
    case 'subtitleStyle': return meta.subtitleStyle ?? '(chưa ghi kiểu phụ đề)';
    case 'visualStyle': return meta.visualStyle ?? '(chưa ghi phong cách)';
    case 'durationBucket': return durationBucket(meta.durationSec || 0);
    case 'endingBeat': return meta.endingBeat || '(chưa ghi kiểu kết)';
  }
}

const mean = (values: number[]): number | null =>
  values.length ? round2(values.reduce((n, v) => n + v, 0) / values.length) : null;

/** So sánh các tập theo một chiều, dùng snapshot mới nhất của mỗi tập.
 *  Chỉ tập có lượt xem > 0 mới vào bảng — tập chưa có số liệu được đếm riêng. */
export function compareBy(episodes: AnalyticsEpisode[], dimension: CompareDimension): CompareResult {
  const groups = new Map<string, {episodes: AnalyticsEpisode[]; snapshots: MetricSnapshot[]}>();
  let episodesWithoutData = 0;
  for (const episode of episodes) {
    const snap = latestSnapshot(episode);
    if (!snap || snap.views <= 0) { episodesWithoutData++; continue; }
    const key = dimensionKey(episode, dimension);
    const group = groups.get(key) ?? {episodes: [], snapshots: []};
    group.episodes.push(episode);
    group.snapshots.push(snap);
    groups.set(key, group);
  }
  const result: CompareGroup[] = [];
  for (const [key, group] of groups) {
    const rates = group.snapshots.map(computeRates);
    result.push({
      key,
      episodes: group.episodes.length,
      views: group.snapshots.reduce((n, s) => n + s.views, 0),
      avgEngagement: mean(rates.map(r => r.engagementRate).filter((v): v is number => v !== null)),
      avgWatchPct: mean(rates.map(r => r.avgWatchPct).filter((v): v is number => v !== null)),
      avgCompletion: mean(rates.map(r => r.completionRate)),
    });
  }
  result.sort((a, b) => (b.avgEngagement ?? -1) - (a.avgEngagement ?? -1));
  return {dimension, groups: result, episodesWithoutData};
}

// --- Gợi ý theo rule --------------------------------------------------------------
export interface AnalyticsSuggestion {
  text: string;
  /** Số liệu chứng minh — hiển thị kèm gợi ý để người dùng tự kiểm chứng. */
  evidence: string;
}

export const ANALYTICS_DISCLAIMER =
  'Gợi ý này chỉ là so sánh số liệu do bạn tự nhập từ TikTok Studio — tương quan trong dữ liệu của bạn, không phải nguyên nhân, và Studio không biết thuật toán đề xuất riêng của TikTok. Không có gì đảm bảo lượt xem hay thu nhập.';

function usableEpisodes(episodes: AnalyticsEpisode[]): {episode: AnalyticsEpisode; snap: MetricSnapshot; rates: SnapshotRates}[] {
  return episodes
    .map(episode => ({episode, snap: latestSnapshot(episode)}))
    .filter((x): x is {episode: AnalyticsEpisode; snap: MetricSnapshot} => x.snap !== null && x.snap.views > 0)
    .map(x => ({...x, rates: computeRates(x.snap)}));
}

/**
 * Gợi ý minh bạch từ số liệu thật. Mỗi gợi ý nêu rõ nhóm nào, hơn bao nhiêu,
 * trên bao nhiêu tập — người dùng tự kiểm chứng được. Không gợi ý khi mẫu
 * quá nhỏ hoặc không có chênh lệch rõ ràng.
 */
export function suggestFromData(episodes: AnalyticsEpisode[]): AnalyticsSuggestion[] {
  const usable = usableEpisodes(episodes);
  const suggestions: AnalyticsSuggestion[] = [];
  if (usable.length < 2) {
    suggestions.push({
      text: 'Chưa đủ số liệu để so sánh — nhập snapshot cho ít nhất 2 tập (mốc 24 giờ là đủ để bắt đầu).',
      evidence: `Hiện có ${usable.length} tập có số liệu dùng được (cần lượt xem > 0).`,
    });
    return suggestions;
  }
  const byOpening = compareBy(episodes, 'openingShot');
  if (byOpening.groups.length >= 2) {
    const [best, ...rest] = byOpening.groups;
    const worst = rest.at(-1)!;
    if (best.avgWatchPct !== null && worst.avgWatchPct !== null && best.avgWatchPct - worst.avgWatchPct >= 5) {
      suggestions.push({
        text: `Shot mở đầu “${best.key}” giữ người xem lâu hơn “${worst.key}” — cân nhắc mở đầu các tập sau bằng shot này.`,
        evidence: `Xem trung bình ${best.avgWatchPct}% (${best.episodes} tập, ${best.views} lượt xem) so với ${worst.avgWatchPct}% (${worst.episodes} tập, ${worst.views} lượt xem).`,
      });
    }
  }
  const bySubtitle = compareBy(episodes, 'subtitleStyle');
  if (bySubtitle.groups.length >= 2) {
    const [best, ...rest] = bySubtitle.groups;
    const worst = rest.at(-1)!;
    if (best.avgEngagement !== null && worst.avgEngagement !== null && best.avgEngagement - worst.avgEngagement >= 0.5) {
      suggestions.push({
        text: `Kiểu phụ đề “${best.key}” có tương tác cao hơn “${worst.key}” — thử dùng kiểu này cho tập tiếp theo rồi so lại.`,
        evidence: `Tương tác ${best.avgEngagement}% (${best.episodes} tập) so với ${worst.avgEngagement}% (${worst.episodes} tập).`,
      });
    }
  }
  const byDuration = compareBy(episodes, 'durationBucket');
  if (byDuration.groups.length >= 2) {
    const [best, ...rest] = byDuration.groups;
    const worst = rest.at(-1)!;
    if (best.avgCompletion !== null && worst.avgCompletion !== null && best.avgCompletion - worst.avgCompletion >= 10) {
      suggestions.push({
        text: `Video dài ${best.key} được xem hết nhiều hơn nhóm ${worst.key} — độ dài này đang hợp với cách kể của bạn.`,
        evidence: `Hoàn thành ${best.avgCompletion}% (${best.episodes} tập) so với ${worst.avgCompletion}% (${worst.episodes} tập).`,
      });
    }
  }
  const ranked = [...usable].sort((a, b) => (b.rates.engagementRate ?? 0) - (a.rates.engagementRate ?? 0));
  const top = ranked[0];
  if (top.rates.engagementRate !== null) {
    const smallSample = top.snap.views < 100 ? ' Mẫu còn nhỏ (dưới 100 lượt xem) nên kết luận này chưa chắc.' : '';
    suggestions.push({
      text: `Tập tương tác tốt nhất hiện tại là “${top.episode.meta.title}” — xem lại hook, shot mở đầu và kiểu kết của tập này để tái dùng cho tập sau.${smallSample}`,
      evidence: `Tương tác ${top.rates.engagementRate}% trên ${top.snap.views} lượt xem (mốc ${snapshotLabelNames[top.snap.label]}).`,
    });
  }
  const lowCompletion = usable.filter(x => x.rates.completionRate < 40);
  for (const item of lowCompletion) {
    suggestions.push({
      text: `Tập “${item.episode.meta.title}” chỉ được xem hết ${item.rates.completionRate}% — kiểm tra hook đầu và nhịp ở giữa phim, có thể lời kể dài hơn mức người xem chịu được ở độ dài này.`,
      evidence: `Hoàn thành ${item.rates.completionRate}%, xem trung bình ${item.rates.avgWatchPct ?? '—'}% trên ${item.snap.views} lượt xem.`,
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      text: 'Chưa thấy chênh lệch rõ ràng giữa các nhóm (shot mở đầu, phụ đề, độ dài) — nhập thêm snapshot mốc 7 ngày để mẫu ổn định hơn rồi so lại.',
      evidence: `${usable.length} tập có số liệu, chưa có nhóm nào hơn nhóm khác đủ rõ để gợi ý.`,
    });
  }
  return suggestions;
}

export interface AnalyticsSummary {
  episodes: number;
  withData: number;
  totalViews: number;
  comparisons: CompareResult[];
  suggestions: AnalyticsSuggestion[];
  disclaimer: string;
}

export function summarizeAnalytics(episodes: AnalyticsEpisode[]): AnalyticsSummary {
  const usable = usableEpisodes(episodes);
  return {
    episodes: episodes.length,
    withData: usable.length,
    totalViews: usable.reduce((n, x) => n + x.snap.views, 0),
    comparisons: compareDimensions.map(d => compareBy(episodes, d.id)),
    suggestions: suggestFromData(episodes),
    disclaimer: ANALYTICS_DISCLAIMER,
  };
}

// --- Xuất CSV -----------------------------------------------------------------------
function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** Bảng số liệu để mở bằng Excel/Sheets — chỉ chứa số liệu người dùng đã nhập. */
export function analyticsCsv(episodes: AnalyticsEpisode[]): string {
  const header = ['Tập', 'Thể loại', 'Hồ sơ', 'Shot mở đầu', 'Kiểu phụ đề', 'Phong cách', 'Độ dài (s)', 'Mốc',
    'Lượt xem', 'Thích', 'Bình luận', 'Chia sẻ', 'Lưu', 'Follower mới', 'Xem TB (s)', 'Hoàn thành (%)',
    'Tương tác (%)', 'Chia sẻ (%)', 'Lưu (%)', 'Follower (%)', 'Xem TB (%)'];
  const rows: string[][] = [];
  for (const episode of episodes) {
    for (const snap of episode.snapshots) {
      const rates = computeRates(snap);
      rows.push([
        episode.meta.title, episode.meta.genre, episode.meta.profile ?? '', episode.meta.openingShot ?? '',
        episode.meta.subtitleStyle ?? '', episode.meta.visualStyle ?? '', String(episode.meta.durationSec || snap.durationSec),
        snapshotLabelNames[snap.label],
        String(snap.views), String(snap.likes), String(snap.comments), String(snap.shares),
        String(snap.favorites), String(snap.newFollowers), String(snap.avgWatchSec), String(snap.completionRate),
        rates.engagementRate === null ? '' : String(rates.engagementRate),
        rates.shareRate === null ? '' : String(rates.shareRate),
        rates.saveRate === null ? '' : String(rates.saveRate),
        rates.followerConversion === null ? '' : String(rates.followerConversion),
        rates.avgWatchPct === null ? '' : String(rates.avgWatchPct),
      ]);
    }
  }
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\n') + '\n';
}

export type {RenderProfile} from './manifest.ts';
