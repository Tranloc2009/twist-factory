// Dashboard (Phase I) — gom dữ liệu THẬT đã có trong Studio thành một object
// cho màn Tổng quan: không bịa số, tập nào chưa dựng xong thì không có QC,
// thư viện/cache đọc từ trạng thái thật. Thuần logic, test được bằng số.
import type {Status} from './queue.ts';

export interface DashboardFilmItem {
  id: string;
  episodeId?: string;
  title?: string;
  genre?: string;
  duration?: number;
  status: Status;
  approved?: boolean;
}

export interface DashboardQcItem {
  episodeId: string;
  title: string;
  /** null = chưa có quality-report.json (chưa dựng xong hoặc phim cũ). */
  pass: boolean | null;
  mandatoryFailed: string[];
  warnings: number;
  duration?: number;
}

export interface DashboardData {
  counts: {completed: number; active: number; queued: number; failed: number; assets: number; characters: number};
  recent: DashboardFilmItem[];
  activeJobs: {id: string; episodeId?: string; title?: string; status: Status; progress?: number}[];
  cache: {segments: number; bytes: number; maxBytes: number};
  storageBytes: number;
  qc: DashboardQcItem[];
  rendererReady: boolean;
  voiceVi: string;
}

export interface DashboardInput {
  jobs: {id: string; episodeId?: string; title?: string; genre?: string; duration?: number; status: Status; approved?: boolean; progress?: number}[];
  examples: {id: string; title?: string; genre?: string; duration?: number; status?: Status | string}[];
  assets: number;
  characters: number;
  cache: {segments: number; bytes: number; maxBytes: number};
  storageBytes: number;
  qcById: Record<string, {pass: boolean; mandatoryFailed: string[]; warnings: number; duration?: number} | null>;
  rendererReady: boolean;
  voiceVi: string;
}

const activeStatuses: Status[] = ['writing', 'validating', 'storyboarding', 'audio', 'compiling', 'rendering', 'quality'];

export function buildDashboard(input: DashboardInput): DashboardData {
  const completed = input.jobs.filter(j => j.status === 'completed');
  const qc: DashboardQcItem[] = [];
  for (const job of [...completed].reverse().slice(0, 6)) {
    const report = input.qcById[job.id] ?? null;
    qc.push({
      episodeId: job.episodeId ?? job.id,
      title: job.title ?? 'Chưa đặt tên',
      pass: report ? report.pass : null,
      mandatoryFailed: report?.mandatoryFailed ?? [],
      warnings: report?.warnings ?? 0,
      duration: report?.duration ?? job.duration,
    });
  }
  for (const example of input.examples) {
    if (qc.some(q => q.episodeId === example.id)) continue;
    const report = input.qcById[example.id] ?? null;
    qc.push({
      episodeId: example.id,
      title: example.title ?? 'Phim mẫu',
      pass: report ? report.pass : null,
      mandatoryFailed: report?.mandatoryFailed ?? [],
      warnings: report?.warnings ?? 0,
      duration: report?.duration ?? example.duration,
    });
  }
  return {
    counts: {
      completed: completed.length + input.examples.length,
      active: input.jobs.filter(j => activeStatuses.includes(j.status)).length,
      queued: input.jobs.filter(j => j.status === 'queued' || j.status === 'paused').length,
      failed: input.jobs.filter(j => j.status === 'failed').length,
      assets: input.assets,
      characters: input.characters,
    },
    recent: [...completed].reverse().slice(0, 3).map(j => ({
      id: j.id, episodeId: j.episodeId, title: j.title, genre: j.genre, duration: j.duration, status: j.status, approved: j.approved,
    })),
    activeJobs: input.jobs.filter(j => activeStatuses.includes(j.status) || j.status === 'queued' || j.status === 'paused')
      .slice(-5).reverse().map(j => ({id: j.id, episodeId: j.episodeId, title: j.title, status: j.status, progress: j.progress})),
    cache: input.cache,
    storageBytes: input.storageBytes,
    qc: qc.slice(0, 6),
    rendererReady: input.rendererReady,
    voiceVi: input.voiceVi,
  };
}
