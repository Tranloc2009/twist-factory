// Scene pacing engine (Phase E) — tính timeline từ kịch bản, thời lượng WAV
// thật và cấu trúc beat. Xác định, không LLM. Không cắt lời thoại để ép độ
// dài cố định: lời kể dài hơn kế hoạch thì cảnh kéo dài theo WAV và ghi
// cảnh báo rõ ràng.
import {fps} from './schema.ts';
import type {Film, Story} from './schema.ts';

export const pacingProfiles = ['fast-mystery', 'psychological-thriller', 'emotional-drama', 'horror-suspense', 'science-fiction', 'documentary'] as const;
export type PacingProfileId = typeof pacingProfiles[number];

export interface PacingParams {
  id: PacingProfileId;
  name: string;
  description: string;
  /** Độ dài tối thiểu/tối đa của một cảnh (giây, trong giới hạn schema 1,5–18). */
  minSceneSec: number; maxSceneSec: number;
  /** Hook cảnh đầu tối đa bao nhiêu giây — vào thẳng câu chuyện, không intro dài. */
  hookMaxSec: number;
  /** Tạm dừng trước cảnh reveal quan trọng (cộng vào cuối cảnh TRƯỚC reveal). */
  preRevealPauseSec: number;
  /** Giữ thêm sau cảnh có manh mối để người xem kịp nhận ra. */
  clueHoldSec: number;
  /** Cảnh kết tối thiểu bao nhiêu giây. */
  endingMinSec: number;
  /** Khoảng lặng giữa hai câu thoại trong cùng một cảnh. */
  dialogueGapSec: number;
}

export const PACING_PARAMS: Record<PacingProfileId, PacingParams> = {
  'fast-mystery': {id: 'fast-mystery', name: 'Fast Mystery', description: 'Nhanh, hook ngay, clue giữ ngắn — hợp TikTok Discovery 30–60s.',
    minSceneSec: 2, maxSceneSec: 8, hookMaxSec: 4, preRevealPauseSec: 0.8, clueHoldSec: 0.5, endingMinSec: 3, dialogueGapSec: 0.15},
  'psychological-thriller': {id: 'psychological-thriller', name: 'Psychological Thriller', description: 'Chậm rãi, lặng dài trước reveal — hợp TikTok Story 65–90s.',
    minSceneSec: 3, maxSceneSec: 12, hookMaxSec: 6, preRevealPauseSec: 1.5, clueHoldSec: 1, endingMinSec: 4, dialogueGapSec: 0.3},
  'horror-suspense': {id: 'horror-suspense', name: 'Horror Suspense', description: 'Lặng rất dài trước reveal, giữ clue lâu để tạo sợ hãi.',
    minSceneSec: 3, maxSceneSec: 12, hookMaxSec: 5, preRevealPauseSec: 2, clueHoldSec: 1.2, endingMinSec: 4, dialogueGapSec: 0.35},
  'emotional-drama': {id: 'emotional-drama', name: 'Emotional Drama', description: 'Nhịp chậm, khoảng lặng dài giữa các câu thoại để cảm xúc ngấm.',
    minSceneSec: 3.5, maxSceneSec: 14, hookMaxSec: 6, preRevealPauseSec: 1.2, clueHoldSec: 0.8, endingMinSec: 5, dialogueGapSec: 0.4},
  'science-fiction': {id: 'science-fiction', name: 'Science Fiction', description: 'Nhịp vừa, giữ clue đủ lâu để người xem theo kịp luật thế giới mới.',
    minSceneSec: 3, maxSceneSec: 12, hookMaxSec: 6, preRevealPauseSec: 1.2, clueHoldSec: 1, endingMinSec: 4, dialogueGapSec: 0.3},
  'documentary': {id: 'documentary', name: 'Documentary Storytelling', description: 'Chậm nhất, cảnh dài, khoảng lặng lớn — kể chuyện tường thuật.',
    minSceneSec: 4, maxSceneSec: 16, hookMaxSec: 8, preRevealPauseSec: 1, clueHoldSec: 0.8, endingMinSec: 5, dialogueGapSec: 0.5},
};

export interface PacingScenePlan { sceneId: string; baseSec: number; plannedSec: number; adjustments: string[]; }
export interface PacingPlan { profile: PacingProfileId; scenes: PacingScenePlan[]; totalSec: number; warnings: string[]; }

export interface PacingOptions {
  targetMaxSec?: number;
  targetMinSec?: number;
  /** Ghi đè thời lượng từng cảnh (người dùng chọn tay trong wizard). */
  sceneSeconds?: Record<string, number>;
}

/**
 * Tính thời lượng từng cảnh theo profile. Quy tắc: hook rút ngắn, reveal
 * được tạm dừng ở cảnh TRƯỚC nó, clue được giữ thêm, kết có độ dài tối
 * thiểu, mọi cảnh kẹp trong [min, max] của profile. Vượt tổng thời lượng
 * hồ sơ thì rút các cảnh setup/escalation về gần min — không cắt thoại,
 * không thêm cảnh filler nếu thiếu.
 */
export function applyPacing(story: Story, profileId: PacingProfileId = 'fast-mystery', opts: PacingOptions = {}): {story: Story; plan: PacingPlan} {
  const params = PACING_PARAMS[profileId] ?? PACING_PARAMS['fast-mystery'];
  const twistScenes = new Set(story.twists.map(t => t.scene));
  const clueScenes = new Set(story.twists.flatMap(t => t.clueScenes));
  const warnings: string[] = [];
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const clampScene = (n: number) => Math.max(1.5, Math.min(18, Math.max(params.minSceneSec, Math.min(params.maxSceneSec, n))));
  const plan: PacingScenePlan[] = story.scenes.map((scene, i) => {
    const base = opts.sceneSeconds?.[scene.id] ?? scene.seconds;
    let planned = base;
    const adjustments: string[] = [];
    if (i === 0 && scene.beat === 'hook' && planned > params.hookMaxSec) {
      adjustments.push('Hook rút từ ' + base + 's xuống ' + params.hookMaxSec + 's để vào thẳng câu chuyện.');
      planned = params.hookMaxSec;
    }
    if (clueScenes.has(scene.id) && !twistScenes.has(scene.id)) {
      planned += params.clueHoldSec;
      adjustments.push('Giữ thêm ' + params.clueHoldSec + 's sau manh mối.');
    }
    if (scene.beat === 'ending' && planned < params.endingMinSec) {
      adjustments.push('Kết kéo dài tối thiểu ' + params.endingMinSec + 's.');
      planned = params.endingMinSec;
    }
    const clamped = clampScene(planned);
    if (clamped !== planned) {
      adjustments.push('Thời lượng kẹp về ' + clamped + 's theo giới hạn profile (' + params.minSceneSec + '–' + params.maxSceneSec + 's).');
      planned = clamped;
    }
    return {sceneId: scene.id, baseSec: base, plannedSec: round1(planned), adjustments};
  });
  // Tạm dừng trước reveal: cộng vào cuối cảnh TRƯỚC cảnh reveal/twist.
  for (let i = 1; i < story.scenes.length; i++) {
    const scene = story.scenes[i];
    if (scene.beat !== 'reveal' && !twistScenes.has(scene.id)) continue;
    const prev = plan[i - 1];
    const before = prev.plannedSec;
    prev.plannedSec = round1(clampScene(prev.plannedSec + params.preRevealPauseSec));
    if (prev.plannedSec > before) prev.adjustments.push('Tạm dừng ' + params.preRevealPauseSec + 's trước cảnh reveal.');
  }
  let total = round1(plan.reduce((n, p) => n + p.plannedSec, 0));
  // Vượt tổng thời lượng hồ sơ: rút các cảnh setup/escalation về gần min.
  if (opts.targetMaxSec !== undefined && total > opts.targetMaxSec) {
    const shrinkable = plan.filter((p, i) => {
      const beat = story.scenes[i].beat;
      return beat !== 'hook' && beat !== 'reveal' && beat !== 'ending' && !twistScenes.has(story.scenes[i].id);
    });
    let excess = total - opts.targetMaxSec;
    const totalReducible = shrinkable.reduce((n, p) => n + (p.plannedSec - params.minSceneSec), 0);
    if (totalReducible > 0) {
      for (const p of shrinkable) {
        if (excess <= 0) break;
        const cut = Math.min(p.plannedSec - params.minSceneSec, excess * ((p.plannedSec - params.minSceneSec) / totalReducible));
        const cutRounded = round1(cut);
        if (cutRounded > 0) {
          p.plannedSec = round1(p.plannedSec - cutRounded);
          p.adjustments.push('Rút ' + cutRounded + 's để vừa tổng thời lượng hồ sơ.');
          excess = round1(excess - cutRounded);
        }
      }
    }
    total = round1(plan.reduce((n, p) => n + p.plannedSec, 0));
    if (total > opts.targetMaxSec) {
      warnings.push('Tổng thời lượng ' + total + 's vẫn vượt hồ sơ (tối đa ' + opts.targetMaxSec + 's) — cần rút ngắn kịch bản, studio không tự cắt lời thoại.');
    }
  }
  if (opts.targetMinSec !== undefined && total < opts.targetMinSec) {
    warnings.push('Tổng thời lượng ' + total + 's ngắn hơn hồ sơ (tối thiểu ' + opts.targetMinSec + 's) — studio không tự thêm cảnh filler.');
  }
  const scenes = story.scenes.map((scene, i) => ({...scene, seconds: plan[i].plannedSec}));
  return {story: {...story, scenes}, plan: {profile: params.id, scenes: plan, totalSec: total, warnings}};
}

/**
 * So thời lượng lời thoại thật (từ cue/WAV) với kế hoạch pacing: lời dài
 * hơn kế hoạch thì cảnh đã kéo dài theo WAV — báo rõ để người dùng kiểm
 * tra lại nhịp phim, không lặng lẽ coi như đúng kế hoạch.
 */
export function pacingWarnings(film: Film, plan: PacingPlan): string[] {
  const warnings: string[] = [];
  for (const shot of film.shots) {
    const entry = plan.scenes.find(p => p.sceneId === shot.id);
    if (!entry || !shot.cues.length) continue;
    const spokenSec = (Math.max(...shot.cues.map(c => c.end)) - Math.min(...shot.cues.map(c => c.start))) / fps;
    const actualSec = shot.frames / fps;
    if (spokenSec > entry.plannedSec + 0.5) {
      warnings.push('Cảnh ' + shot.id + ': lời thoại thật dài ' + spokenSec.toFixed(1) + 's, vượt kế hoạch ' + entry.plannedSec + 's — đã kéo dài cảnh theo WAV, kiểm tra lại nhịp phim.');
    } else if (actualSec > entry.plannedSec + 1) {
      warnings.push('Cảnh ' + shot.id + ': thời lượng thật ' + actualSec.toFixed(1) + 's, vượt kế hoạch ' + entry.plannedSec + 's.');
    }
  }
  return warnings;
}
