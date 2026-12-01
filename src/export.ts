// Phase G — Hồ sơ TikTok, kiểm tra hồ sơ, metadata và giấy phép asset.
// Thuần logic, không chạm DOM hay mạng — test được bằng số. Mọi gợi ý đều
// là template xác định từ kịch bản đã nhập, không gọi AI. Không bao giờ
// claim video hay tài khoản tự động đủ điều kiện Creator Rewards.
import type {Film, Story} from './schema.ts';
import type {ProductionManifest, RenderProfile} from './manifest.ts';
import {PACING_PARAMS} from './pacing.ts';
import type {PacingProfileId} from './pacing.ts';

export interface TikTokProfileDef {
  id: RenderProfile;
  name: string;
  minSec: number;
  maxSec: number;
  pacing: PacingProfileId;
  description: string;
  hookNote: string;
  endingNote: string;
  requiresTwists: number;
  /** Chỉ chuẩn bị video có đặc điểm có thể phù hợp — không cam kết đủ điều kiện. */
  rewardsNote?: string;
  needsSeries?: boolean;
  needsCliffhanger?: boolean;
}

export const TIKTOK_PROFILES: Record<RenderProfile, TikTokProfileDef> = {
  'tiktok-discovery': {
    id: 'tiktok-discovery', name: 'TikTok Discovery', minSec: 30, maxSec: 60, pacing: 'fast-mystery', requiresTwists: 2,
    description: '30–60 giây, hook mạnh, nhịp nhanh nhưng dễ hiểu, kết mạnh.',
    hookNote: 'Hook phải xuất hiện ngay trong vài giây đầu.',
    endingNote: 'Kết phải rõ ràng và mạnh.',
  },
  'tiktok-story': {
    id: 'tiktok-story', name: 'TikTok Story', minSec: 65, maxSec: 90, pacing: 'psychological-thriller', requiresTwists: 2,
    description: '65–90 giây, kể chi tiết hơn, phát triển nhân vật, nhiều reveal, payoff cảm xúc.',
    hookNote: 'Hook mở đầu, sau đó kể chậm lại để phát triển nhân vật.',
    endingNote: 'Kết cần payoff cảm xúc, không kết cụt.',
  },
  'creator-rewards': {
    id: 'creator-rewards', name: 'Creator Rewards Candidate', minSec: 65, maxSec: 120, pacing: 'emotional-drama', requiresTwists: 2,
    description: '65–120 giây, truyện gốc, dựng chất lượng cao, không cảnh thừa, không slideshow lặp lại, không biên tập lại từ video người khác.',
    hookNote: 'Hook mạnh và truyện phải là truyện gốc.',
    endingNote: 'Kết có ý nghĩa, không filler.',
    rewardsNote: 'Hồ sơ này chỉ chuẩn bị video có đặc điểm có thể phù hợp với chương trình Creator Rewards — không cam kết video hay tài khoản đủ điều kiện. TikTok xét duyệt theo tiêu chí riêng của nền tảng.',
  },
  'serialized': {
    id: 'serialized', name: 'Serialized Mystery', minSec: 60, maxSec: 120, pacing: 'fast-mystery', requiresTwists: 2,
    needsSeries: true, needsCliffhanger: true,
    description: '60–120 giây, nhân vật quen thuộc, phong cách nhất quán, liên tục giữa các tập, story arc, cliffhanger, quản lý season.',
    hookNote: 'Mỗi tập mở bằng hook riêng, vẫn giữ mạch series.',
    endingNote: 'Kết tập bằng cliffhanger để người xem muốn xem tập sau.',
  },
};

export interface ProfileCheck {profile: RenderProfile; pass: boolean; warnings: string[]}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Cảnh "thừa": không lời kể, không thoại, không đạo cụ, nhân vật chỉ đứng yên. */
function isFillerScene(scene: Story['scenes'][number]): boolean {
  return !scene.narration.trim() && scene.dialogue.length === 0 && scene.props.length === 0 &&
    scene.actors.every(a => a.action === 'idle' || a.action === 'stand');
}

/**
 * Kiểm tra phim có đạt yêu cầu hồ sơ TikTok không. Chỉ cảnh báo, không tự
 * sửa kịch bản hay thêm/bớt cảnh. durationSec là thời lượng thật (WAV) khi
 * đã dựng xong, hoặc tổng thời lượng kịch bản khi mới xem trước.
 */
export function checkTikTokProfile(story: Story, durationSec: number, profileId: RenderProfile,
    opts: {seriesName?: string} = {}): ProfileCheck {
  const def = TIKTOK_PROFILES[profileId] ?? TIKTOK_PROFILES['tiktok-discovery'];
  const warnings: string[] = [];
  const dur = round1(durationSec);
  if (dur < def.minSec) warnings.push(`Phim dài ${dur}s, ngắn hơn hồ sơ ${def.name} (tối thiểu ${def.minSec}s) — cần thêm cảnh hoặc kéo dài lời kể, studio không tự thêm cảnh filler.`);
  if (dur > def.maxSec) warnings.push(`Phim dài ${dur}s, vượt hồ sơ ${def.name} (tối đa ${def.maxSec}s) — cần rút ngắn kịch bản, studio không tự cắt lời thoại.`);
  if (story.scenes[0]?.beat !== 'hook') warnings.push('Cảnh đầu chưa phải hook — ' + def.hookNote);
  if (story.scenes.at(-1)?.beat !== 'ending') warnings.push('Cảnh cuối chưa phải kết — ' + def.endingNote);
  if (story.twists.length < def.requiresTwists) warnings.push(`Hồ sơ yêu cầu ít nhất ${def.requiresTwists} cú twist, hiện có ${story.twists.length}.`);
  if (profileId === 'creator-rewards') {
    const filler = story.scenes.filter(isFillerScene);
    for (const scene of filler) warnings.push(`Cảnh ${scene.id} không có lời kể, thoại, đạo cụ hay hành động — có thể là cảnh thừa cho hồ sơ Creator Rewards.`);
    const locations = new Set(story.scenes.map(s => s.location));
    if (story.scenes.length >= 4 && locations.size <= 1) warnings.push('Cả phim chỉ có 1 bối cảnh — nguy cơ giống slideshow lặp lại, hồ sơ Creator Rewards yêu cầu dựng có chuyển động và thay đổi hình ảnh thật.');
    let run = 1;
    for (let i = 1; i < story.scenes.length; i++) {
      if (story.scenes[i].location === story.scenes[i - 1].location && story.scenes[i].shot === story.scenes[i - 1].shot) run++;
      else run = 1;
      if (run >= 3) { warnings.push('Có 3 cảnh liên tiếp cùng bối cảnh và cùng góc máy — dễ bị xem là slideshow lặp lại.'); break; }
    }
  }
  if (def.needsSeries && !opts.seriesName?.trim()) warnings.push('Hồ sơ Mystery nhiều tập cần tên series — đặt tên series khi lưu project để các tập chia sẻ nhân vật, bối cảnh và asset.');
  if (def.needsCliffhanger) {
    const twistScenes = new Set(story.twists.map(t => t.scene));
    const lastTwo = story.scenes.slice(-2).map(s => s.id);
    if (!lastTwo.some(id => twistScenes.has(id))) warnings.push('Tập này chưa có cliffhanger rõ ràng ở cuối (không có twist trong 2 cảnh cuối) — người xem khó muốn xem tập sau.');
  }
  if (def.needsSeries) {
    const firstCast = new Set(story.scenes[0]?.actors.map(a => a.id) ?? []);
    for (const actorId of firstCast) {
      if (!story.scenes.slice(1).some(s => s.actors.some(a => a.id === actorId))) {
        warnings.push(`Nhân vật ${actorId} chỉ xuất hiện ở cảnh đầu rồi biến mất — kiểm tra tính liên tục của series.`);
      }
    }
  }
  return {profile: def.id, pass: warnings.length === 0, warnings};
}

/** Bỏ dấu tiếng Việt + khoảng trắng để làm hashtag (vd "Bí Ẩn Học Đường" → "BiAnHocDuong"). */
export function hashtagify(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]/g, '');
}

const GENRE_HASHTAGS: Record<string, string[]> = {
  'Mystery': ['#TrinhTham', '#Mystery'],
  'Psychological Thriller': ['#TamLy', '#PsychologicalThriller'],
  'Science Fiction': ['#VienTuong', '#SciFi'],
  'Horror Mystery': ['#KinhDi', '#Horror'],
  'Emotional Drama': ['#CamDong', '#Drama'],
  'Time Travel': ['#XuyenKhong', '#TimeTravel'],
  'School Mystery': ['#HocDuong', '#SchoolMystery'],
  'Urban Legends': ['#TruyenDoThi', '#UrbanLegend'],
  'Supernatural': ['#SieuNhien', '#Supernatural'],
  'Detective': ['#ThamTu', '#Detective'],
  'Unexpected Comedy': ['#HaiHuoc', '#Comedy'],
};

export interface GeneratedMetadata {
  profile: RenderProfile;
  titles: string[];
  caption: string;
  hashtags: string[];
  keywords: string[];
  summary: string;
  aiDisclosure: string;
  seriesName: string;
  episodeNumber: number;
  rewardsNote?: string;
}

/**
 * Sinh metadata từ kịch bản đã nhập bằng template xác định. Không gọi AI.
 * Tiêu đề: tiêu đề chính + tiêu đề phụ trong story + mẫu dự phòng theo tập.
 */
export function generateMetadata(story: Story, opts: {profile?: RenderProfile; seriesName?: string; episodeNumber?: number} = {}): GeneratedMetadata {
  const profile = opts.profile ?? 'tiktok-discovery';
  const def = TIKTOK_PROFILES[profile] ?? TIKTOK_PROFILES['tiktok-discovery'];
  const seriesName = opts.seriesName?.trim() ?? '';
  const episodeNumber = opts.episodeNumber ?? 1;
  const titles: string[] = [];
  const pushTitle = (t?: string) => { if (t && t.trim() && !titles.includes(t.trim())) titles.push(t.trim()); };
  pushTitle(story.title);
  for (const alt of story.alternateTitles) pushTitle(alt);
  pushTitle(seriesName ? `${story.title} — Tập ${episodeNumber} | ${seriesName}` : `${story.title} | ${story.genre}`);
  pushTitle(`${story.title} — ${story.premise.slice(0, 40)}…`);
  const totalSec = round1(story.scenes.reduce((n, s) => n + s.seconds, 0));
  const captionLines = [titles[0], story.premise];
  if (seriesName) captionLines.push(`Tập ${episodeNumber} — ${seriesName}`);
  if (profile === 'serialized') captionLines.push('Xem tiếp tập sau trên kênh.');
  const hashtags: string[] = [];
  const pushTag = (t: string) => { if (t && !hashtags.includes(t)) hashtags.push(t); };
  for (const tag of story.language === 'vi' ? ['#PhimHoatHinh', '#TruyenNgan', '#TikTokVietNam', '#Shorts'] : ['#AnimatedShort', '#ShortStory', '#Shorts']) pushTag(tag);
  for (const tag of GENRE_HASHTAGS[story.genre] ?? []) pushTag(tag);
  if (seriesName) pushTag('#' + hashtagify(seriesName));
  pushTag('#' + hashtagify(story.title));
  const keywords = [...new Set([
    ...story.title.toLowerCase().split(/\s+/).filter(w => w.length > 2),
    story.genre.toLowerCase(),
    ...story.scenes.map(s => s.location),
    ...story.scenes.flatMap(s => s.props.map(p => p.id)),
  ])].slice(0, 12);
  const summary = `${story.premise} Phim có ${story.scenes.length} cảnh, ${story.twists.length} cú twist, dài khoảng ${totalSec}s. Hồ sơ: ${def.name}.` +
    (seriesName ? ` Series “${seriesName}”, tập ${episodeNumber}.` : '');
  const aiDisclosure = 'Nhắc nhở khi đăng: kịch bản có thể được viết với sự hỗ trợ của AI bên ngoài rồi nhập tay vào TWIST FACTORY; hình ảnh và giọng đọc do studio dựng. Nếu TikTok yêu cầu, bật mục khai báo nội dung do AI tạo/chỉnh sửa khi đăng. Studio không tự đăng video.';
  return {profile: def.id, titles: titles.slice(0, 3), caption: captionLines.join('\n'), hashtags: hashtags.slice(0, 10),
    keywords, summary, aiDisclosure, seriesName, episodeNumber, rewardsNote: def.rewardsNote};
}

/** Text cho file tiktok-caption.txt: caption + hashtag ở cuối. */
export function captionFileText(meta: GeneratedMetadata): string {
  return meta.caption + '\n' + meta.hashtags.join(' ') + '\n';
}

/** Text cho file hashtags.txt: mỗi hashtag một dòng. */
export function hashtagsFileText(meta: GeneratedMetadata): string {
  return meta.hashtags.join('\n') + '\n';
}

/**
 * Chọn thời điểm làm cover: giữa cảnh twist/reveal cuối (điểm nhấn của
 * phim), nếu không có thì giữa phim. Trả về giây.
 */
export function pickCoverFrameSeconds(film: Film): number {
  const totalSec = film.frames / 30;
  const twistScene = film.story.twists.at(-1)?.scene;
  const shot = twistScene ? film.shots.find(s => s.id === twistScene) : undefined;
  if (shot) return Math.round(((shot.start + Math.floor(shot.frames / 2)) / 30) * 10) / 10;
  return Math.round((totalSec / 2) * 10) / 10;
}

export interface AssetLicenseEntry {
  id: string; name: string; category: string; license: string; commercialUse: string; source: string; sha256: string;
}

/**
 * Giấy phép từng asset theo cảnh (Phase F mới chỉ liệt kê âm thanh import).
 * Lấy từ manifest (metadata đầy đủ + gán theo cảnh); không có manifest thì
 * chỉ liệt kê âm thanh import trong phim và ghi rõ giới hạn.
 */
export function buildAssetLicenses(manifest: ProductionManifest | undefined, film: Film): {
  note: string; scenes: {sceneId: string; assets: AssetLicenseEntry[]}[];
  music: AssetLicenseEntry | null; font: AssetLicenseEntry | null;
  audio: {name: string; license: string; source: string}[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const byId = new Map((manifest?.assets ?? []).map(a => [a.id, a]));
  const byName = new Map((manifest?.assets ?? []).map(a => [a.name.toLowerCase(), a]));
  const findAsset = (ref: string): AssetLicenseEntry | null => {
    const found = byId.get(ref) ?? byName.get(ref.toLowerCase());
    if (!found) return null;
    return {id: found.id, name: found.name, category: found.category, license: found.license || '(chưa ghi giấy phép)',
      commercialUse: found.commercialUse, source: found.source, sha256: found.sha256};
  };
  const checkCommercial = (entry: AssetLicenseEntry, sceneId: string) => {
    if (entry.commercialUse === 'unknown') warnings.push(`Asset “${entry.name}” (cảnh ${sceneId}) chưa rõ quyền dùng thương mại — kiểm tra giấy phép trước khi đăng.`);
    if (entry.commercialUse === 'no') warnings.push(`Asset “${entry.name}” (cảnh ${sceneId}) không được dùng thương mại — đừng dùng cảnh này cho video kiếm tiền.`);
  };
  const scenes = (manifest?.scenes ?? []).map(ms => {
    const refs = [...new Set([ms.backgroundAsset, ms.midgroundAsset, ms.foregroundAsset,
      ...ms.overlayAssets, ...ms.characterAssets, ...ms.sfxAssets].filter(Boolean))];
    const assets: AssetLicenseEntry[] = [];
    for (const ref of refs) {
      const entry = findAsset(ref);
      if (entry) { assets.push(entry); checkCommercial(entry, ms.sceneId); }
      else warnings.push(`Cảnh ${ms.sceneId}: không tìm thấy asset “${ref}” trong manifest — kiểm tra lại gán tài nguyên.`);
    }
    return {sceneId: ms.sceneId, assets};
  });
  const music = manifest?.audio.musicAssetId ? findAsset(manifest.audio.musicAssetId) : null;
  if (music) checkCommercial(music, 'nhạc nền');
  const font = manifest?.subtitles.fontAssetId ? findAsset(manifest.subtitles.fontAssetId) : null;
  if (font) checkCommercial(font, 'font phụ đề');
  return {
    note: manifest
      ? 'Giấy phép từng asset theo cảnh, lấy từ Production Manifest v1 + Thư viện tài nguyên.'
      : 'Không có production manifest — chỉ liệt kê âm thanh import trong phim, asset hình ảnh chưa được liệt kê.',
    scenes, music, font,
    audio: film.audioLicenses ?? [],
    warnings,
  };
}

/** Pacing profile gợi ý cho từng hồ sơ TikTok (để wizard mặc định đúng). */
export function pacingForProfile(profile: RenderProfile): PacingProfileId {
  return TIKTOK_PROFILES[profile]?.pacing ?? 'fast-mystery';
}

/** Tên + mô tả pacing gợi ý của hồ sơ (hiển thị trong wizard). */
export function pacingNoteForProfile(profile: RenderProfile): string {
  const pacing = pacingForProfile(profile);
  return PACING_PARAMS[pacing].name + ' — ' + PACING_PARAMS[pacing].description;
}
