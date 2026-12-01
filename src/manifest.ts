// Production Manifest v1 — cấu hình sản xuất, TÁCH RIÊNG khỏi dữ liệu sáng
// tạo (Story). Story sống trong story.json; manifest chỉ giữ hash của story,
// hồ sơ render và việc gán asset theo cảnh. Không trộn hai thứ vào một file.
import {createHash} from 'node:crypto';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {profiles,shots,moves,sounds,subtitleStyles} from './schema.ts';
import {pacingProfiles} from './pacing.ts';
import type {PacingProfileId} from './pacing.ts';
import type {Story} from './schema.ts';

/** Cấu hình mixer (Phase F): volume độc lập từng track + ducking. */
export const audioConfigSchema = z.object({
  narrationVolume: z.number().min(0).max(1.5).default(1),
  dialogueVolume: z.number().min(0).max(1.5).default(1),
  musicVolume: z.number().min(0).max(1.5).default(1),
  ambienceVolume: z.number().min(0).max(1.5).default(1),
  sfxVolume: z.number().min(0).max(1.5).default(1),
  ducking: z.object({
    enabled: z.boolean().default(true),
    amount: z.number().min(0).max(0.95).default(0.74),
    attackSec: z.number().min(0.02).max(1).default(0.16),
    releaseSec: z.number().min(0.02).max(2).default(0.16),
  }).default({enabled: true, amount: 0.74, attackSec: 0.16, releaseSec: 0.16}),
  /** Nhạc nền import (mã asset trong Thư viện) — để trống thì dùng nhạc tổng hợp. */
  musicAssetId: z.string().max(120).default(''),
});
export type AudioConfigManifest = z.infer<typeof audioConfigSchema>;

/** Sửa tay một cue phụ đề (Phase F): đổi text / dời thời gian, theo chỉ số cue trong cảnh. */
export const subtitleEditSchema = z.object({
  sceneId: z.string().min(1).max(25),
  cueIndex: z.number().int().min(0).max(50),
  text: z.string().max(200).optional(),
  startSec: z.number().min(0).max(18).optional(),
  endSec: z.number().min(0).max(18).optional(),
});
export type SubtitleEditManifest = z.infer<typeof subtitleEditSchema>;

/** Cấu hình phụ đề (Phase F): preset + font từ Thư viện + vị trí + sửa tay. */
export const subtitleConfigSchema = z.object({
  preset: z.enum(subtitleStyles).default('cinematic'),
  /** Font import (mã asset danh mục 'font') — để trống thì dùng Arial. */
  fontAssetId: z.string().max(120).default(''),
  position: z.enum(['bottom', 'top']).default('bottom'),
  edits: z.array(subtitleEditSchema).max(100).default([]),
});
export type SubtitleConfigManifest = z.infer<typeof subtitleConfigSchema>;

export const manifestVersion = 1 as const;

export const renderProfiles = ['tiktok-discovery', 'tiktok-story', 'creator-rewards', 'serialized'] as const;
export type RenderProfile = typeof renderProfiles[number];
export const renderProfileNames: Record<RenderProfile, string> = {
  'tiktok-discovery': 'TikTok Discovery (30–60s)',
  'tiktok-story': 'TikTok Story (65–90s)',
  'creator-rewards': 'Creator Rewards (65–120s)',
  'serialized': 'Mystery nhiều tập (60–120s)',
};
export const renderProfileSeconds: Record<RenderProfile, {min: number; max: number}> = {
  'tiktok-discovery': {min: 30, max: 60},
  'tiktok-story': {min: 65, max: 90},
  'creator-rewards': {min: 65, max: 120},
  'serialized': {min: 60, max: 120},
};

export const assetCategories = ['character', 'character-expression', 'character-pose', 'background', 'midground', 'foreground', 'prop', 'overlay', 'video', 'voice', 'music', 'sfx', 'font'] as const;
export type AssetCategory = typeof assetCategories[number];

export const manifestAssetSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  category: z.enum(assetCategories),
  fileType: z.string().min(1).max(12),
  size: z.number().int().min(0),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.enum(['import', 'builtin', 'user']),
  license: z.string().max(200).default(''),
  commercialUse: z.enum(['yes', 'no', 'unknown']).default('unknown'),
  characterId: z.string().min(1).max(60).optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  width: z.number().int().min(1).max(8192).optional(),
  height: z.number().int().min(1).max(8192).optional(),
  durationSec: z.number().min(0).max(3600).optional(),
  hasAlpha: z.boolean().optional(),
});
export type ManifestAsset = z.infer<typeof manifestAssetSchema>;

export const manifestSceneSchema = z.object({
  sceneId: z.string().min(1).max(25),
  // Gán asset thật bằng ID trong Thư viện (Phase C) — tên cũ từ Phase B vẫn
  // được tra theo tên để tương thích ngược, không khớp thì cảnh báo khi dựng.
  backgroundAsset: z.string().max(200).default(''),
  midgroundAsset: z.string().max(200).default(''),
  foregroundAsset: z.string().max(200).default(''),
  overlayAssets: z.array(z.string().max(200)).max(5).default([]),
  characterAssets: z.array(z.string().max(200)).max(3).default([]),
  notes: z.string().max(200).default(''),
  // Hiệu ứng âm thanh theo cảnh (Phase F): âm tổng hợp chọn tay (ghi vào
  // story.sounds khi lưu) + asset SFX import trong Thư viện (trộn thật).
  sfxAssets: z.array(z.string().max(120)).max(5).default([]),
  // Cấu hình hình ảnh 2.5D (Phase D): hệ số parallax từng lớp, ghi đè ánh
  // sáng, kế thừa vị trí nhân vật từ cảnh trước. Toàn bộ là optional — manifest
  // cũ (Phase B/C) không có các field này vẫn đọc được, dùng mặc định.
  parallax: z.object({
    background: z.number().min(0).max(2).optional(),
    midground: z.number().min(0).max(2).optional(),
    character: z.number().min(0).max(2).optional(),
    foreground: z.number().min(0).max(2).optional(),
  }).default({}),
  lighting: z.object({
    preset: z.enum(['night', 'day', 'neon', 'flicker', 'window', 'phone']).optional(),
    intensity: z.number().min(0).max(1.5).default(1),
    flicker: z.boolean().optional(),
  }).default({intensity: 1}),
  continuity: z.object({
    inherit: z.boolean().default(false),
    overrides: z.record(z.string(), z.object({
      x: z.number().min(65).max(475).optional(),
      facing: z.enum(['left', 'right']).optional(),
    })).default({}),
  }).default({inherit: false, overrides: {}}),
  // Đạo diễn camera theo cảnh (Phase E): chỉ ghi khi người dùng chọn tay
  // trong wizard — cảnh không có override thì đạo diễn tự chọn + sửa lặp.
  camera: z.object({
    shot: z.enum(shots).optional(),
    move: z.enum(moves).optional(),
  }).default({}),
});
export type ManifestScene = z.infer<typeof manifestSceneSchema>;

export const manifestSchema = z.object({
  manifestVersion: z.literal(1),
  projectId: z.string().uuid(),
  title: z.string().min(2).max(90),
  createdAt: z.string(),
  updatedAt: z.string(),
  storyHash: z.string().regex(/^[a-f0-9]{64}$/),
  storyTitle: z.string().min(2).max(90),
  render: z.object({
    profile: z.enum(renderProfiles).default('tiktok-discovery'),
    quality: z.enum(['preview', 'standard', 'high']).default('standard'),
    subtitleStyle: z.enum(subtitleStyles).default('cinematic'),
    voice: z.enum(profiles).default('narrator'),
    language: z.enum(['vi', 'en']).default('vi'),
    targetSeconds: z.union([z.literal(30), z.literal(45), z.literal(60)]).default(45),
    /** Khung hình/giây (Phase G): 30 mặc định; 60 chỉ dùng với chất lượng cao. */
    fps: z.union([z.literal(30), z.literal(60)]).default(30),
  }),
  scenes: z.array(manifestSceneSchema),
  assets: z.array(manifestAssetSchema).default([]),
  // Series nhiều tập (Phase G): tên series + mùa + số tập. Mặc định rỗng —
  // manifest cũ không có field này vẫn đọc được.
  series: z.object({
    name: z.string().max(90).default(''),
    season: z.number().int().min(1).max(99).default(1),
    episode: z.number().int().min(1).max(999).default(1),
  }).default({name: '', season: 1, episode: 1}),
  // Cover (Phase G): thời điểm lấy khung (để trống = giữa cảnh twist cuối),
  // tiêu đề, font trong Thư viện, màu chữ, vị trí chữ.
  cover: z.object({
    frameSeconds: z.number().min(0).max(600).optional(),
    title: z.string().max(90).default(''),
    fontAssetId: z.string().max(120).default(''),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#FFFFFF'),
    position: z.enum(['top', 'center', 'bottom']).default('bottom'),
  }).default({title: '', fontAssetId: '', color: '#FFFFFF', position: 'bottom'}),
  // Nhịp phim (Phase E): profile pacing + ghi đè thời lượng từng cảnh.
  // Toàn bộ optional với default — manifest cũ vẫn đọc được.
  pacing: z.object({
    profile: z.enum(pacingProfiles).default('fast-mystery'),
    sceneSeconds: z.record(z.string(), z.number().min(1.5).max(18)).default({}),
  }).default({profile: 'fast-mystery', sceneSeconds: {}}),
  // Âm thanh + phụ đề (Phase F): cấu hình mixer và preset phụ đề.
  // Toàn bộ optional với default — manifest cũ vẫn đọc được.
  audio: audioConfigSchema.default({
    narrationVolume: 1, dialogueVolume: 1, musicVolume: 1, ambienceVolume: 1, sfxVolume: 1,
    ducking: {enabled: true, amount: 0.74, attackSec: 0.16, releaseSec: 0.16}, musicAssetId: '',
  }),
  subtitles: subtitleConfigSchema.default({preset: 'cinematic', fontAssetId: '', position: 'bottom', edits: []}),
});
export type ProductionManifest = z.infer<typeof manifestSchema>;

/** SHA-256 của story đã validate — dùng để biết manifest này thuộc về đúng bản story nào. */
export function storyHash(story: Story): string {
  return createHash('sha256').update(JSON.stringify(story)).digest('hex');
}

export interface ManifestOptions {
  profile?: RenderProfile;
  quality?: 'preview' | 'standard' | 'high';
  subtitleStyle?: Story['subtitleStyle'];
  voice?: Story['voice'];
  language?: Story['language'];
  targetSeconds?: 30 | 45 | 60;
  fps?: 30 | 60;
  series?: {name?: string; season?: number; episode?: number};
  cover?: {frameSeconds?: number; title?: string; fontAssetId?: string; color?: string; position?: 'top' | 'center' | 'bottom'};
  scenes?: Array<Omit<ManifestScene, 'parallax' | 'lighting' | 'continuity' | 'camera'> & Partial<Pick<ManifestScene, 'parallax' | 'lighting' | 'continuity' | 'camera'>>>;
  assets?: ManifestAsset[];
  pacing?: {profile?: PacingProfileId; sceneSeconds?: Record<string, number>};
  audio?: Omit<Partial<AudioConfigManifest>, 'ducking'> & {ducking?: Partial<AudioConfigManifest['ducking']>};
  subtitles?: Partial<SubtitleConfigManifest>;
  projectId?: string;
  createdAt?: string;
}

export function createManifest(story: Story, options: ManifestOptions = {}): ProductionManifest {
  // 60fps tốn gấp đôi thời gian dựng nên chỉ dùng với chất lượng cao —
  // đây là "lý do chính đáng" để bật 60fps, không bật bừa cho bản nháp.
  if (options.fps === 60 && (options.quality ?? 'standard') !== 'high') {
    throw Error('60fps chỉ dùng với chất lượng cao (high) — tốn gấp đôi thời gian dựng, chỉ nên bật cho bản final chất lượng cao.');
  }
  const now = new Date().toISOString();
  const manifest = {
    manifestVersion: 1 as const,
    projectId: options.projectId ?? randomUUID(),
    title: story.title,
    createdAt: options.createdAt ?? now,
    updatedAt: now,
    storyHash: storyHash(story),
    storyTitle: story.title,
    render: {
      profile: options.profile ?? 'tiktok-discovery',
      quality: options.quality ?? 'standard',
      subtitleStyle: options.subtitleStyle ?? story.subtitleStyle,
      voice: options.voice ?? story.voice,
      language: options.language ?? story.language,
      targetSeconds: options.targetSeconds ?? 45,
      fps: options.fps ?? 30,
    },
    series: {
      name: options.series?.name ?? '',
      season: options.series?.season ?? 1,
      episode: options.series?.episode ?? 1,
    },
    cover: {
      frameSeconds: options.cover?.frameSeconds,
      title: options.cover?.title ?? '',
      fontAssetId: options.cover?.fontAssetId ?? '',
      color: options.cover?.color ?? '#FFFFFF',
      position: options.cover?.position ?? 'bottom',
    },
    scenes: options.scenes ?? story.scenes.map(s => ({sceneId: s.id, backgroundAsset: '', characterAssets: [], notes: ''})),
    assets: options.assets ?? [],
    pacing: {profile: options.pacing?.profile ?? 'fast-mystery', sceneSeconds: options.pacing?.sceneSeconds ?? {}},
    audio: {
      narrationVolume: options.audio?.narrationVolume ?? 1, dialogueVolume: options.audio?.dialogueVolume ?? 1,
      musicVolume: options.audio?.musicVolume ?? 1, ambienceVolume: options.audio?.ambienceVolume ?? 1,
      sfxVolume: options.audio?.sfxVolume ?? 1,
      ducking: {...{enabled: true, amount: 0.74, attackSec: 0.16, releaseSec: 0.16}, ...(options.audio?.ducking ?? {})},
      musicAssetId: options.audio?.musicAssetId ?? '',
    },
    subtitles: {
      preset: options.subtitles?.preset ?? options.subtitleStyle ?? story.subtitleStyle,
      fontAssetId: options.subtitles?.fontAssetId ?? '',
      position: options.subtitles?.position ?? 'bottom',
      edits: options.subtitles?.edits ?? [],
    },
  };
  return manifestSchema.parse(manifest);
}

/** Validate manifest nhập vào. Sai version thì báo rõ, không lặng lẽ đọc. */
export function validateManifest(input: unknown): ProductionManifest {
  const parsed = manifestSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  const version = (input as {manifestVersion?: unknown} | null)?.manifestVersion;
  if (version !== undefined && version !== 1) {
    throw Error(`Production Manifest version ${String(version)} chưa được hỗ trợ. Studio hiện chỉ đọc manifest version 1.`);
  }
  const first = parsed.error.issues[0];
  throw Error('Manifest không hợp lệ: ' + (first ? first.path.join('.') + ' · ' + first.message : 'không rõ nguyên nhân.'));
}
