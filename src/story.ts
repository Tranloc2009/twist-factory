
import {z} from 'zod';
import {storySchema,themes,styles,subtitleStyles,profiles,validateStory,people,locations,actions,emotions,shots,moves,props,sounds} from './schema.ts';
import type {Story,Scene} from './schema.ts';
import {suggestShot} from './director.ts';

export const requestSchema=z.object({
  mode:z.enum(['import','sample']),
  script:z.string().max(65000).default(''),
  language:z.enum(['vi','en']).default('vi'), genre:z.enum(themes).default('Mystery'),
  style:z.enum(styles).default('cinematic'), seconds:z.union([z.literal(30),z.literal(45),z.literal(60)]).default(45),
  subtitleStyle:z.enum(subtitleStyles).default('cinematic'),voice:z.enum(profiles).default('narrator'),
  preview:z.boolean().default(false), source:z.enum(['tomorrow','station']).default('tomorrow'),
  background:z.uuid().optional(),
  projectId:z.uuid().optional(),
  audioImports:z.record(z.string().regex(/^[a-z0-9-]{1,25}$/),z.uuid()).default({})
});
export type Request=z.infer<typeof requestSchema>;
// Prompt mẫu để người dùng copy sang AI ngoài (AI Studio, ChatGPT...) rồi dán
// kịch bản JSON trở lại. Đây chỉ là chuỗi text trong code, Studio không gọi
// bất kỳ AI nào. Không có API key, không có model chạy trong pipeline.
const schema=z.toJSONSchema(storySchema,{io:'input'});
export const promptTemplate='Viết một phim ngắn nguyên bản với lời kể tự nhiên. Trả về duy nhất một object JSON theo schema bên dưới. '+
  'Bắt đầu bằng hook dưới 3 giây, có mục tiêu và bí ẩn rõ ràng. Viết ít nhất hai cú twist liên quan nhân quả và chỉ ra các ID cảnh cài manh mối trước mỗi twist. '+
  'Không dùng giấc mơ để giải thích kết thúc. Chọn nhân vật nhất quán. Các cảnh đổi góc và chuyển động phù hợp. '+
  'Ở mỗi cảnh hãy viết lời kể, hành động thật và chi tiết nhìn thấy. Dùng x trong khoảng 100–430, props y khoảng 420–560. '+
  'Mỗi cảnh chỉ nên có một câu kể ngắn. Âm thanh, đạo cụ và camera chỉ dùng ID có trong schema.\n'+JSON.stringify(schema);

export const inferLocation=(text:string, fallback:Scene['location']):Scene['location']=>{
  const t=text.toLowerCase();
  const names:[RegExp,Scene['location']][]=[[/bến xe|nhà ga|platform|train station/,'station'],[/cầu thang|stairs/,'stairs'],
    [/phòng giám sát|control room/,'security'],[/thang máy|elevator/,'elevator'],[/sân thượng|rooftop/,'rooftop'],
    [/trường|lớp học|school/,'school'],[/hành lang|hallway/,'hallway'],[/phòng ngủ|bedroom/,'bedroom'],
    [/văn phòng|office/,'office'],[/nhà kho|warehouse/,'warehouse'],[/đường phố|street/,'street'],[/căn hộ|apartment/,'apartment']];
  return names.find(([test])=>test.test(t))?.[1]??fallback;
};
// Resolve enum dùng chung cho cả parser text/Markdown/SRT/VTT (src/import-formats.ts).
export const resolveLocation=(value:unknown)=>normalizeEnum(value,locations,locationAliases);
export const resolveShot=(value:unknown)=>normalizeEnum(value,shots,shotAliases);
export const resolveMove=(value:unknown)=>normalizeEnum(value,moves,moveAliases);
export const resolveProp=(value:unknown)=>normalizeEnum(value,props,propAliases);
export const resolveSound=(value:unknown)=>normalizeEnum(value,sounds,soundAliases);
export const resolveMusic=(value:unknown)=>normalizeEnum(value,['tense','soft','none'],musicAliases);
export const resolveBeat=(value:unknown)=>normalizeEnum(value,['hook','setup','escalation','reveal','ending'],beatAliases);
export const resolveAction=(value:unknown)=>normalizeEnum(value,actions,actionAliases);
export const resolveEmotion=(value:unknown)=>normalizeEnum(value,emotions,emotionAliases);
// --- Chuẩn hoá kịch bản nhập từ AI ngoài ------------------------------------
// AI ngoài (AI Studio, ChatGPT, Claude...) thường trả JSON không đúng y hệt
// schema: bọc trong markdown, kèm chữ giải thích, lồng trong {story:...},
// sai chính tả nhẹ ở tên bối cảnh/góc máy, mã cảnh có dấu cách/chữ hoa,
// thừa trường, cảnh quá dài. Thay vì bắt người dùng sửa tay từng chỗ,
// importStory chuẩn hoá những lỗi này trước khi kiểm tra schema, và khi
// vẫn sai thì báo đúng cảnh + đúng trường bằng tiếng Việt.

const stripDiacritics=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const slugKey=(value:string)=>stripDiacritics(String(value)).toLowerCase().replace(/đ/g,'d').trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const clampNum=(value:number,min:number,max:number)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):min;

function normalizeEnum<const T extends readonly string[]>(value:unknown,allowed:T,aliases:Record<string,T[number]>):T[number]|undefined{
  if(typeof value!=='string')return undefined;
  const key=slugKey(value);
  if((allowed as readonly string[]).includes(key))return key as T[number];
  return aliases[key];
}
// Bí danh tiếng Việt / cách viết khác cho các enum trong schema.
const locationAliases:Record<string,Scene['location']>={'truong':'school','truong-hoc':'school','lop-hoc':'school','ben-xe':'station','nha-ga':'station','cau-thang':'stairs','phong-giam-sat':'security','thang-may':'elevator','san-thuong':'rooftop','hanh-lang':'hallway','phong-ngu':'bedroom','van-phong':'office','nha-kho':'warehouse','kho':'warehouse','duong-pho':'street','can-ho':'apartment'};
const peopleAliases:Record<string,Scene['actors'][number]['id']>={'hoc-sinh':'student','nam-sinh':'student','nam-thanh-nien':'young-man','nu-sinh':'young-woman','nu-thanh-nien':'young-woman','co-gai':'young-woman','nguoi-lon':'adult','ong-gia':'elder','nguoi-gia':'elder','nguoi-la':'stranger'};
const shotAliases:Record<string,Scene['shot']>={'close-up':'close','can-canh':'close','extreme-close-up':'extreme','cuc-can':'extreme','wide-shot':'wide','toan-canh':'wide','medium-shot':'medium','trung-canh':'medium','establishing-shot':'establishing','over-shoulder':'over-shoulder','qua-vai':'over-shoulder','pov':'pov','goc-nhin':'pov','insert':'insert','chen-chi-tiet':'insert','reaction':'reaction','phan-ung':'reaction','profile':'profile','nghieng-mat':'profile','low-angle':'low-angle','goc-thap':'low-angle','high-angle':'high-angle','goc-cao':'high-angle','dutch-angle':'dutch-angle','khung-nghieng':'dutch-angle'};
const moveAliases:Record<string,Scene['move']>={'dolly-in':'dolly-in','tien-lai':'dolly-in','dolly-out':'dolly-out','lui-lai':'dolly-out','pan':'pan','lia-may':'pan','tilt':'tilt','nghieng-may':'tilt','track':'track','theo-doi':'track','shake':'shake','rung':'shake','focus':'focus','lay-net':'focus','dutch':'dutch','reveal':'reveal','he-lo':'reveal','slow-zoom':'slow-zoom','zoom-cham':'slow-zoom','hold':'hold','giu-nguyen':'hold'};
const actionAliases:Record<string,Scene['actors'][number]['action']>={'di':'walk','chay':'run','noi':'talk','nhin-trai':'look-left','nhin-phai':'look-right','quay':'turn','chop-mat':'blink','voi':'reach','nhat':'pick-up','cam-dien-thoai':'hold-phone','doc-tin-nhan':'read-message','mo-cua':'open-door','go-cua':'knock','ngoi':'sit','dung':'stand','lui-lai':'step-back','soc':'shock','so-hai':'fear','nga':'fall','chi':'point','cu-chi':'gesture','dung-yen':'idle'};
const emotionAliases:Record<string,Scene['actors'][number]['expression']>={'binh-thuong':'neutral','vui':'happy','buon':'sad','so':'afraid','hoang-hot':'alarm','nghi-ngo':'doubt','tuc-gian':'angry','ngac-nhien':'surprised','bo-roi':'confused','cang-thang':'tense'};
const lightAliases:Record<string,Scene['light']>={'dem':'night','ngay':'day','neon':'neon','nhap-nhay':'flicker','cua-so':'window','dien-thoai':'phone'};
const weatherAliases:Record<string,Scene['weather']>={'tro-quang':'clear','mua':'rain','suong-mu':'fog'};
const musicAliases:Record<string,Scene['music']>={'cang-thang':'tense','nhe-nhang':'soft','khong':'none'};
const styleAliases:Record<string,Story['style']>={'dien-anh':'cinematic','bi-an':'mystery','chieu-sau':'depth','hoat-hinh':'cartoon'};
const themeAliases:Record<string,Story['genre']>={'bi-an':'Mystery','tam-ly':'Psychological Thriller','khoa-hoc-vien-tuong':'Science Fiction','kinh-di':'Horror Mystery','cam-dong':'Emotional Drama','du-hanh-thoi-gian':'Time Travel','bi-an-hoc-duong':'School Mystery','truyen-do-thi':'Urban Legends','sieu-nhien':'Supernatural','trinh-tham':'Detective','hai-huoc':'Unexpected Comedy'};
const subtitleStyleAliases:Record<string,Story['subtitleStyle']>={'dien-anh':'cinematic','toi-gian':'minimal','karaoke':'karaoke','dam':'bold'};
const voiceAliases:Record<string,Story['voice']>={'nguoi-ke':'narrator','sang':'bright','tram':'low'};
const beatAliases:Record<string,Scene['beat']>={'mo-dau':'hook','thiet-lap':'setup','leo-thang':'escalation','he-lo':'reveal','tiet-lo':'reveal','ket-thuc':'ending'};
const soundAliases:Record<string,Scene['sounds'][number]>={'buoc-chan':'step','cua':'door','go-cua':'knock','tin-nhan':'ping','mua':'rain','gio':'wind','tim-dap':'heart','dang-cao':'rise','va-cham':'impact','phong':'room','thang-may':'elevator','cat':'cut'};
const propAliases:Record<string,Scene['props'][number]['id']>={'dien-thoai':'phone','dong-ho':'clock','cua':'door','chia-khoa':'key','hop':'box','thu':'letter','anh':'photo','may-anh':'camera','tivi':'tv','may-tinh':'computer','guong':'mirror','ban':'desk'};

const fieldNames:Record<string,string>={title:'tiêu đề',language:'ngôn ngữ',genre:'thể loại',style:'phong cách',subtitleStyle:'kiểu phụ đề',voice:'giọng đọc',premise:'tóm tắt',goal:'mục tiêu',mystery:'bí ẩn',alternateTitles:'tiêu đề phụ',twists:'cú twist',scenes:'danh sách cảnh',id:'mã cảnh',seconds:'thời lượng',location:'bối cảnh',actors:'nhân vật',props:'đạo cụ',shot:'góc máy',move:'chuyển động',light:'ánh sáng',weather:'thời tiết',narration:'lời kể',dialogue:'lời thoại',sounds:'âm thanh',music:'nhạc nền',transition:'chuyển cảnh',beat:'nhịp truyện',subtitle:'phụ đề',visual:'mô tả hình ảnh',speaker:'người nói',text:'nội dung',x:'vị trí x',y:'vị trí y',action:'hành động',expression:'biểu cảm',facing:'hướng mặt',speed:'tốc độ',intensity:'cường độ',delay:'độ trễ',scene:'cảnh twist',belief:'niềm tin ban đầu',truth:'sự thật',clueScenes:'manh mối',cause:'nguyên nhân'};

/** Dịch lỗi zod thành câu tiếng Việt chỉ đúng cảnh và đúng trường. */
export function explainImportError(error:unknown,story?:unknown):string{
  if(error instanceof z.ZodError){
    const scenes=(story as {scenes?:{id?:string}[]}|undefined)?.scenes;
    const lines=error.issues.slice(0,3).map(issue=>{
      const path=issue.path;
      let where='Kịch bản';
      if(path[0]==='scenes'&&typeof path[1]==='number'){
        const scene=scenes?.[path[1]];
        where=`Cảnh ${path[1]+1}`+(scene?.id?` (${scene.id})`:'');
      }else if(path[0]==='twists'&&typeof path[1]==='number'){
        where=`Cú twist ${path[1]+1}`;
      }
      const last=String(path.at(-1)??'');
      const field=fieldNames[last]??last;
      const anyIssue=issue as unknown as Record<string,unknown>;
      let detail='';
      if(issue.code==='invalid_type')detail=`thiếu trường ${field}`;
      else if(issue.code==='invalid_value')detail=`${field} có giá trị “${String(anyIssue.input)}” không hợp lệ. Giá trị đúng: ${((anyIssue.values as unknown[])??[]).join(', ')}`;
      else if(issue.code==='too_small')detail=`${field} quá ngắn (tối thiểu ${String(anyIssue.minimum)})`;
      else if(issue.code==='too_big')detail=`${field} quá dài (tối đa ${String(anyIssue.maximum)})`;
      else if(issue.code==='invalid_format')detail=`${field} sai định dạng (mã cảnh chỉ dùng chữ thường, số và dấu gạch ngang)`;
      else detail=issue.message;
      return `${where} · ${detail}`;
    });
    return 'Kịch bản chưa hợp lệ:\n- '+lines.join('\n- ');
  }
  if(error instanceof SyntaxError)return `JSON không hợp lệ: ${error.message} — kiểm tra dấu phẩy, ngoặc nhọn hoặc ngoặc vuông gần chỗ đó.`;
  return error instanceof Error?error.message:String(error);
}

/** Lấy chuỗi JSON trong văn bản: bóc BOM, khối ```json, hoặc object chứa "scenes" lẫn trong chữ giải thích. */
function extractBalancedJson(text:string):string|null{
  const start=text.indexOf('{');
  if(start<0)return null;
  let depth=0,inStr=false,esc=false;
  for(let i=start;i<text.length;i++){
    const ch=text[i];
    if(inStr){if(esc)esc=false;else if(ch==='\\')esc=true;else if(ch==='"')inStr=false;continue;}
    if(ch==='"'){inStr=true;continue;}
    if(ch==='{')depth++;
    else if(ch==='}'){depth--;if(depth===0){const cand=text.slice(start,i+1);return cand.includes('"scenes"')?cand:null;}}
  }
  return null;
}
function extractJsonText(input:string):string|null{
  let text=input.replace(/^\uFEFF/,'').trim();
  const fence=text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if(fence)text=fence[1].replace(/^\uFEFF/,'').trim();
  if(text.startsWith('{')||text.startsWith('['))return text;
  return extractBalancedJson(text);
}

function splitSentences(text:string):string[]{
  const parts=text.match(/[^.!?…]+(?:[.!?…]+["”']?|$)/gu)?.map(s=>s.trim()).filter(Boolean)??[];
  return parts.length?parts:[text];
}
/** Chia một đoạn dài thành nhiều đoạn ≤ max ký tự, cắt ở cuối câu, câu quá dài thì cắt theo từ. */
function packSentences(text:string,max=430):string[]{
  const out:string[]=[];
  let cur='';
  const flush=()=>{if(cur){out.push(cur);cur='';}};
  for(const sentence of splitSentences(text)){
    if(sentence.length>max){
      flush();
      let chunk='';
      for(const word of sentence.split(/\s+/u)){
        if(chunk&&chunk.length+word.length+1>max){out.push(chunk);chunk='';}
        chunk+=(chunk?' ':'')+word;
      }
      if(chunk)out.push(chunk);
      continue;
    }
    if(cur&&cur.length+sentence.length+1>max)flush();
    cur+=(cur?' ':'')+sentence;
  }
  flush();
  return out.length?out:[text];
}

/** Tách cảnh có lời kể hoặc thoại quá dài thành nhiều cảnh, giữ nguyên nội dung. */
function splitLongScene(scene:Record<string,unknown>):Record<string,unknown>[]{
  const narration=typeof scene.narration==='string'?scene.narration:'';
  const dialogue=Array.isArray(scene.dialogue)?[...(scene.dialogue as Record<string,unknown>[])]:[];
  const narrationChunks=packSentences(narration,430);
  const dialogueChunks:Record<string,unknown>[][]=[];
  for(const line of dialogue){
    const text=typeof line.text==='string'?line.text:'';
    for(const chunk of packSentences(text,250))dialogueChunks.push([{...line,text:chunk}]);
  }
  const flatDialogue=dialogueChunks.flat();
  if(narrationChunks.length<=1&&flatDialogue.length<=3)return [scene];
  const totalSeconds=typeof scene.seconds==='number'?scene.seconds:5;
  const baseId=String(scene.id??'scene').slice(0,23);
  const suffixes='abcdefghijklmnopqrstuvwxyz';
  const count=Math.max(narrationChunks.length,flatDialogue.length>3?2:1);
  const shares=narrationChunks.map(chunk=>chunk.length/Math.max(1,narration.length));
  const shareSum=shares.reduce((n,s)=>n+s,0);
  return narrationChunks.map((chunk,i)=>{
    const share=i===narrationChunks.length-1?Math.max(0,1-shares.slice(0,i).reduce((n,s)=>n+s,0)):shares[i]/shareSum;
    const lines=i===0?flatDialogue.slice(0,3):[];
    const extra=i===0?flatDialogue.slice(3):[];
    return {...scene,id:count===1?scene.id:`${baseId}-${suffixes[i]??('x'+i)}`,
      narration:chunk+(extra.length&&i===narrationChunks.length-1?' '+extra.map(l=>String(l.text??'')).join(' '):''),
      dialogue:lines,seconds:Math.max(1.5,Math.min(18,totalSeconds*share))};
  });
}

/** Gộp các cảnh kề nhau cho tới khi còn tối đa `max` cảnh, giữ nguyên nội dung.
 * Trả về cả bảng `absorbed`: mã cảnh bị gộp mất → mã cảnh đã gộp nó vào. */
function mergeScenes(scenes:Record<string,unknown>[],max=12):{scenes:Record<string,unknown>[];absorbed:Map<string,string>}{
  const list=[...scenes];
  const absorbed=new Map<string,string>();
  while(list.length>max){
    let best=0,bestLen=Infinity;
    for(let i=0;i<list.length-1;i++){
      const len=String((list[i] as {narration?:string}).narration??'').length+String((list[i+1] as {narration?:string}).narration??'').length;
      if(len<bestLen){bestLen=len;best=i;}
    }
    const a=list[best] as Record<string,unknown>, b=list[best+1] as Record<string,unknown>;
    const dialogue=[...(a.dialogue as unknown[]??[]),...(b.dialogue as unknown[]??[])];
    const extra=dialogue.slice(3);
    absorbed.set(String(b.id),String(a.id));
    list.splice(best,2,{...a,
      narration:[String(a.narration??''),String(b.narration??''),...extra.map(l=>String((l as Record<string,unknown>).text??''))].filter(Boolean).join(' '),
      dialogue:dialogue.slice(0,3),
      seconds:Math.max(1.5,Math.min(18,Number(a.seconds??5)+Number(b.seconds??5)))});
  }
  return {scenes:list,absorbed};
}

/** Chuẩn hoá một object story đã parse: bóc {story:...}, sửa enum, slug hoá mã cảnh, kẹp số vào giới hạn. */
function normalizeImported(raw:unknown,request:Request):unknown{
  let input:any=raw;
  for(let i=0;i<3;i++){
    if(input&&typeof input==='object'&&!Array.isArray(input)){
      if(input.story&&typeof input.story==='object'){input=input.story;continue;}
      if(input.data&&typeof input.data==='object'&&input.data.story&&typeof input.data.story==='object'){input=input.data.story;continue;}
    }
    break;
  }
  if(Array.isArray(input))input={scenes:input};
  if(!input||typeof input!=='object'||Array.isArray(input))return input;
  const story:any={...input};
  if(typeof story.title!=='string'||!story.title.trim()){
    const firstNarration=Array.isArray(story.scenes)?String(story.scenes[0]?.narration??'').trim():'';
    story.title=firstNarration?firstNarration.slice(0,60):'Phim nhập từ AI ngoài';
  }else story.title=story.title.trim();
  if(typeof story.premise!=='string'||!story.premise.trim()){
    story.premise=Array.isArray(story.scenes)?String(story.scenes[0]?.narration??story.title).slice(0,400):String(story.title);
  }else story.premise=story.premise.trim();
  story.language=normalizeEnum(story.language,['vi','en'],{tiengviet:'vi',tienganh:'en'})??request.language;
  story.genre=normalizeEnum(story.genre,themes,themeAliases)??request.genre;
  story.style=normalizeEnum(story.style,styles,styleAliases)??request.style;
  story.subtitleStyle=normalizeEnum(story.subtitleStyle,subtitleStyles,subtitleStyleAliases)??request.subtitleStyle;
  story.voice=normalizeEnum(story.voice,profiles,voiceAliases)??request.voice;
  if(typeof story.goal==='string')story.goal=story.goal.trim();
  if(typeof story.mystery==='string')story.mystery=story.mystery.trim();
  if(Array.isArray(story.alternateTitles))story.alternateTitles=story.alternateTitles.filter((t:unknown)=>typeof t==='string').map((t:string)=>t.trim()).slice(0,2);
  if(!Array.isArray(story.scenes))return story;
  const idMap=new Map<string,string>();
  const usedIds=new Set<string>();
  const slugId=(rawId:unknown,index:number)=>{
    let id=slugKey(typeof rawId==='string'&&rawId.trim()?rawId:'scene-'+(index+1))||'scene-'+(index+1);
    if(id.length>25)id=id.slice(0,25);
    let unique=id,suffix=2;
    while(usedIds.has(unique))unique=`${id.slice(0,25-String(suffix).length-1)}-${suffix++}`;
    usedIds.add(unique);
    return unique;
  };
  let scenes:Record<string,unknown>[]=(story.scenes as unknown[]).map((rawScene,index)=>{
    if(!rawScene||typeof rawScene!=='object')return rawScene as Record<string,unknown>;
    const scene:any={...(rawScene as Record<string,unknown>)};
    const oldId=typeof scene.id==='string'?scene.id:'';
    scene.id=slugId(scene.id,index);
    if(oldId)idMap.set(oldId,scene.id);
    idMap.set('scene-'+(index+1),scene.id);
    scene.seconds=clampNum(Number(scene.seconds),1.5,18);
    scene.location=normalizeEnum(scene.location,locations,locationAliases)??scene.location;
    scene.shot=normalizeEnum(scene.shot,shots,shotAliases)??scene.shot;
    scene.move=normalizeEnum(scene.move,moves,moveAliases)??scene.move;
    scene.light=normalizeEnum(scene.light,['night','day','neon','flicker','window','phone'],lightAliases)??scene.light;
    scene.weather=normalizeEnum(scene.weather,['clear','rain','fog'],weatherAliases)??scene.weather;
    scene.music=normalizeEnum(scene.music,['tense','soft','none'],musicAliases)??scene.music;
    scene.transition=normalizeEnum(scene.transition,['cut','flash','fade'],{})??scene.transition;
    scene.beat=normalizeEnum(scene.beat,['hook','setup','escalation','reveal','ending'],beatAliases)??scene.beat;
    if(typeof scene.narration==='string')scene.narration=scene.narration.trim();
    if(typeof scene.subtitle==='string')scene.subtitle=scene.subtitle.trim();
    if(typeof scene.visual==='string')scene.visual=scene.visual.trim();
    if(Array.isArray(scene.actors))scene.actors=scene.actors.map((rawActor:unknown)=>{
      if(!rawActor||typeof rawActor!=='object')return rawActor;
      const actor:any={...(rawActor as Record<string,unknown>)};
      actor.id=normalizeEnum(actor.id,people,peopleAliases)??actor.id;
      actor.action=normalizeEnum(actor.action,actions,actionAliases)??actor.action;
      actor.expression=normalizeEnum(actor.expression,emotions,emotionAliases)??actor.expression;
      actor.x=clampNum(Number(actor.x),65,475);
      if(typeof actor.speed==='number')actor.speed=clampNum(actor.speed,.4,2.5);
      if(typeof actor.intensity==='number')actor.intensity=clampNum(actor.intensity,.2,1.5);
      if(typeof actor.seconds==='number')actor.seconds=clampNum(actor.seconds,.3,20);
      if(typeof actor.delay==='number')actor.delay=clampNum(actor.delay,0,15);
      return actor;
    });
    if(Array.isArray(scene.props))scene.props=scene.props.map((rawProp:unknown)=>{
      if(!rawProp||typeof rawProp!=='object')return rawProp;
      const prop:any={...(rawProp as Record<string,unknown>)};
      prop.id=normalizeEnum(prop.id,props,propAliases)??prop.id;
      prop.x=clampNum(Number(prop.x),45,495);
      prop.y=clampNum(Number(prop.y),165,670);
      if(typeof prop.label==='string')prop.label=prop.label.trim().slice(0,70);
      return prop;
    });
    if(Array.isArray(scene.sounds))scene.sounds=scene.sounds.map((s:unknown)=>normalizeEnum(s,sounds,soundAliases)??s);
    if(Array.isArray(scene.dialogue))scene.dialogue=scene.dialogue.map((rawLine:unknown)=>{
      if(!rawLine||typeof rawLine!=='object')return rawLine;
      const line:any={...(rawLine as Record<string,unknown>)};
      line.speaker=normalizeEnum(line.speaker,people,peopleAliases)??line.speaker;
      if(typeof line.text==='string')line.text=line.text.trim();
      return line;
    });
    return scene;
  });
  // Tách cảnh dài, rồi gộp nếu vượt 12 cảnh. Mã twist/manh mối được trỏ lại
  // sau cùng, theo mã cảnh mới (kể cả cảnh bị tách -a/-b hay bị gộp mất).
  let absorbed=new Map<string,string>();
  scenes=scenes.flatMap(splitLongScene);
  if(scenes.length>12){
    const merged=mergeScenes(scenes,12);
    scenes=merged.scenes;
    absorbed=merged.absorbed;
  }
  const sceneIds=new Set(scenes.map(s=>String(s.id)));
  const resolveSceneId=(oldId:string):string=>{
    if(sceneIds.has(oldId))return oldId;
    const mapped=idMap.get(oldId);
    if(mapped&&sceneIds.has(mapped))return mapped;
    if(mapped&&absorbed.has(mapped))return absorbed.get(mapped)!;
    if(absorbed.has(oldId))return absorbed.get(oldId)!;
    const firstPiece=scenes.find(s=>String(s.id).startsWith(oldId+'-')||(mapped&&String(s.id).startsWith(mapped+'-')));
    if(firstPiece)return String(firstPiece.id);
    return oldId;
  };
  if(Array.isArray(story.twists))story.twists=story.twists.map((rawTwist:unknown)=>{
    if(!rawTwist||typeof rawTwist!=='object')return rawTwist;
    const twist:any={...(rawTwist as Record<string,unknown>)};
    twist.scene=resolveSceneId(String(twist.scene??''));
    if(Array.isArray(twist.clueScenes))twist.clueScenes=twist.clueScenes.map((c:unknown)=>resolveSceneId(String(c)));
    for(const key of ['belief','truth','cause'])if(typeof twist[key]==='string')twist[key]=twist[key].trim();
    return twist;
  });
  story.scenes=scenes;
  return story;
}

export interface ImportWarning {code:string; message:string; scene?:number; field?:string; suggestion?:string}

export interface TextPart {
  text:string; location?:Scene['location']; shot?:Scene['shot']; move?:Scene['move'];
  props?:Scene['props'][number]['id'][]; sounds?:Scene['sounds']; music?:Scene['music'];
  beat?:Scene['beat']; visual?:string;
}

// Dòng chỉ dẫn trong kịch bản text/Markdown, ví dụ:
//   Góc máy: cận cảnh        Camera: pan        Đạo cụ: điện thoại, chìa khóa
//   Nhạc: căng thẳng         Âm thanh: mưa      Bối cảnh: nhà kho
//   (đạo diễn: nhân vật nhìn ra cửa sổ)
// Dòng trong ngoặc đơn mà không phải chỉ dẫn thì ghi vào `visual` của cảnh.
const directivePatterns:[RegExp,(value:string,part:TextPart,warnings:ImportWarning[],sceneIndex:number)=>void][]=[
  [/^(?:góc máy|camera|shot)\s*:\s*(.+)$/i,(v,p,w,i)=>{const s=resolveShot(v);if(s)p.shot=s;else w.push({code:'goc-may-khong-biet',message:`Cảnh ${i+1}: góc máy “${v}” không có trong danh sách, đã dùng góc mặc định.`,scene:i+1,field:'shot',suggestion:'Dùng một trong: establishing, wide, medium, close, extreme, over-shoulder, pov, insert, reaction, profile, low-angle, high-angle, dutch-angle.'});}],
  [/^(?:chuyển động|move)\s*:\s*(.+)$/i,(v,p,w,i)=>{const m=resolveMove(v);if(m)p.move=m;else w.push({code:'chuyen-dong-khong-biet',message:`Cảnh ${i+1}: chuyển động “${v}” không có trong danh sách, đã dùng chuyển động mặc định.`,scene:i+1,field:'move',suggestion:'Dùng một trong: hold, dolly-in, dolly-out, pan, tilt, track, shake, focus, dutch, reveal, slow-zoom.'});}],
  [/^(?:đạo cụ|props?|vật dụng)\s*:\s*(.+)$/i,(v,p,w,i)=>{
    const ids:string[]=[];
    for(const name of v.split(/[,;]/).map(s=>s.trim()).filter(Boolean)){
      const prop=resolveProp(name);
      if(prop)ids.push(prop);
      else w.push({code:'dao-cu-khong-biet',message:`Cảnh ${i+1}: đạo cụ “${name}” không có trong danh sách, đã bỏ qua đạo cụ này.`,scene:i+1,field:'props',suggestion:'Dùng một trong: phone, clock, door, key, box, letter, photo, camera, tv, computer, mirror, desk.'});
    }
    if(ids.length)p.props=ids as Scene['props'][number]['id'][];
  }],
  [/^(?:nhạc|music)\s*:\s*(.+)$/i,(v,p,w,i)=>{const m=resolveMusic(v);if(m)p.music=m;else w.push({code:'nhac-khong-biet',message:`Cảnh ${i+1}: nhạc “${v}” không hợp lệ, đã dùng nhạc mặc định.`,scene:i+1,field:'music',suggestion:'Dùng: tense, soft hoặc none.'});}],
  [/^(?:âm thanh|sound|sfx)\s*:\s*(.+)$/i,(v,p,w,i)=>{
    const ids:string[]=[];
    for(const name of v.split(/[,;]/).map(s=>s.trim()).filter(Boolean)){
      const s=resolveSound(name);
      if(s)ids.push(s);
      else w.push({code:'am-thanh-khong-biet',message:`Cảnh ${i+1}: âm thanh “${name}” không có trong danh sách, đã bỏ qua.`,scene:i+1,field:'sounds',suggestion:'Dùng một trong: step, door, knock, ping, rain, wind, heart, rise, impact, room, elevator, cut.'});
    }
    if(ids.length)p.sounds=ids as Scene['sounds'];
  }],
  [/^(?:bối cảnh|location)\s*:\s*(.+)$/i,(v,p,w,i)=>{const l=resolveLocation(v)??inferLocation(v,p.location??'hallway');p.location=l;}],
  [/^(?:nhịp|beat)\s*:\s*(.+)$/i,(v,p,w,i)=>{const b=resolveBeat(v);if(b)p.beat=b;else w.push({code:'nhip-khong-biet',message:`Cảnh ${i+1}: nhịp “${v}” không hợp lệ, đã dùng nhịp mặc định.`,scene:i+1,field:'beat',suggestion:'Dùng: hook, setup, escalation, reveal hoặc ending.'});}],
];

/** Tách một dòng thành chỉ dẫn (nếu có). Trả về true khi dòng là chỉ dẫn hoặc ghi chú đạo diễn. */
function parseDirectiveLine(line:string,part:TextPart,warnings:ImportWarning[],sceneIndex:number):boolean{
  const trimmed=line.trim();
  const inner=trimmed.startsWith('(')&&trimmed.endsWith(')')?trimmed.slice(1,-1).trim():trimmed;
  const body=inner.replace(/^(?:đạo diễn|director)\s*:\s*/i,'');
  for(const [pattern,apply] of directivePatterns){
    const match=body.match(pattern);
    if(match){apply(match[1].trim(),part,warnings,sceneIndex);return true;}
  }
  if(trimmed.startsWith('(')&&trimmed.endsWith(')')){
    part.visual=((part.visual?part.visual+' ':'')+inner).slice(0,160);
    return true;
  }
  return false;
}

/** Bóc dòng chỉ dẫn / ghi chú đạo diễn khỏi các dòng của một cảnh, trả về các dòng còn lại (lời kể + thoại). */
export function applyTextLines(lines:string[],part:TextPart,warnings:ImportWarning[],sceneIndex:number):string[]{
  const kept:string[]=[];
  for(const line of lines){
    if(parseDirectiveLine(line,part,warnings,sceneIndex))continue;
    kept.push(line);
  }
  return kept;
}

/** Chia kịch bản text thành các phần (mỗi phần = một cảnh), bóc tiêu đề và dòng chỉ dẫn. */
export function parseTextParts(input:string):{parts:TextPart[];title:string;warnings:ImportWarning[]}{
  const warnings:ImportWarning[]=[];
  const blocks=input.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
  const possibleTitle=blocks[0]?.split('\n')[0]??'';
  const hasTitle=/^(?:tựa(?: phim)?|tiêu đề|title)\s*:/i.test(possibleTitle)||blocks.length>2&&blocks[0]===possibleTitle&&possibleTitle.length<75&&!/[.!?…]$/.test(possibleTitle);
  const first=hasTitle?possibleTitle.replace(/^(?:tựa(?: phim)?|tiêu đề|title)\s*:\s*/i,'').trim():'Phim nhập từ kịch bản';
  const locationTitle=hasTitle?blocks[0].slice(possibleTitle.length).trim():'';
  const body=hasTitle?[locationTitle,...blocks.slice(1)].filter(Boolean).join('\n\n'):input;
  let rawParts=body.split(/\n\s*\n|\n(?=(?:cảnh|scene)\s*\d)/iu).filter(Boolean);
  if(rawParts.length<2)rawParts=body.match(/[^.!?…]+(?:[.!?…]+|$)/gu)?.map(x=>x.trim()).filter(Boolean)??[body];
  if(rawParts.length<2){
    const words=body.split(/\s+/u);
    if(words.length<5)throw Error('Hãy nhập ít nhất hai cảnh hoặc một đoạn kể có từ năm từ.');
    const middle=Math.ceil(words.length/2);
    rawParts=[words.slice(0,middle).join(' '),words.slice(middle).join(' ')];
  }
  // Gộp từng cặp kề nhau ngắn nhất cho tới khi còn ≤12 phần, giữ nguyên nội dung.
  while(rawParts.length>12){
    let best=0,bestLen=Infinity;
    for(let i=0;i<rawParts.length-1;i++){
      const len=rawParts[i].length+rawParts[i+1].length;
      if(len<bestLen){bestLen=len;best=i;}
    }
    rawParts.splice(best,2,rawParts[best]+'\n\n'+rawParts[best+1]);
  }
  const scriptLength=rawParts.reduce((n,p)=>n+p.length,0);
  if(scriptLength>20000)throw Error('Kịch bản quá dài (trên 20.000 ký tự). Hãy chia thành từng tập ngắn.');
  const parts:TextPart[]=rawParts.map((raw,i)=>{
    const part:TextPart={text:''};
    const lines=raw.split(/\n/u).map(l=>l.trim()).filter(Boolean);
    const nonHeading:string[]=[];
    for(const line of lines){
      // Dòng tiêu đề cảnh ("Cảnh 1 — Bến xe", "# Cảnh 1") chỉ gợi ý bối cảnh, không phải lời kể.
      const heading=line.match(/^(?:#{1,3}\s+)?(?:cảnh|scene)\s*\d+\s*(?:[-—:]\s*(.+))?$/i);
      if(heading){
        if(heading[1])part.location=inferLocation(heading[1],part.location??'hallway');
        continue;
      }
      nonHeading.push(line);
    }
    part.text=applyTextLines(nonHeading,part,warnings,i).join('\n');
    return part;
  });
  return {parts,title:first,warnings};
}

/** Dựng Story từ các phần text đã tách. Dùng chung cho TXT, Markdown và DOCX. */
export function buildStoryFromParts(parts:TextPart[],request:Request,title:string):{story:Story;warnings:ImportWarning[]}{
  const warnings:ImportWarning[]=[];
  const body=parts.map(p=>p.text).join('\n\n');
  const castNames=new Map<string,Scene['actors'][number]['id']>();
  let current:Scene['location']='hallway';
  const scenes=parts.map((p,i)=>{
    current=p.location??inferLocation(p.text,current);
    const dialogue:Scene['dialogue']=[];
    const paragraphs=p.text.split(/\n/u).filter(line=>!/^\s*(?:cảnh|scene)\s*\d/i.test(line));
    const narration=paragraphs.flatMap(line=>{
      const match=line.match(/^\s*([\p{L}][\p{L} ]{0,20}):\s*(.+)$/u);
      if(!match||dialogue.length>=3||match[2].length>260)return [line.trim()];
      const label=match[1].toLowerCase();
      if(/^(?:lời kể|kể chuyện|narrator)$/.test(label))return [match[2]];
      if(!castNames.has(label))castNames.set(label,people[castNames.size%people.length]);
      dialogue.push({speaker:castNames.get(label)!,text:match[2]});
      return [];
    }).filter(Boolean).join(' ');
    const action=/điện thoại|tin nhắn|phone|message/i.test(p.text)?'read-message':/chạy|run/i.test(p.text)?'run':/mở cửa|open.*door/i.test(p.text)?'open-door':i%2===0?'walk':'look-right';
    const ids=[...new Set(dialogue.map(x=>x.speaker))];
    const actorIds=ids.length?ids:['student' as const];
    const props=p.props? p.props.map((id)=>({id,x:365,y:485} as Scene['props'][number])) :
      action==='read-message'?[{id:'phone',x:365,y:485}]:action==='open-door'?[{id:'door',x:365,y:490}]:[];
    const beat=p.beat??(i===0?'hook':i===parts.length-1?'ending':'escalation');
    // Góc máy mặc định do đạo diễn gợi ý theo dữ liệu cảnh (thay chu kỳ
    // close/wide/medium cũ — lặp cùng một kiểu zoom cho mọi cảnh). Chỉ dẫn
    // "Góc máy:"/"Chuyển động:" trong kịch bản vẫn thắng.
    const baseScene={id:'scene-'+(i+1),seconds:Math.max(2,Math.min(17,request.seconds/parts.length)),location:current,
      actors:actorIds.map((id,k)=>({id,x:actorIds.length===1?251:154+k*110,expression:i===0?'surprised':'tense',action:ids.length?'talk':action})),
      props,beat,dialogue,narration} as Scene;
    const suggestion=suggestShot(baseScene,{index:i,isTwistScene:false,isClueScene:false});
    return {...baseScene,
      shot:p.shot??suggestion.shot,
      move:p.move??suggestion.move,
      narration,dialogue,
      sounds:p.sounds??(action==='read-message'?['ping']:action==='open-door'?['door']:i%2===0?['step']:[]),
      music:p.music,
      visual:p.visual??''
    };
  });
  // Lời kể quá dài không còn bị lỗi nữa: tách thành nhiều cảnh, gộp lại nếu vượt 12 cảnh.
  let finalScenes=scenes.flatMap(s=>splitLongScene(s as unknown as Record<string,unknown>)) as unknown as Scene[];
  if(finalScenes.length>12)finalScenes=mergeScenes(finalScenes as unknown as Record<string,unknown>[],12).scenes as unknown as Scene[];
  finalScenes[0].beat='hook';
  finalScenes[finalScenes.length-1].beat='ending';
  for(let i=1;i<finalScenes.length-1;i++)if(finalScenes[i].beat==='hook'||finalScenes[i].beat==='ending')finalScenes[i].beat='escalation';
  try{
    const story=validateStory({title,language:request.language,genre:request.genre,style:request.style,voice:request.voice,
      subtitleStyle:request.subtitleStyle,premise:body.trim().slice(0,280),scenes:finalScenes});
    return {story,warnings};
  }catch(error){throw Error(explainImportError(error,{scenes:finalScenes}));}
}

export function importStory(request:Request, override=false):Story{
  let input=request.script.trim();
  if(!input)throw Error('Hãy dán kịch bản, lời thoại hoặc JSON.');
  const jsonText=extractJsonText(input);
  if(jsonText){
    let parsed:unknown;
    try{parsed=JSON.parse(jsonText);}
    catch(error){throw Error(explainImportError(error));}
    const normalized=normalizeImported(parsed,request);
    try{
      return validateStory(override?{...(normalized as Record<string,unknown>),voice:request.voice,subtitleStyle:request.subtitleStyle}:normalized);
    }catch(error){throw Error(explainImportError(error,normalized));}
  }
  const {parts,title}=parseTextParts(input);
  return buildStoryFromParts(parts,request,title).story;
}
