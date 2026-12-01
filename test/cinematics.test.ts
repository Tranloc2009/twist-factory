// Test Phase D: engine 2.5D + hoạt ảnh nhân vật + continuity.
// Toàn bộ kiểm bằng số (frame -> vị trí/scale/opacity) vì máy test không có
// Chrome/Edge nên không dựng MP4 để xem mắt được.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEasing, actorPoseAt, actorStageX, cubicBezier, defaultLayerSpec,
  depthScale, easeIn, easeInOut, easeInOutCubic, easeOut, flickerLevel,
  layerTransformAt, parallaxCompensation, resolveLighting, resolveParallax,
  sampleSceneFrame, springEase, applyContinuity, facingWarnings,
} from '../src/cinematics.ts';
import {createManifest, validateManifest} from '../src/manifest.ts';
import {camera} from '../src/camera.ts';
import {validateStory} from '../src/schema.ts';
import type {Actor, Scene, Shot} from '../src/schema.ts';

const actor = (over: Partial<Actor> = {}): Actor => ({
  id: 'student', x: 200, action: 'idle', expression: 'neutral',
  facing: 'right', speed: 1, intensity: 1, seconds: 4, delay: 0, ...over,
});
const scene = (over: Partial<Scene> = {}): Scene => ({
  id: 'canh-1', seconds: 5, location: 'school', actors: [actor()],
  props: [], shot: 'medium', move: 'hold', light: 'night', weather: 'clear',
  narration: 'Kể.', dialogue: [], sounds: [], music: 'tense',
  transition: 'cut', beat: 'setup', visual: '', ...over,
});
const shot = (over: Partial<Shot> = {}): Shot => ({...scene(), start: 0, frames: 150, cues: [], ...over});

test('easing: đầu 0, giữa đúng, cuối 1; spring nảy rồi ổn định', () => {
  const approx = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
  assert.equal(easeInOut(0), 0);
  approx(easeInOut(0.5), 0.5);
  assert.equal(easeInOut(1), 1);
  assert.equal(easeIn(0.5), 0.25);
  assert.equal(easeOut(0.5), 0.75);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(0), 0);
  const linear = cubicBezier(0, 0, 1, 1);
  assert.ok(Math.abs(linear(0.37) - 0.37) < 0.01);
  const ease = cubicBezier(0.42, 0, 0.58, 1);
  assert.ok(Math.abs(ease(0.5) - 0.5) < 0.02);
  assert.equal(springEase(0), 0);
  assert.equal(springEase(1), 1);
  assert.ok(springEase(0.35) > 1, 'spring phải nảy vượt 1 rồi mới ổn định');
  assert.ok(springEase(0.35) <= 1.25);
  approx(applyEasing('ease-in-out', 0.5), 0.5);
  assert.equal(applyEasing('linear', 0.3), 0.3);
});

test('layer: fade vào/ra theo frame, slide dịch đúng hướng, ngoài khoảng thì tắt', () => {
  const spec = defaultLayerSpec('background', 90);
  assert.equal(layerTransformAt(spec, -1).active, false);
  assert.equal(layerTransformAt(spec, 90).active, false);
  assert.equal(layerTransformAt(spec, 0).opacity, 0);
  assert.equal(layerTransformAt(spec, 45).opacity, 1);
  assert.equal(layerTransformAt(spec, 80).opacity, 1);
  const slide = {...defaultLayerSpec('foreground', 90), enter: {kind: 'slide-left' as const, durationSec: 0.5, easing: 'ease-out' as const}};
  assert.ok(layerTransformAt(slide, 0).x > 50, 'slide-left bắt đầu lệch phải rồi trượt vào');
  assert.equal(layerTransformAt(slide, 30).x, 0);
});

test('parallax: mặc định 0.15/0.4/0.8/1.1, ghi đè từng lớp, bù ngược camera', () => {
  const d = resolveParallax();
  assert.deepEqual(d, {background: 0.15, midground: 0.4, character: 0.8, foreground: 1.1});
  const o = resolveParallax({background: 0.5});
  assert.equal(o.background, 0.5);
  assert.equal(o.foreground, 1.1);
  assert.deepEqual(parallaxCompensation(0.15, 100, 40), {x: -85, y: -17});
  const comp = parallaxCompensation(1.1, 100, 40);
  assert.ok(Math.abs(comp.x - 10) < 1e-9 && Math.abs(comp.y - 2) < 1e-9);
  assert.equal(depthScale(0), 1);
  assert.equal(depthScale(1), 1.08);
});

test('lighting: điện thoại sáng nhân vật gần đó, reveal tăng rim, flicker xác định', () => {
  const phoneScene = scene({light: 'phone', props: [{id: 'phone', x: 380, y: 465}], actors: [actor({action: 'hold-phone', x: 219})]});
  const lit = resolveLighting(phoneScene);
  assert.ok(lit.phoneGlow, 'cảnh có điện thoại phải có phone glow');
  assert.equal(lit.phoneGlow!.x, 219, 'glow theo người cầm điện thoại, không theo đạo cụ');
  assert.ok(lit.phoneGlow!.intensity > 0.5);
  const night = resolveLighting(scene({light: 'night'}));
  assert.equal(night.phoneGlow, null);
  const reveal = resolveLighting(scene({light: 'night', beat: 'reveal'}));
  assert.ok(reveal.revealBoost);
  assert.ok(reveal.rimOpacity > night.rimOpacity, 'reveal phải tăng rim để nhấn điểm lộ');
  assert.equal(flickerLevel(1.5, 0), 1);
  assert.equal(flickerLevel(1.5, 12345), flickerLevel(1.5, 12345), 'cùng frame luôn ra cùng độ sáng');
  const f = flickerLevel(2.3, 999);
  assert.ok(f >= 0.55 && f <= 1, 'flicker nằm trong [0.55, 1], không flash');
});

test('actor pose: đi dịch theo tiến độ, ngã nghiêng 76°, nhìn sau quay đầu, chớp mắt định kỳ', () => {
  const walk = actor({action: 'walk', seconds: 4});
  const dxStart = actorPoseAt(walk, 45).dx; // t=1.5s, progress~0.31 -> dx âm (bắt đầu phía trái)
  const dxEnd = actorPoseAt(walk, 135).dx; // t=4.5s -> progress 1 -> dx +32
  assert.ok(dxStart < 0 && dxEnd > 0, 'đi từ trái sang phải theo tiến độ');
  assert.ok(Math.abs(dxEnd - 32) < 1);
  const walkLeft = actor({action: 'walk', seconds: 4, facing: 'left'});
  assert.ok(actorPoseAt(walkLeft, 135).dx < 0, 'quay trái thì đi sang trái thật');
  const fall = actor({action: 'fall', seconds: 4});
  assert.ok(Math.abs(actorPoseAt(fall, 120).lean - 76) < 0.5);
  const behind = actor({action: 'look-behind', seconds: 4});
  const poseBehind = actorPoseAt(behind, 90);
  assert.ok(poseBehind.headLook < -10, 'nhìn sau quay đầu mạnh');
  assert.ok(poseBehind.turnScale < 1, 'nhìn sau thân hơi xoay');
  assert.equal(actorPoseAt(actor(), 91).blink, true, 'chớp mắt theo chu kỳ 3.45s');
  assert.equal(actorPoseAt(actor(), 30).blink, false);
  const idle = actor({action: 'idle'});
  assert.ok(Math.abs(actorPoseAt(idle, 30).weightShift) > 1, 'đứng yên vẫn chuyển trọng tâm nhẹ');
  const shock = actor({action: 'shock', seconds: 4});
  assert.ok(actorPoseAt(shock, 60).reaction < -10, 'shock giật lùi giữa action');
});

test('camera tracking: bám theo vị trí thật của nhân vật đang đi', () => {
  const s = shot({shot: 'close', actors: [actor({x: 200})]});
  const still = camera(s, 0);
  const tracked = camera(s, 0, 300);
  assert.notEqual(tracked.x, still.x, 'subjectX khác thì camera phải dịch khác');
  assert.ok(Math.abs(tracked.x - still.x) > 50);
});

test('continuity: kế thừa khi cùng bối cảnh, không kế thừa khi đổi bối cảnh, override thắng', () => {
  const story = {
    scenes: [
      scene({id: 'canh-1', actors: [actor({x: 200, facing: 'right'})]}),
      scene({id: 'canh-2', location: 'school', actors: [actor({x: 320, facing: 'left'})]}),
      scene({id: 'canh-3', location: 'street', actors: [actor({x: 150, facing: 'right'})]}),
    ],
  };
  const plan = {
    'canh-2': {inherit: true, overrides: {}},
    'canh-3': {inherit: true, overrides: {}},
  };
  const {scenes, warnings} = applyContinuity(story, plan);
  assert.equal(scenes[1].actors[0].x, 200, 'cùng bối cảnh thì lấy x cảnh trước');
  assert.equal(scenes[1].actors[0].facing, 'right', 'cùng bối cảnh thì giữ hướng mặt');
  assert.equal(scenes[2].actors[0].x, 150, 'đổi bối cảnh thì giữ x trong kịch bản');
  assert.ok(warnings.some(w => w.includes('canh-3')), 'đổi bối cảnh phải có cảnh báo');
  const overridden = applyContinuity(story, {'canh-2': {inherit: true, overrides: {student: {x: 250}}}});
  assert.equal(overridden.scenes[1].actors[0].x, 250, 'override tay luôn thắng kế thừa');
  const overriddenAcross = applyContinuity(
    {scenes: [scene({id: 'canh-1', location: 'school', actors: [actor({x: 200})]}), scene({id: 'canh-2', location: 'street', actors: [actor({x: 320})]})]},
    {'canh-2': {inherit: true, overrides: {student: {x: 250}}}});
  assert.equal(overriddenAcross.scenes[1].actors[0].x, 250, 'đổi bối cảnh thì không kế thừa, nhưng ghi đè tay vẫn có hiệu lực');
  const missing = applyContinuity(
    {scenes: [scene({id: 'canh-1', actors: []}), scene({id: 'canh-2', actors: [actor()]})]},
    {'canh-2': {inherit: true, overrides: {}}},
  );
  assert.ok(missing.warnings.some(w => w.includes('không có ở cảnh trước')));
  const flipped = facingWarnings([
    scene({id: 'canh-1', actors: [actor({facing: 'right'})]}),
    scene({id: 'canh-2', actors: [actor({facing: 'left', action: 'idle'})]}),
  ]);
  assert.equal(flipped.length, 1, 'đổi hướng mặt không có action turn thì cảnh báo');
  const turned = facingWarnings([
    scene({id: 'canh-1', actors: [actor({facing: 'right'})]}),
    scene({id: 'canh-2', actors: [actor({facing: 'left', action: 'turn'})]}),
  ]);
  assert.equal(turned.length, 0, 'có action turn thì không cảnh báo');
});

test('manifest cũ (không có field Phase D) vẫn đọc được với mặc định', () => {
  const story = validateStory({
    title: 'Phim thử', language: 'vi', genre: 'Mystery', premise: 'Bí ẩn nhỏ.',
    scenes: [scene({id: 'canh-1'}), scene({id: 'canh-2'})],
  });
  const manifest = createManifest(story);
  assert.equal(manifest.scenes[0].parallax.background, undefined);
  assert.equal(manifest.scenes[0].lighting.intensity, 1);
  assert.equal(manifest.scenes[0].continuity.inherit, false);
  const parsed = validateManifest(JSON.parse(JSON.stringify(manifest)));
  assert.equal(parsed.manifestVersion, 1);
});

test('sampleSceneFrame: tính đủ lớp + ánh sáng + vị trí nhân vật tại frame mẫu', () => {
  const s = shot({light: 'flicker', actors: [actor({action: 'walk', seconds: 5, x: 200})]});
  const sample = sampleSceneFrame(s, 45);
  assert.equal(sample.layers.length, 4);
  assert.equal(sample.sceneId, 'canh-1');
  assert.equal(sample.lighting.preset, 'flicker');
  assert.ok(sample.flicker >= 0.55 && sample.flicker <= 1);
  assert.equal(sample.actors.length, 1);
  assert.ok(sample.actors[0].x > 150 && sample.actors[0].x < 250);
  assert.equal(sample.layers[0].transform.opacity, 1, 'giữa cảnh thì lớp nền hiện rõ');
  assert.equal(actorStageX(actor({action: 'walk', seconds: 4, x: 200}), 135), 232);
});
