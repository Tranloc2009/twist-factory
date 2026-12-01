
import {z} from 'zod';

export const locations = ['hallway','apartment','elevator','bedroom','street','school','stairs','office','warehouse','security','rooftop','station'] as const;
export const people = ['student','young-man','young-woman','adult','elder','stranger'] as const;
export const actions = ['idle','walk','run','look-left','look-right','look-behind','turn','blink','talk','reach','pick-up','hold-phone','read-message','open-door','knock','sit','stand','step-back','shock','fear','fall','point','gesture'] as const;
export const emotions = ['neutral','happy','sad','afraid','alarm','doubt','angry','surprised','confused','tense'] as const;
export const shots = ['establishing','wide','medium','close','extreme','over-shoulder','pov','insert','reaction','profile','low-angle','high-angle','dutch-angle'] as const;
export const moves = ['hold','dolly-in','dolly-out','pan','tilt','track','shake','focus','dutch','reveal','slow-zoom'] as const;
export const props = ['phone','clock','door','key','box','letter','photo','camera','tv','computer','mirror','desk'] as const;
export const sounds = ['step','door','knock','ping','rain','wind','heart','rise','impact','room','elevator','cut','mechanical'] as const;
export const themes = ['Mystery','Psychological Thriller','Science Fiction','Horror Mystery','Emotional Drama','Time Travel','School Mystery','Urban Legends','Supernatural','Detective','Unexpected Comedy'] as const;
export const styles = ['cinematic','mystery','depth','cartoon'] as const;
export const subtitleStyles = ['cinematic','minimal','karaoke','bold','kinetic','word-highlight','dialogue-focus'] as const;
export const profiles = ['narrator','bright','low'] as const;
const actor = z.object({
  id:z.enum(people), x:z.number().min(65).max(475), action:z.enum(actions),
  expression:z.enum(emotions), facing:z.enum(['left','right']).default('right'),
  speed:z.number().min(.4).max(2.5).default(1), intensity:z.number().min(.2).max(1.5).default(1),
  seconds:z.number().min(.3).max(20).default(4), delay:z.number().min(0).max(15).default(0)
});
const prop = z.object({id:z.enum(props), x:z.number().min(45).max(495), y:z.number().min(165).max(670), label:z.string().max(70).optional()});
export const sceneSchema = z.object({
  id:z.string().regex(/^[a-z0-9-]+$/).max(25), seconds:z.number().min(1.5).max(18),
  location:z.enum(locations), actors:z.array(actor).max(3), props:z.array(prop).max(5),
  shot:z.enum(shots), move:z.enum(moves),
  light:z.enum(['night','day','neon','flicker','window','phone']).default('night'),
  weather:z.enum(['clear','rain','fog']).default('clear'),
  narration:z.string().max(440), dialogue:z.array(z.object({speaker:z.enum(people),text:z.string().min(1).max(260)})).max(3).default([]),
  sounds:z.array(z.enum(sounds)).max(5).default([]), music:z.enum(['tense','soft','none']).default('tense'),
  transition:z.enum(['cut','flash','fade']).default('cut'), beat:z.enum(['hook','setup','escalation','reveal','ending']).default('setup'),
  subtitle:z.string().max(440).optional(), visual:z.string().max(160).default('')
});
const twist = z.object({scene:z.string(), belief:z.string().min(4).max(240), truth:z.string().min(4).max(240), clueScenes:z.array(z.string()).min(1).max(4), cause:z.string().min(4).max(240)});
export const storySchema = z.object({
  title:z.string().min(2).max(90), language:z.enum(['vi','en']), genre:z.enum(themes),
  style:z.enum(styles).default('cinematic'), subtitleStyle:z.enum(subtitleStyles).default('cinematic'),
  voice:z.enum(profiles).default('narrator'),
  premise:z.string().min(3).max(400), goal:z.string().max(200).default(''), mystery:z.string().max(200).default(''),
  alternateTitles:z.array(z.string().min(3).max(90)).max(2).default([]),
  twists:z.array(twist).max(3).default([]), scenes:z.array(sceneSchema).min(2).max(12)
});
export type Story = z.infer<typeof storySchema>;
export type Scene = Story['scenes'][number];
export type Actor = Scene['actors'][number];
export type Prop = Scene['props'][number];
export type Cue = {start:number;end:number;text:string;speaker?:Actor['id']; levels?:number[]};
export type Shot = Scene & {start:number;frames:number;cues:Cue[]};

// --- Visual theo cảnh (Phase C) -------------------------------------------------
// Nối asset thật từ Thư viện vào từng cảnh. Ảnh phẳng chỉ animate bằng
// transform cả hình — không giả vờ có xương khớp (xem src/art.tsx).
import type {ResolvedLighting} from './cinematics.ts';
import type {MixReport} from './mixer.ts';
export type LayerPart = 'head'|'torso'|'arm-left'|'arm-right'|'leg-left'|'leg-right';
/** Hệ số parallax 2.5D từng lớp (Phase D). Mặc định: nền 0.15, trung cảnh 0.4, nhân vật 0.8, tiền cảnh 1.1. */
export type ParallaxConfig = {background?:number;midground?:number;character?:number;foreground?:number};
/** Ghi đè ánh sáng của một cảnh (Phase D). Không ghi đè thì suy ra từ dữ liệu cảnh. */
export type LightingOverride = {preset?:'night'|'day'|'neon'|'flicker'|'window'|'phone';intensity?:number;flicker?:boolean};
/** Ghi đè vị trí/hướng mặt của một nhân vật khi kế thừa continuity (Phase D). */
export type ContinuityOverride = {x?:number;facing?:'left'|'right'};
export type CharacterVisual =
  | {mode:'svg'}
  | {mode:'png'; image:string; width:number; height:number}
  | {mode:'layered'; layers:{part:LayerPart; image:string; width:number; height:number}[]}
  | {mode:'sprite'; image:string; width:number; height:number; cols:number; rows:number; frameFps:number}
  | {mode:'video'; url:string};
export type SceneVisual = {
  background?:string; midground?:string; foreground?:string; overlays?:string[];
  actors?: Partial<Record<Actor['id'], CharacterVisual>>;
  /** Hệ số parallax đã phân giải + ánh sáng đã phân giải của cảnh (Phase D). */
  parallax?: Required<ParallaxConfig>; lighting?: ResolvedLighting;
};
export type FilmVisuals = Record<string, SceneVisual>;
export type Film = {story:Story;shots:Shot[];frames:number;background?:string;voiceProvider?:string;visuals?:FilmVisuals;
  /** Khung hình/giây của bản xuất (Phase G): 30 mặc định, 60 chỉ dùng với chất lượng cao. */
  fps?: 30 | 60;
  /** Font phụ đề từ Thư viện (Phase F): URL file font + tên family để @font-face. */
  subtitleFontUrl?:string; subtitleFontFamily?:string;
  /** Vị trí hộp phụ đề (Phase F): 'bottom' mặc định, 'top' khi người dùng chọn. */
  subtitlePosition?:'bottom'|'top';
  /** Giấy phép của nhạc/SFX import dùng trong phim (để ghi licenses.json). */
  audioLicenses?: {name:string; license:string; source:string}[];
  /** Báo cáo trộn âm thanh (Phase F): peak, RMS, clipping, silence. */
  mixReport?: MixReport};
export const fps = 30;

export function validateStory(input:unknown, strict=false):Story {
  const story = storySchema.parse(input);
  const ids = story.scenes.map(scene=>scene.id);
  if (new Set(ids).size !== ids.length) throw Error('Mỗi cảnh cần mã riêng.');
  for (const twist of story.twists) {
    const index = ids.indexOf(twist.scene);
    if (index < 1 || twist.clueScenes.some(clue=>!ids.slice(0,index).includes(clue))) {
      throw Error('Mỗi cú twist cần chỉ đến cảnh có thật và manh mối xuất hiện trước đó.');
    }
  }
  if (strict && (story.scenes[0].beat!=='hook' || story.scenes.at(-1)?.beat!=='ending' ||
      story.twists.length<2 || new Set(story.twists.map(t=>t.scene)).size!==story.twists.length ||
      story.twists.some((t,i)=>i>0 && ids.indexOf(t.scene)<=ids.indexOf(story.twists[i-1].scene)) ||
      !story.goal || !story.mystery)) {
    throw Error('Thiếu hook, mục tiêu, bí ẩn, kết thúc hoặc hai cú twist theo thứ tự.');
  }
  return story;
}

export function assess(story:Story) {
  const spoken = story.scenes.filter(s=>s.narration||s.dialogue.length).length;
  const actionsUsed = new Set(story.scenes.flatMap(s=>s.actors.map(a=>a.action))).size;
  const score = (n:number)=>Math.max(0,Math.min(100,n));
  return {method:'Heuristic cấu trúc, không dùng để dự đoán lượt xem',
    originality:null, hookStrength:story.scenes[0].beat==='hook'?80:30,
    narrativeLogic:story.twists.length?65:null, suspense:score(story.scenes.filter(s=>s.beat==='escalation').length*28+40),
    foreshadowing:score(story.twists.reduce((n,t)=>n+t.clueScenes.length,0)*20),
    twistImpact:null, characterMotivation:story.goal?75:null,
    endingSatisfaction:null, visualFeasibility:score(55+actionsUsed*5),
    rewatchPotential:story.twists.length>=2?65:null, narratedScenes:spoken,
    review:['Độ nguyên bản, logic nhân quả và tác động của cú twist','Biểu cảm, bố cục, độ tự nhiên của lời thoại và font','Sự phù hợp để đăng YouTube']};
}
