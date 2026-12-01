// Camera director (Phase E) — chọn góc máy + chuyển động từ dữ liệu cảnh có
// sẵn (beat, twist, đạo cụ, thoại, action). Thuần, không chạm DOM/Remotion.
// Không bịa sự kiện: mọi quy tắc chỉ đọc field đã có trong Story; cảnh nào
// không có metadata thì dùng shot mặc định hợp lý và ghi rõ lý do.
import {camera, safeZoneWarnings} from './camera.ts';
import type {Scene, Story} from './schema.ts';

export type ShotType = Scene['shot'];
export type MoveType = Scene['move'];

export const DIRECTOR_SHOT_NAMES: Record<ShotType, string> = {
  establishing: 'Toàn cảnh mở đầu', wide: 'Toàn cảnh', medium: 'Trung cảnh',
  close: 'Cận cảnh', extreme: 'Đặc tả', 'over-shoulder': 'Qua vai',
  pov: 'Góc nhìn nhân vật', insert: 'Chèn chi tiết', reaction: 'Phản ứng',
  profile: 'Nghiêng mặt', 'low-angle': 'Góc thấp', 'high-angle': 'Góc cao',
  'dutch-angle': 'Khung nghiêng',
};
export const DIRECTOR_MOVE_NAMES: Record<MoveType, string> = {
  hold: 'Giữ máy', 'dolly-in': 'Tiến vào', 'dolly-out': 'Lùi ra',
  pan: 'Quét ngang', tilt: 'Lia dọc', track: 'Bám theo', shake: 'Rung nhẹ',
  focus: 'Đổi nét', dutch: 'Khung nghiêng', reveal: 'Mở chi tiết',
  'slow-zoom': 'Zoom chậm',
};

export interface ShotContext {
  index: number;
  isTwistScene: boolean;
  isClueScene: boolean;
  prevShot?: ShotType;
  prevMove?: MoveType;
}
export interface ShotSuggestion { shot: ShotType; move: MoveType; reason: string; }

/**
 * Gợi ý góc máy + chuyển động cho một cảnh, theo thứ tự ưu tiên:
 * twist → nhìn ra sau → tin nhắn lạ → manh mối → hook mở đầu → kết →
 * thoại → shock/ngã → đi/chạy → kể chuyện → mặc định.
 */
export function suggestShot(scene: Scene, ctx: ShotContext): ShotSuggestion {
  const actions = scene.actors.map(a => a.action);
  const hasPhone = scene.props.some(p => p.id === 'phone');
  const labeledProp = scene.props.find(p => p.label);
  const dialogueCount = scene.dialogue.length;
  if (ctx.isTwistScene) return {shot: 'close', move: 'reveal', reason: 'Cảnh twist — reveal làm rõ thông tin quan trọng.'};
  if (actions.includes('look-behind')) return {shot: 'reaction', move: 'reveal', reason: 'Nhân vật phát hiện có người sau lưng — reaction rồi reveal có kiểm soát.'};
  if (actions.includes('read-message') || actions.includes('hold-phone')) {
    if (hasPhone) return {shot: 'insert', move: 'slow-zoom', reason: 'Nhân vật nhận tin nhắn lạ — close-up chậm vào điện thoại.'};
    return {shot: 'close', move: 'slow-zoom', reason: 'Nhân vật đọc tin nhắn — zoom chậm vào mặt để thấy phản ứng.'};
  }
  if (ctx.isClueScene) {
    if (labeledProp) return {shot: 'insert', move: 'focus', reason: 'Cảnh manh mối — chèn chi tiết vào đạo cụ “' + (labeledProp.label ?? labeledProp.id) + '”.'};
    return {shot: 'close', move: 'hold', reason: 'Cảnh manh mối — cận cảnh để giữ chi tiết trong khung.'};
  }
  if (scene.beat === 'hook' && ctx.index === 0) return {shot: 'establishing', move: 'reveal', reason: 'Hook mở đầu — toàn cảnh mở đầu rồi reveal vào câu chuyện.'};
  if (scene.beat === 'ending') return {shot: 'wide', move: 'dolly-out', reason: 'Kết phim — lùi máy ra toàn cảnh để khép lại.'};
  if (dialogueCount >= 2) return {shot: 'over-shoulder', move: 'hold', reason: 'Thoại hai người — qua vai để thấy cả người nói lẫn người nghe.'};
  if (dialogueCount === 1) return {shot: 'medium', move: 'hold', reason: 'Thoại một người — trung cảnh giữ mặt và cử chỉ.'};
  if (actions.includes('shock') || actions.includes('fall')) return {shot: 'close', move: 'shake', reason: 'Sốc/ngã — cận cảnh + rung nhẹ có kiểm soát.'};
  if (actions.includes('walk') || actions.includes('run')) return {shot: 'medium', move: 'track', reason: 'Nhân vật di chuyển — bám theo để giữ nhân vật trong khung.'};
  if (!dialogueCount) return {shot: 'wide', move: 'slow-zoom', reason: 'Chỉ có lời kể — toàn cảnh + zoom chậm, không có thoại để bám.'};
  return {shot: 'medium', move: 'hold', reason: 'Mặc định — trung cảnh giữ máy, cảnh này không có metadata đặc biệt.'};
}

export interface CameraOverride { shot?: ShotType; move?: MoveType; }
export interface DirectedScene { sceneId: string; shot: ShotType; move: MoveType; auto: boolean; reason: string; }
export interface DirectionResult { story: Story; plan: DirectedScene[]; warnings: string[]; }

// Góc thay thế khi một góc bị lặp quá nhiều cảnh liên tiếp (chỉ đổi cảnh tự động).
const SHOT_ALTERNATE: Partial<Record<ShotType, ShotType>> = {
  close: 'medium', medium: 'wide', wide: 'close', establishing: 'wide',
  insert: 'close', 'over-shoulder': 'medium', reaction: 'close', extreme: 'close',
  pov: 'medium', profile: 'medium', 'low-angle': 'medium', 'high-angle': 'wide',
  'dutch-angle': 'medium',
};
/**
 * Áp đạo diễn lên toàn bộ phim: override tay (từ manifest) luôn thắng;
 * cảnh còn lại lấy gợi ý tự động, rồi sửa các chuỗi lặp (cùng góc máy hoặc
 * cùng chuyển động 3 cảnh liên tiếp) bằng cách đổi cảnh giữa sang góc khác.
 * Không sửa cảnh người dùng đã chọn tay.
 */
export function directStory(story: Story, overrides: Record<string, CameraOverride> = {}): DirectionResult {
  const twistScenes = new Set(story.twists.map(t => t.scene));
  const clueScenes = new Set(story.twists.flatMap(t => t.clueScenes));
  const warnings: string[] = [];
  const plan: DirectedScene[] = [];
  let prevShot: ShotType | undefined, prevMove: MoveType | undefined;
  const scenes = story.scenes.map((scene, i) => {
    const override = overrides[scene.id] ?? {};
    const manual = override.shot !== undefined || override.move !== undefined;
    let shot: ShotType, move: MoveType, reason: string, auto: boolean;
    if (manual) {
      shot = override.shot ?? scene.shot;
      move = override.move ?? scene.move;
      reason = 'Người dùng chọn tay — đạo diễn giữ nguyên.';
      auto = false;
    } else {
      const suggestion = suggestShot(scene, {index: i, isTwistScene: twistScenes.has(scene.id), isClueScene: clueScenes.has(scene.id), prevShot, prevMove});
      shot = suggestion.shot; move = suggestion.move; reason = suggestion.reason; auto = true;
    }
    prevShot = shot; prevMove = move;
    plan.push({sceneId: scene.id, shot, move, auto, reason});
    return {...scene, shot, move};
  });
  // Sửa chuỗi lặp: 3 cảnh tự động liên tiếp cùng góc máy → đổi cảnh giữa.
  for (let i = 2; i < plan.length; i++) {
    const run = [plan[i - 2], plan[i - 1], plan[i]];
    if (run.every(p => p.auto && p.shot === run[0].shot)) {
      const alt = SHOT_ALTERNATE[run[0].shot] ?? 'medium';
      plan[i - 1].shot = alt;
      plan[i - 1].reason += ' Đổi góc giữa từ ' + run[0].shot + ' sang ' + alt + ' để tránh lặp 3 cảnh liên tiếp.';
      scenes[i - 1] = {...scenes[i - 1], shot: alt};
      warnings.push('Cảnh ' + plan[i - 1].sceneId + ': đổi góc máy sang ' + DIRECTOR_SHOT_NAMES[alt] + ' để tránh lặp góc ' + DIRECTOR_SHOT_NAMES[run[0].shot] + ' 3 cảnh liên tiếp.');
    }
    if (run.every(p => p.auto && p.move === run[0].move) && run[0].move !== 'hold') {
      plan[i - 1].move = 'hold';
      plan[i - 1].reason += ' Đổi chuyển động giữa sang giữ máy để tránh lặp kiểu ' + DIRECTOR_MOVE_NAMES[run[0].move] + '.';
      scenes[i - 1] = {...scenes[i - 1], move: 'hold'};
      warnings.push('Cảnh ' + plan[i - 1].sceneId + ': đổi chuyển động sang giữ máy để tránh lặp kiểu ' + DIRECTOR_MOVE_NAMES[run[0].move] + ' 3 cảnh liên tiếp.');
    }
  }
  // Cảnh báo safe-zone: tính camera ở giữa cảnh cho từng cảnh đã đạo diễn.
  for (const directed of scenes) {
    const frames = Math.round(directed.seconds * 30);
    const cam = camera({...directed, start: 0, frames, cues: []}, Math.floor(frames / 2));
    for (const w of safeZoneWarnings({...directed, start: 0, frames, cues: []}, cam)) warnings.push(w);
  }
  return {story: {...story, scenes}, plan, warnings};
}
