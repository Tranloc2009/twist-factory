// Engine hình ảnh 2.5D + hoạt ảnh nhân vật (Phase D).
// Thuần, không chạm DOM/Remotion — mọi hàm đều test được bằng số.
// Không tự bịa nội dung: mọi chuyển động/ánh sáng đều tính từ dữ liệu cảnh
// (action, beat, light, props, location) hoặc cấu hình trong manifest.
import {fps} from './schema.ts';
import type {Actor, LayerPart, LightingOverride, ParallaxConfig, Scene, Shot} from './schema.ts';

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// --- Easing -----------------------------------------------------------------
// easeInOut dùng đường cong cosin (giống bản cũ trong art.tsx/camera.ts) để
// chuyển động cũ không đổi cảm giác; thêm easeIn/easeOut/cubic Bézier/spring.
export type EasingName = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'ease-in-out-cubic' | 'spring';
export function easeIn(t: number): number { const x = clamp01(t); return x * x; }
export function easeOut(t: number): number { const x = clamp01(t); return 1 - (1 - x) * (1 - x); }
export function easeInOut(t: number): number { const x = clamp01(t); return .5 - .5 * Math.cos(Math.PI * x); }
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
/** Giải cubic Bézier 1 chiều (đường cong chuẩn của CSS), t -> y. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const slopeX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  return (t: number) => {
    const target = clamp01(t);
    let u = target;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(u) - target;
      if (Math.abs(err) < 1e-6) break;
      const slope = slopeX(u);
      if (Math.abs(slope) < 1e-6) break;
      u -= err / slope;
    }
    return sampleY(clamp01(u));
  };
}
/**
 * Spring-like: dao động tắt dần rồi ổn định ở 1. Dùng cho cử chỉ tay, giật
 * mình, ngã — những chỗ cần "nảy" nhẹ rồi dừng, không phải tuyến tính.
 * stiffness càng lớn càng nhanh, damping càng lớn càng ít nảy.
 */
export function springEase(t: number, stiffness = 170, damping = 14): number {
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const w = Math.sqrt(stiffness), d = damping / (2 * Math.sqrt(stiffness));
  const wd = w * Math.sqrt(Math.max(0, 1 - d * d));
  const time = x * 1.1; // chuẩn hoá để gần 1 ở cuối
  const value = 1 - Math.exp(-d * w * time) * (Math.cos(wd * time) + (d * w / wd) * Math.sin(wd * time));
  return clamp(value, -0.25, 1.25);
}
export function applyEasing(name: EasingName, t: number): number {
  switch (name) {
    case 'linear': return clamp01(t);
    case 'ease-in': return easeIn(t);
    case 'ease-out': return easeOut(t);
    case 'ease-in-out-cubic': return easeInOutCubic(t);
    case 'spring': return springEase(t);
    default: return easeInOut(t);
  }
}

// --- Compositing layers -------------------------------------------------------
// Mỗi cảnh có 11 lớp. Lớp nào không có asset/dữ liệu thì bỏ qua êm, không crash.
// Transform của lớp được tính theo frame cục bộ của cảnh.
export type LayerKind = 'background' | 'atmosphere' | 'midground' | 'character' | 'prop' | 'foreground' | 'lighting' | 'particles' | 'camera' | 'subtitle' | 'overlay';
export type LayerEnterKind = 'none' | 'fade' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'zoom-in' | 'zoom-out';
export interface LayerMotion { kind: LayerEnterKind; durationSec: number; easing: EasingName; }
export interface LayerSpec {
  kind: LayerKind;
  x: number; y: number; scale: number; rotation: number; opacity: number;
  depth: number; blur: number; blend: string;
  startFrame: number; endFrame: number;
  enter: LayerMotion; exit: LayerMotion;
}
export const LAYER_DEPTH: Record<LayerKind, number> = {
  background: 0, atmosphere: 0.1, midground: 0.35, character: 0.6,
  prop: 0.65, foreground: 0.85, lighting: 0.9, particles: 0.95,
  camera: 1, subtitle: 1, overlay: 1,
};
export function defaultLayerSpec(kind: LayerKind, frames: number): LayerSpec {
  return {
    kind, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1,
    depth: LAYER_DEPTH[kind], blur: 0, blend: 'normal',
    startFrame: 0, endFrame: Math.max(0, frames - 1),
    enter: {kind: 'fade', durationSec: 0.25, easing: 'ease-out'},
    exit: {kind: 'fade', durationSec: 0.25, easing: 'ease-in'},
  };
}
export interface LayerTransform { active: boolean; x: number; y: number; scale: number; rotation: number; opacity: number; blur: number; }
/** Transform của một lớp tại frame cục bộ (đã gồm animation vào/ra). */
export function layerTransformAt(spec: LayerSpec, localFrame: number, frameRate = fps): LayerTransform {
  const inactive: LayerTransform = {active: false, x: spec.x, y: spec.y, scale: spec.scale, rotation: spec.rotation, opacity: 0, blur: spec.blur};
  if (localFrame < spec.startFrame || localFrame > spec.endFrame) return inactive;
  const t = localFrame / frameRate;
  const enterFrames = Math.max(1, Math.round(spec.enter.durationSec * frameRate));
  const exitFrames = Math.max(1, Math.round(spec.exit.durationSec * frameRate));
  const enterP = applyEasing(spec.enter.easing, (localFrame - spec.startFrame) / enterFrames);
  const exitP = applyEasing(spec.exit.easing, (spec.endFrame - localFrame) / exitFrames);
  const motion = Math.min(enterP, exitP);
  let x = spec.x, y = spec.y, scale = spec.scale, opacity = spec.opacity * motion;
  const applyMotion = (kind: LayerEnterKind, p: number) => {
    const s = (1 - p) * 60;
    if (kind === 'slide-left') x += s;
    if (kind === 'slide-right') x -= s;
    if (kind === 'slide-up') y += s;
    if (kind === 'slide-down') y -= s;
    if (kind === 'zoom-in') scale *= 0.85 + 0.15 * p;
    if (kind === 'zoom-out') scale *= 1.15 - 0.15 * p;
  };
  if (spec.enter.kind !== 'fade' && spec.enter.kind !== 'none') applyMotion(spec.enter.kind, enterP);
  if (spec.exit.kind !== 'fade' && spec.exit.kind !== 'none') applyMotion(spec.exit.kind, exitP);
  return {active: true, x, y, scale, rotation: spec.rotation, opacity, blur: spec.blur};
}

// --- Parallax 2.5D ------------------------------------------------------------
// Hệ số mặc định theo đặc tả: nền 0.15, trung cảnh 0.4, nhân vật 0.8, tiền cảnh 1.1.
// Ý nghĩa: lớp di chuyển bằng hệ số đó nhân với độ dịch của camera.
// Trong Remotion, mọi lớp đã nằm trong nhóm camera (dịch 100% theo camera),
// nên phần bù cần cộng thêm là (hệ số − 1) × độ dịch camera.
export const DEFAULT_PARALLAX: Required<ParallaxConfig> = {background: 0.15, midground: 0.4, character: 0.8, foreground: 1.1};
export function resolveParallax(overrides?: ParallaxConfig): Required<ParallaxConfig> {
  return {
    background: clamp(overrides?.background ?? DEFAULT_PARALLAX.background, 0, 2),
    midground: clamp(overrides?.midground ?? DEFAULT_PARALLAX.midground, 0, 2),
    character: clamp(overrides?.character ?? DEFAULT_PARALLAX.character, 0, 2),
    foreground: clamp(overrides?.foreground ?? DEFAULT_PARALLAX.foreground, 0, 2),
  };
}
/** Phần bù (px, khung 540) cần cộng vào một lớp đã nằm trong nhóm camera. */
export function parallaxCompensation(factor: number, cameraX: number, cameraY: number): {x: number; y: number} {
  return {x: (factor - 1) * cameraX, y: (factor - 1) * cameraY * 0.5};
}
/** Scale mô phỏng phối cảnh theo độ sâu (0 = xa nhất, 1 = gần nhất). */
export function depthScale(depth: number, baseZoom = 1): number {
  return baseZoom * (1 + clamp01(depth) * 0.08);
}

// --- Lighting -----------------------------------------------------------------
// Ánh sáng được suy ra từ dữ liệu cảnh có sẵn (light, beat, location, props),
// không bịa thêm sự kiện: điện thoại trong cảnh + light 'phone' thì có phone
// glow; beat 'reveal' thì tăng rim để nhấn điểm reveal; flicker dùng hàm
// băm theo frame nên xác định (cùng frame luôn ra cùng độ sáng), không flash ngẫu nhiên.
export type LightPreset = 'night' | 'day' | 'neon' | 'flicker' | 'window' | 'phone';
export interface ResolvedLighting {
  preset: LightPreset;
  keyColor: string; keyOpacity: number; fillOpacity: number;
  rimColor: string; rimOpacity: number; revealBoost: boolean;
  phoneGlow: {x: number; y: number; radius: number; intensity: number} | null;
  windowRays: boolean; neonColor: string | null;
  flickerSeed: number; intensity: number; vignette: number; shadowOpacity: number;
}
const LIGHT_BASE: Record<LightPreset, {keyColor: string; keyOpacity: number; fillOpacity: number; rimColor: string; rimOpacity: number}> = {
  night: {keyColor: '#7d8fc9', keyOpacity: 0.5, fillOpacity: 0.35, rimColor: '#67dacb', rimOpacity: 0.5},
  day: {keyColor: '#ffe9b0', keyOpacity: 0.65, fillOpacity: 0.55, rimColor: '#fff8de', rimOpacity: 0.35},
  neon: {keyColor: '#ff6489', keyOpacity: 0.6, fillOpacity: 0.3, rimColor: '#67dacb', rimOpacity: 0.8},
  flicker: {keyColor: '#aab6d8', keyOpacity: 0.55, fillOpacity: 0.3, rimColor: '#67dacb', rimOpacity: 0.45},
  window: {keyColor: '#ffe9b0', keyOpacity: 0.7, fillOpacity: 0.5, rimColor: '#fff8de', rimOpacity: 0.4},
  phone: {keyColor: '#67dacb', keyOpacity: 0.45, fillOpacity: 0.4, rimColor: '#8fe3d4', rimOpacity: 0.7},
};
export function resolveLighting(scene: Pick<Scene, 'light' | 'beat' | 'location' | 'props' | 'actors'>, override?: LightingOverride): ResolvedLighting {
  const preset = override?.preset ?? scene.light;
  const base = LIGHT_BASE[preset];
  const intensity = clamp(override?.intensity ?? 1, 0, 1.5);
  const phone = scene.props.find(p => p.id === 'phone');
  const holder = phone ? scene.actors.find(a => a.action === 'hold-phone' || a.action === 'read-message') : undefined;
  const revealBoost = scene.beat === 'reveal';
  return {
    preset,
    keyColor: base.keyColor,
    keyOpacity: base.keyOpacity * intensity,
    fillOpacity: base.fillOpacity * intensity,
    rimColor: base.rimColor,
    rimOpacity: (base.rimOpacity + (revealBoost ? 0.25 : 0)) * intensity,
    revealBoost,
    phoneGlow: phone ? {
      x: holder ? holder.x : phone.x, y: holder ? 560 : phone.y,
      radius: 190, intensity: (preset === 'phone' ? 0.85 : 0.5) * intensity,
    } : null,
    windowRays: preset === 'window' || (preset === 'day' && scene.location !== 'street'),
    neonColor: preset === 'neon' ? '#ff6489' : null,
    flickerSeed: override?.flicker === false ? 0 : (preset === 'flicker' ? hashSeed(scene.location + ':' + scene.beat) : 0),
    intensity,
    vignette: preset === 'day' ? 0.45 : 0.72,
    shadowOpacity: preset === 'day' ? 0.4 : 0.66,
  };
}
/** Băm chuỗi thành số nguyên 32-bit xác định (dùng làm seed cho flicker). */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/**
 * Mức sáng tại thời điểm t (giây) cho light flicker: dao động có kiểm soát
 * trong [0.55, 1], xác định theo frame (không dùng Math.random).
 * Seed 0 = không flicker, luôn trả 1.
 */
export function flickerLevel(t: number, seed: number): number {
  if (!seed) return 1;
  const step = Math.floor(t * 12);
  const h = hashSeed(seed + ':' + step);
  const jitter = (h % 1000) / 1000; // 0..1 theo bước 1/12s
  const wave = 0.5 + 0.5 * Math.sin(t * 9 + (h % 7));
  return clamp(0.55 + 0.3 * jitter + 0.15 * wave, 0.55, 1);
}

// --- Hoạt ảnh nhân vật --------------------------------------------------------
// Một mô hình chuyển động duy nhất cho mọi chế độ nhân vật (SVG rig, PNG cắt
// nền, nhiều lớp, sprite): ActorArt và CutoutActor đều dùng actorPoseAt nên
// cùng một action cho cùng một chuyển động, không lệch nhau.
// Chỉ dùng action có trong dữ liệu cảnh; không bịa action mới vào kịch bản.
export interface ActorPose {
  /** Độ dịch ngang trên sân khấu (đã gồm hướng mặt), px. */
  dx: number;
  /** Độ nghiêng người (độ). */
  lean: number;
  /** Độ cong khi ngồi/đứng dậy. */
  bend: number;
  /** Độ nảy ngược khi shock. */
  reaction: number;
  /** Độ đưa chân khi đi/chạy. */
  stride: number;
  /** Độ nghiêng đầu (px ngang) + xoay đầu. */
  headLook: number;
  headTilt: number;
  /** Mắt nhìn lệch (px). */
  eyeDx: number; eyeDy: number;
  /** Góc tay (độ, âm = giơ lên). Tay trái đối xứng khi đi. */
  arm: number;
  armLeft: number;
  /** Chớp mắt. */
  blink: boolean;
  /** Hướng mặt cuối cùng: 1 phải, -1 trái. */
  dir: 1 | -1;
  /** Tỉ lệ ngang khi quay người (mô phỏng xoay 3D bằng scale). */
  turnScale: number;
  /** Nhấp nhô thở (px dọc) + độ phồng nhẹ. */
  bob: number; breathe: number;
  /** Chuyển trọng tâm khi đứng yên (px ngang). */
  weightShift: number;
  /** Tiến độ action 0..1. */
  progress: number;
  /** Pha bước chân (rad). */
  phase: number;
  /** Cường độ đã qua envelope vào (0..intensity). */
  force: number;
}
const TAU = 2 * Math.PI;
export function actorPoseAt(actor: Actor, frame: number, talk = false, level = 0.3): ActorPose {
  const raw = frame / fps;
  const elapsed = Math.max(0, raw - actor.delay);
  const t = Math.min(elapsed, actor.seconds) * actor.speed;
  const running = actor.action === 'run';
  const walking = actor.action === 'walk' || running;
  const progress = easeInOut(elapsed / actor.seconds);
  const phase = t * (running ? 2.5 : 1.45) * TAU;
  const envelope = easeInOut(elapsed / 0.3);
  const force = actor.intensity * envelope;
  const pulse = Math.sin(raw * 2.4);
  const bend = actor.action === 'sit' ? 55 : actor.action === 'stand' ? 55 * (1 - progress) : 0;
  const lean = actor.action === 'fall' ? 76 * progress
    : actor.action === 'step-back' ? -13 * Math.sin(progress * Math.PI)
    : running ? 13 : actor.action === 'fear' ? -7 : 0;
  const reaction = actor.action === 'shock' ? -24 * Math.sin(progress * Math.PI) ** 2 : 0;
  const stride = walking ? Math.sin(phase) * (running ? 27 : 18) * force : 0;
  const idle = ['idle', 'talk', 'stand', 'hold-phone', 'read-message', 'look-left', 'look-right', 'look-behind', 'blink'].includes(actor.action);
  const weightShift = idle ? Math.sin(raw * 0.8) * 4 * actor.intensity : 0;
  const baseDx = walking ? (progress - .5) * (running ? 107 : 64) * actor.intensity
    : actor.action === 'step-back' ? -37 * progress : weightShift;
  const headLook = actor.action === 'look-left' ? -10 * progress
    : actor.action === 'look-right' ? 10 * progress
    : actor.action === 'look-behind' ? -16 * progress
    : actor.action === 'read-message' ? 8 : 0;
  const headTilt = actor.action === 'read-message' ? 9 : headLook * 0.6 + pulse * 1.2;
  const eyeDx = headLook * 0.15 + (actor.action === 'look-behind' ? -4 : 0);
  const eyeDy = actor.action === 'read-message' ? 2 : actor.action === 'look-behind' ? -1 : 0;
  const flipped = actor.action === 'turn' && progress > .5;
  const dir: 1 | -1 = actor.facing === 'left' ? (flipped ? 1 : -1) : (flipped ? -1 : 1);
  const turnScale = actor.action === 'turn' ? .22 + .78 * Math.abs(Math.cos(Math.PI * progress))
    : actor.action === 'look-behind' ? .55 + .45 * Math.abs(Math.cos(Math.PI * progress)) : 1;
  const phone = actor.action === 'read-message' || actor.action === 'hold-phone';
  const reaching = ['reach', 'pick-up', 'open-door', 'knock', 'point', 'gesture'].includes(actor.action);
  const arm = phone ? -58
    : reaching ? -55 * force + Math.sin(t * (actor.action === 'knock' ? 14 : 5)) * 13 * force
    : actor.action === 'shock' ? -90 * Math.sin(progress * Math.PI)
    : actor.action === 'fear' ? 22 : stride;
  const armLeft = phone ? -58 : -stride * 0.66 + (actor.action === 'fear' ? 22 : 7);
  const isBlink = (raw + .43) % 3.45 < .11 || (actor.action === 'blink' && t % 1 < .15 && t > 0);
  const bob = pulse * 1.8 + (walking ? -Math.abs(Math.sin(phase)) * 11 : 0);
  const breathe = 1 + 0.012 * Math.sin(raw * 2.4) * actor.intensity;
  void talk; void level;
  return {
    dx: baseDx * dir, lean, bend, reaction, stride,
    headLook, headTilt, eyeDx, eyeDy, arm, armLeft,
    blink: isBlink, dir, turnScale, bob, breathe, weightShift, progress, phase, force,
  };
}
/** Vị trí x trên sân khấu của nhân vật tại frame cục bộ (để camera tracking). */
export function actorStageX(actor: Actor, frame: number): number {
  return actor.x + actorPoseAt(actor, frame).dx;
}

// --- Continuity giữa các cảnh --------------------------------------------------
// Cảnh sau kế thừa vị trí + hướng mặt từ cảnh trước khi: người dùng bật
// inherit ở cảnh đó, bối cảnh không đổi, và nhân vật có mặt ở cả hai cảnh.
// Override tay trong manifest luôn thắng. Đổi bối cảnh thì không kế thừa
// (vị trí sân khấu cũ không còn ý nghĩa) và ghi cảnh báo rõ ràng.
export interface ContinuityOverride { x?: number; facing?: 'left' | 'right'; }
export type ContinuityPlan = Record<string, {inherit: boolean; overrides: Record<string, ContinuityOverride>}>;
export function applyContinuity(story: {scenes: Scene[]}, plan: ContinuityPlan): {scenes: Scene[]; warnings: string[]} {
  const warnings: string[] = [];
  const scenes = story.scenes.map(s => ({...s, actors: s.actors.map(a => ({...a}))}));
  for (let i = 1; i < scenes.length; i++) {
    const scene = scenes[i];
    const entry = plan[scene.id];
    if (!entry) continue;
    const prev = scenes[i - 1];
    const sameLocation = prev.location === scene.location;
    if (entry.inherit && !sameLocation) {
      warnings.push('Cảnh ' + scene.id + ': không kế thừa vị trí vì đã đổi bối cảnh từ ' + prev.location + ' sang ' + scene.location + ' — giữ vị trí trong kịch bản (trừ chỗ người dùng ghi đè tay).');
    }
    for (const actor of scene.actors) {
      const override = entry.overrides[actor.id];
      // Ghi đè tay luôn thắng — kể cả khi đổi bối cảnh. Kế thừa chỉ chạy
      // khi người dùng bật inherit, cùng bối cảnh, và không có ghi đè.
      if (override?.x !== undefined) actor.x = override.x;
      else if (entry.inherit && sameLocation) {
        const prevActor = prev.actors.find(a => a.id === actor.id);
        if (prevActor) actor.x = prevActor.x;
        else warnings.push('Cảnh ' + scene.id + ': nhân vật ' + actor.id + ' không có ở cảnh trước nên không kế thừa được vị trí.');
      }
      if (override?.facing) actor.facing = override.facing;
      else if (entry.inherit && sameLocation) {
        const prevActor = prev.actors.find(a => a.id === actor.id);
        if (prevActor) actor.facing = prevActor.facing;
      }
    }
  }
  return {scenes, warnings};
}
/** Cảnh báo khi hướng mặt đổi đột ngột giữa hai cảnh cùng bối cảnh mà không có action quay người. */
export function facingWarnings(scenes: Scene[]): string[] {
  const warnings: string[] = [];
  for (let i = 1; i < scenes.length; i++) {
    if (scenes[i].location !== scenes[i - 1].location) continue;
    for (const actor of scenes[i].actors) {
      const prev = scenes[i - 1].actors.find(a => a.id === actor.id);
      if (prev && prev.facing !== actor.facing && actor.action !== 'turn' && prev.action !== 'turn') {
        warnings.push('Cảnh ' + scenes[i].id + ': ' + actor.id + ' đổi hướng mặt từ ' + prev.facing + ' sang ' + actor.facing + ' mà không có action quay người — kiểm tra lại tính liên tục.');
      }
    }
  }
  return warnings;
}

// --- Kiểm chứng composition bằng số --------------------------------------------
// Tính transform của mọi lớp trong một cảnh tại một frame mẫu — dùng để kiểm
// chứng bằng test mà không cần dựng MP4 (máy test không có Chrome/Edge).
export interface SceneFrameSample {
  sceneId: string; frame: number;
  layers: {kind: LayerKind; transform: LayerTransform}[];
  lighting: ResolvedLighting;
  flicker: number;
  actors: {id: string; x: number; pose: ActorPose}[];
}
export function sampleSceneFrame(shot: Shot, frame: number, parallax?: ParallaxConfig, lightingOverride?: LightingOverride): SceneFrameSample {
  const px = resolveParallax(parallax);
  const lighting = resolveLighting(shot, lightingOverride);
  const cameraX = 0; // mẫu thuần: camera ở giữa, chỉ kiểm công thức lớp
  const layers: SceneFrameSample['layers'] = (['background', 'midground', 'character', 'foreground'] as const).map(kind => {
    const spec = defaultLayerSpec(kind, shot.frames);
    const base = layerTransformAt(spec, frame);
    const comp = parallaxCompensation(px[kind], cameraX, cameraX);
    return {kind, transform: {...base, x: base.x + comp.x, y: base.y + comp.y}};
  });
  return {
    sceneId: shot.id, frame, layers, lighting,
    flicker: flickerLevel(frame / fps, lighting.flickerSeed),
    actors: shot.actors.map(a => ({id: a.id, x: actorStageX(a, frame), pose: actorPoseAt(a, frame)})),
  };
}
export type {LayerPart};
