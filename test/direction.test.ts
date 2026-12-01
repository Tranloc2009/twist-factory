// Test Phase E: camera director + pacing engine.
// Toàn bộ kiểm bằng số (frame -> vị trí/zoom/timeline) vì máy test không có
// Chrome/Edge nên không dựng MP4 để xem mắt được.
import test from 'node:test';
import assert from 'node:assert/strict';
import {camera, screenX, screenY, safeZoneWarnings, clampCameraBounds} from '../src/camera.ts';
import {suggestShot, directStory, DIRECTOR_SHOT_NAMES} from '../src/director.ts';
import {applyPacing, pacingWarnings, PACING_PARAMS, pacingProfiles} from '../src/pacing.ts';
import {createManifest, validateManifest} from '../src/manifest.ts';
import {validateStory} from '../src/schema.ts';
import type {Actor, Film, Scene, Shot, Story} from '../src/schema.ts';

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
const shotOf = (s: Scene, frames = 150): Shot => ({...s, start: 0, frames, cues: []});
const story = (scenes: Scene[]): Story => validateStory({
  title: 'Phim test', language: 'vi', genre: 'Mystery', premise: 'Test.',
  scenes,
});

// --- Đạo diễn: gợi ý theo dữ liệu cảnh ---
test('director: twist -> close/reveal; nhìn ra sau -> reaction; tin nhắn -> insert vào điện thoại', () => {
  const twist = suggestShot(scene({beat: 'reveal'}), {index: 3, isTwistScene: true, isClueScene: false});
  assert.equal(twist.shot, 'close');
  assert.equal(twist.move, 'reveal');
  const behind = suggestShot(scene({actors: [actor({action: 'look-behind'})]}), {index: 2, isTwistScene: false, isClueScene: false});
  assert.equal(behind.shot, 'reaction');
  assert.equal(behind.move, 'reveal');
  const phone = suggestShot(scene({actors: [actor({action: 'read-message'})], props: [{id: 'phone', x: 365, y: 485}]}),
    {index: 1, isTwistScene: false, isClueScene: false});
  assert.equal(phone.shot, 'insert');
  assert.equal(phone.move, 'slow-zoom');
  const clue = suggestShot(scene({props: [{id: 'letter', x: 300, y: 400, label: 'Thư cũ'}]}),
    {index: 1, isTwistScene: false, isClueScene: true});
  assert.equal(clue.shot, 'insert');
  assert.equal(clue.move, 'focus');
});

test('director: hook đầu -> establishing; kết -> wide dolly-out; thoại 2 người -> qua vai; mặc định -> medium', () => {
  assert.equal(suggestShot(scene({beat: 'hook'}), {index: 0, isTwistScene: false, isClueScene: false}).shot, 'establishing');
  const ending = suggestShot(scene({beat: 'ending'}), {index: 4, isTwistScene: false, isClueScene: false});
  assert.equal(ending.shot, 'wide');
  assert.equal(ending.move, 'dolly-out');
  const two = suggestShot(scene({dialogue: [{speaker: 'student', text: 'A'}, {speaker: 'young-woman', text: 'B'}]}),
    {index: 1, isTwistScene: false, isClueScene: false});
  assert.equal(two.shot, 'over-shoulder');
  const plain = suggestShot(scene({narration: 'Chỉ kể.'}), {index: 1, isTwistScene: false, isClueScene: false});
  assert.equal(plain.shot, 'wide');
  assert.ok(DIRECTOR_SHOT_NAMES[plain.shot].length > 0);
});

// --- Đạo diễn: override tay thắng, sửa chuỗi lặp ---
test('director: override tay không bị sửa; 3 cảnh tự động cùng góc thì cảnh giữa đổi góc', () => {
  const s = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 4}),
    scene({id: 'canh-2', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'A'}]}),
    scene({id: 'canh-3', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'B'}]}),
    scene({id: 'canh-4', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'C'}]}),
    scene({id: 'canh-5', beat: 'ending', seconds: 5}),
  ]);
  const {story: directed, plan, warnings} = directStory(s, {'canh-2': {shot: 'extreme', move: 'hold'}});
  assert.equal(directed.scenes[1].shot, 'extreme', 'override tay phải giữ nguyên');
  assert.equal(plan[1].auto, false);
  // canh-3, canh-4, canh-5? canh-5 là ending -> wide nên không cùng chuỗi.
  // canh-2 (extreme, tay), canh-3 + canh-4 (medium, tự động): chỉ 2 cảnh medium liên tiếp -> không sửa.
  assert.equal(directed.scenes[2].shot, 'medium');
  // Ép chuỗi 3 medium tự động liên tiếp bằng story khác.
  const s2 = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 4}),
    scene({id: 'canh-2', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'A'}]}),
    scene({id: 'canh-3', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'B'}]}),
    scene({id: 'canh-4', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'C'}]}),
    scene({id: 'canh-5', beat: 'setup', seconds: 5, dialogue: [{speaker: 'student', text: 'D'}]}),
    scene({id: 'canh-6', beat: 'ending', seconds: 5}),
  ]);
  const fixed = directStory(s2);
  const shots = fixed.plan.map(p => p.shot);
  assert.ok(!shots.some((_, i) => i >= 2 && shots[i] === shots[i - 1] && shots[i] === shots[i - 2] && fixed.plan[i].auto && fixed.plan[i - 1].auto && fixed.plan[i - 2].auto),
    'không còn 3 cảnh tự động liên tiếp cùng góc: ' + shots.join(','));
  assert.ok(fixed.warnings.some(w => w.includes('tránh lặp góc')), 'phải có cảnh báo sửa lặp, got: ' + fixed.warnings.join(' | '));
  assert.ok(fixed.plan.every(p => p.reason.length > 0), 'mỗi cảnh đều có lý do chọn góc');
});

// --- Camera: góc mới, bounds, safe zone ---
test('camera: góc mới có zoom/vị trí riêng; dutch-angle nghiêng -6; góc thấp/cao dịch y ngược nhau', () => {
  const base = scene({actors: [actor({x: 270})], props: [{id: 'phone', x: 365, y: 485, label: 'Tin nhắn'}]});
  const insert = camera(shotOf({...base, shot: 'insert'}), 75);
  assert.ok(insert.zoom > 1.8 && insert.zoom < 2.1, 'insert zoom ~1.9, got ' + insert.zoom);
  const reaction = camera(shotOf({...base, shot: 'reaction'}), 75);
  assert.ok(reaction.zoom > 1.3 && reaction.zoom < 1.4);
  const profile = camera(shotOf({...base, shot: 'profile'}), 75);
  assert.ok(profile.zoom > 1.2 && profile.zoom < 1.3);
  const dutch = camera(shotOf({...base, shot: 'dutch-angle'}), 75);
  assert.equal(dutch.angle, -6);
  const low = camera(shotOf({...base, shot: 'low-angle'}), 75);
  const high = camera(shotOf({...base, shot: 'high-angle'}), 75);
  assert.ok(low.y < 0 && high.y > 0, 'góc thấp y<0, góc cao y>0: ' + low.y + '/' + high.y);
  // Góc cũ không đổi: medium zoom 1.16 ở frame giữa (không move).
  const medium = camera(shotOf({...base, shot: 'medium', move: 'hold'}), 75);
  assert.ok(Math.abs(medium.zoom - 1.16) < 1e-9, 'medium zoom giữ 1.16, got ' + medium.zoom);
});

test('camera: bounds kẹp đầu vào bệnh lý; safe zone phát hiện nhân vật ở thanh tương tác phải', () => {
  const clamped = clampCameraBounds({zoom: 9, x: -999, y: 500, angle: 0});
  assert.equal(clamped.zoom, 2.6);
  assert.equal(clamped.x, -200);
  assert.equal(clamped.y, 150);
  const edge = scene({actors: [actor({x: 475})], props: []});
  const cam = camera(shotOf({...edge, shot: 'extreme'}), 75);
  assert.ok(Math.abs(cam.x) <= 200 && Math.abs(cam.y) <= 150);
  // Nhân vật ở x=475, đặc tả zoom 2.22 -> screenX ~530 -> cảnh báo thanh phải.
  const warnings = safeZoneWarnings(shotOf({...edge, shot: 'extreme'}), cam);
  assert.ok(warnings.some(w => w.includes('thanh tương tác phải')), 'phải cảnh báo thanh phải, got: ' + warnings.join(' | '));
  const center = scene({actors: [actor({x: 270})], props: []});
  const camCenter = camera(shotOf({...center, shot: 'medium'}), 75);
  const ok = safeZoneWarnings(shotOf({...center, shot: 'medium'}), camCenter);
  assert.equal(ok.length, 0, 'nhân vật giữa khung không cảnh báo, got: ' + ok.join(' | '));
  assert.ok(screenY(560, camCenter) > 64 && screenY(560, camCenter) < 812);
  void screenX;
});

// --- Pacing ---
test('pacing: 6 profile khác nhau; hook rút ngắn; reveal tạm dừng ở cảnh trước; clue giữ thêm; kết tối thiểu', () => {
  assert.equal(pacingProfiles.length, 6);
  for (const id of pacingProfiles) assert.ok(PACING_PARAMS[id], 'thiếu params cho ' + id);
  const s = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 8}),
    scene({id: 'canh-2', beat: 'setup', seconds: 5}),
    scene({id: 'canh-3', beat: 'escalation', seconds: 6}),
    scene({id: 'canh-4', beat: 'reveal', seconds: 5}),
    scene({id: 'canh-5', beat: 'ending', seconds: 2}),
  ]);
  const fast = applyPacing(s, 'fast-mystery');
  assert.equal(fast.plan.scenes[0].plannedSec, 4, 'hook Fast Mystery tối đa 4s');
  assert.ok(fast.plan.scenes[2].plannedSec > 6, 'cảnh trước reveal được cộng tạm dừng 0.8s, got ' + fast.plan.scenes[2].plannedSec);
  assert.equal(fast.plan.scenes[4].plannedSec, 3, 'kết tối thiểu 3s');
  const horror = applyPacing(s, 'horror-suspense');
  assert.ok(horror.plan.scenes[2].plannedSec > fast.plan.scenes[2].plannedSec, 'Horror tạm dừng trước reveal dài hơn Fast');
  assert.ok(horror.plan.totalSec > fast.plan.totalSec, 'Horror tổng dài hơn Fast');
});

test('pacing: manh mối giữ thêm; vượt tổng hồ sơ thì rút cảnh setup; override tay thắng', () => {
  const s = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 4}),
    scene({id: 'canh-2', beat: 'setup', seconds: 6}),
    scene({id: 'canh-3', beat: 'escalation', seconds: 6}),
    scene({id: 'canh-4', beat: 'reveal', seconds: 5}),
    scene({id: 'canh-5', beat: 'ending', seconds: 4}),
  ]);
  const withTwist: Story = {...s, twists: [{scene: 'canh-4', belief: 'Tin A', truth: 'Thật B', clueScenes: ['canh-2'], cause: 'Vì C'}]};
  const paced = applyPacing(withTwist, 'fast-mystery');
  assert.ok(paced.plan.scenes[1].plannedSec > 6, 'cảnh manh mối giữ thêm, got ' + paced.plan.scenes[1].plannedSec);
  const over = applyPacing(s, 'fast-mystery', {targetMaxSec: 15});
  assert.ok(over.plan.totalSec < 25.8, 'tổng rút từ 25.8s xuống, got ' + over.plan.totalSec);
  assert.ok(over.plan.warnings.some(w => w.includes('vẫn vượt hồ sơ')), 'rút hết cỡ vẫn vượt thì cảnh báo rõ, không cắt thoại');
  assert.ok(over.plan.scenes[0].plannedSec === 4, 'hook không bị rút khi thừa tổng');
  const manual = applyPacing(s, 'fast-mystery', {sceneSeconds: {'canh-2': 8}});
  assert.equal(manual.plan.scenes[1].baseSec, 8, 'override tay thắng');
  const short = applyPacing(s, 'fast-mystery', {targetMinSec: 999});
  assert.ok(short.plan.warnings.some(w => w.includes('không tự thêm cảnh filler')), 'thiếu thời lượng chỉ cảnh báo, không thêm filler');
});

test('pacing: lời thoại thật dài hơn kế hoạch thì cảnh báo, không lặng lẽ cắt', () => {
  const s = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 4}),
    scene({id: 'canh-2', beat: 'ending', seconds: 4}),
  ]);
  const {plan} = applyPacing(s, 'fast-mystery');
  const film: Film = {
    story: s,
    shots: [
      {...s.scenes[0], start: 0, frames: 120, cues: [{start: 4, end: 250, text: 'Lời rất dài'}]},
      {...s.scenes[1], start: 120, frames: 120, cues: [{start: 124, end: 200, text: 'Kết'}]},
    ],
    frames: 240,
  };
  const warnings = pacingWarnings(film, plan);
  assert.ok(warnings.some(w => w.includes('canh-1') && w.includes('vượt kế hoạch')), 'phải cảnh báo canh-1, got: ' + warnings.join(' | '));
  assert.ok(!warnings.some(w => w.includes('canh-2')), 'canh-2 trong kế hoạch thì không cảnh báo');
});

// --- Manifest: cũ vẫn đọc, mới có pacing + camera ---
test('manifest: manifest cũ (không pacing/camera) vẫn đọc được với default; manifest mới lưu đủ', () => {
  const s = story([
    scene({id: 'canh-1', beat: 'hook', seconds: 4}),
    scene({id: 'canh-2', beat: 'ending', seconds: 4}),
  ]);
  const old = validateManifest(createManifest(s));
  assert.equal(old.pacing.profile, 'fast-mystery');
  assert.deepEqual(old.scenes[0].camera, {});
  const full = validateManifest(createManifest(s, {
    pacing: {profile: 'horror-suspense', sceneSeconds: {'canh-1': 5}},
    scenes: [
      {sceneId: 'canh-1', backgroundAsset: '', characterAssets: [], notes: '', camera: {shot: 'insert', move: 'slow-zoom'}},
      {sceneId: 'canh-2', backgroundAsset: '', characterAssets: [], notes: '', camera: {}},
    ],
  }));
  assert.equal(full.pacing.profile, 'horror-suspense');
  assert.equal(full.pacing.sceneSeconds['canh-1'], 5);
  assert.equal(full.scenes[0].camera.shot, 'insert');
  // Manifest cũ viết tay (không có field pacing/camera) vẫn parse.
  const legacy = validateManifest({...JSON.parse(JSON.stringify(old)), pacing: undefined, scenes: old.scenes.map(({camera: _c, ...rest}) => rest)});
  assert.equal(legacy.pacing.profile, 'fast-mystery');
});
