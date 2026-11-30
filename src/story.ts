
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir,saveJson,loadJson} from './io.ts';
import {storySchema,themes,styles,subtitleStyles,profiles,validateStory,people} from './schema.ts';
import type {Story,Scene} from './schema.ts';

export const requestSchema=z.object({
  mode:z.enum(['auto','prompt','import','sample']),
  idea:z.string().max(3000).default(''), script:z.string().max(65000).default(''),
  language:z.enum(['vi','en']).default('vi'), genre:z.enum(themes).default('Mystery'),
  style:z.enum(styles).default('cinematic'), seconds:z.union([z.literal(30),z.literal(45),z.literal(60)]).default(45),
  count:z.union([z.literal(1),z.literal(3),z.literal(5),z.literal(7)]).default(1),
  subtitleStyle:z.enum(subtitleStyles).default('cinematic'),voice:z.enum(profiles).default('narrator'),
  preview:z.boolean().default(false), source:z.enum(['tomorrow','station']).default('tomorrow'),
  background:z.uuid().optional(),
  audioImports:z.record(z.string().regex(/^[a-z0-9-]{1,25}$/),z.uuid()).default({})
});
export type Request=z.infer<typeof requestSchema>;
const endpoint='http://127.0.0.1:11434';
const schema=z.toJSONSchema(storySchema,{io:'input'});
export const promptTemplate='Viết một phim ngắn nguyên bản với lời kể tự nhiên. Trả về duy nhất một object JSON theo schema bên dưới. '+
  'Bắt đầu bằng hook dưới 3 giây, có mục tiêu và bí ẩn rõ ràng. Viết ít nhất hai cú twist liên quan nhân quả và chỉ ra các ID cảnh cài manh mối trước mỗi twist. '+
  'Không dùng giấc mơ để giải thích kết thúc. Chọn nhân vật nhất quán. Các cảnh đổi góc và chuyển động phù hợp. '+
  'Ở mỗi cảnh hãy viết lời kể, hành động thật và chi tiết nhìn thấy. Dùng x trong khoảng 100–430, props y khoảng 420–560. '+
  'Mỗi cảnh chỉ nên có một câu kể ngắn. Âm thanh, đạo cụ và camera chỉ dùng ID có trong schema.\n'+JSON.stringify(schema);

async function generate(model:string,body:Record<string,unknown>,signal?:AbortSignal){
  const response=await fetch(endpoint+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,stream:false,think:false,keep_alive:0,...body}),signal});
  if(!response.ok)throw Error('Ollama trả lỗi HTTP '+response.status+'. Hãy kiểm tra tên model và tài nguyên máy.');
  const json=await response.json() as {response?:string;error?:string};
  if(typeof json.response!=='string'||!json.response.trim())throw Error(json.error??'Ollama trả kết quả rỗng.');
  return json.response;
}
export async function checkOllama(model:string,probe=false){
  if(!model)return {ready:false,detail:'Chưa chọn model Ollama.',models:[] as string[]};
  try{
    const response=await fetch(endpoint+'/api/tags',{signal:AbortSignal.timeout(2500)});
    if(!response.ok)throw Error('Không đọc được danh sách model.');
    const data=await response.json() as {models?:{name:string}[]};
    const models=data.models?.map(m=>m.name)??[];
    const installed=models.includes(model)||models.includes(model+':latest');
    if(!installed)return {ready:false,detail:'Ollama đang chạy nhưng chưa có model này.',models};
    if(probe) await generate(model,{prompt:'Trả lời đúng một từ: OK',options:{num_predict:16,num_ctx:1024}},AbortSignal.timeout(90000));
    return {ready:true,detail:probe?'Model đã trả lời thử.':'Đã tìm thấy model trong Ollama.',models};
  }catch {return {ready:false,detail:probe?'Chưa gọi thành công model Ollama.':'Chưa kết nối được Ollama trên máy.',models:[] as string[]};}
}
export async function writeStory(request:Request, model:string,recent:string[],variation:string,signal:AbortSignal){
  const key=createHash('sha256').update(JSON.stringify([promptTemplate,request,model,recent,variation])).digest('hex');
  const cachePath=join(dataDir,'ai-cache',key+'.json');
  const cached=await loadJson<Story|null>(cachePath,null);
  if(cached)return validateStory(cached,true);
  const constraints={genre:request.genre,language:request.language,duration:request.seconds,style:request.style,
    idea:request.idea||'Tự nghĩ một ý tưởng mới.',recent,variation,wordBudget:Math.round(request.seconds*2.3)};
  let feedback='';
  for(let attempt=0;attempt<3;attempt++){
    signal.throwIfAborted();
    const content=await generate(model,{format:schema,
      prompt:promptTemplate+'\nYêu cầu tập phim: '+JSON.stringify(constraints)+
        '\nDùng '+(request.seconds===30?'4 đến 5':'6 đến 7')+' cảnh. Tổng thời lượng dự kiến trong vòng 3 giây so với mục tiêu.'+feedback,
      options:{temperature:attempt===0?.74:.45,num_ctx:8192,num_predict:3400}},
      AbortSignal.any([signal,AbortSignal.timeout(300000)]));
    try{
      const candidate=validateStory({...JSON.parse(content),language:request.language,genre:request.genre,style:request.style,
        voice:request.voice,subtitleStyle:request.subtitleStyle},true);
      const total=candidate.scenes.reduce((n,s)=>n+s.seconds,0);
      if(Math.abs(total-request.seconds)>5)throw Error('Tổng giây của các cảnh phải gần '+request.seconds+'.');
      if(!candidate.scenes[0].narration.trim()&&!candidate.scenes[0].dialogue.length)throw Error('Hook cần có nội dung kể hoặc thoại.');
      if(candidate.scenes.filter(s=>s.actors.length).length<Math.ceil(candidate.scenes.length/2))
        throw Error('Phần lớn cảnh cần có nhân vật và hành động.');
      if(recent.some(item=>item.toLocaleLowerCase().startsWith(candidate.title.toLocaleLowerCase()+' ·')))
        throw Error('Tên phim trùng một tập mới sản xuất.');
      await saveJson(cachePath,candidate);
      return candidate;
    }catch(error){
      feedback='\nSửa lỗi ở lần trước: '+String(error).slice(0,600);
    }
  }
  throw Error('Ollama chưa tạo được kịch bản hợp lệ sau ba lần. '+feedback);
}

export interface StoryProvider {
  check:typeof checkOllama;
  write:typeof writeStory;
}
export const ollamaProvider:StoryProvider={check:checkOllama,write:writeStory};
const inferLocation=(text:string, fallback:Scene['location']):Scene['location']=>{
  const t=text.toLowerCase();
  const names:[RegExp,Scene['location']][]=[[/bến xe|nhà ga|platform|train station/,'station'],[/cầu thang|stairs/,'stairs'],
    [/phòng giám sát|control room/,'security'],[/thang máy|elevator/,'elevator'],[/sân thượng|rooftop/,'rooftop'],
    [/trường|lớp học|school/,'school'],[/hành lang|hallway/,'hallway'],[/phòng ngủ|bedroom/,'bedroom'],
    [/văn phòng|office/,'office'],[/nhà kho|warehouse/,'warehouse'],[/đường phố|street/,'street'],[/căn hộ|apartment/,'apartment']];
  return names.find(([test])=>test.test(t))?.[1]??fallback;
};
export function importStory(request:Request, override=false):Story{
  let input=request.script.trim();
  if(!input)throw Error('Hãy dán kịch bản, lời thoại hoặc JSON.');
  input=input.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  if(input.startsWith('{')||input.startsWith('[')){
    const parsed=JSON.parse(input);
    return validateStory(override?{...parsed,voice:request.voice,subtitleStyle:request.subtitleStyle}:parsed);
  }
  const blocks=input.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
  const possibleTitle=blocks[0]?.split('\n')[0]??'';
  const hasTitle=/^(?:tựa(?: phim)?|tiêu đề|title)\s*:/i.test(possibleTitle)||blocks.length>2&&blocks[0]===possibleTitle&&possibleTitle.length<75&&!/[.!?…]$/.test(possibleTitle);
  const first=hasTitle?possibleTitle.replace(/^(?:tựa(?: phim)?|tiêu đề|title)\s*:\s*/i,'').trim():'Phim nhập từ kịch bản';
  const locationTitle=hasTitle?blocks[0].slice(possibleTitle.length).trim():'';
  const body=hasTitle?[locationTitle,...blocks.slice(1)].filter(Boolean).join('\n\n'):input;
  let parts=body.split(/\n\s*\n|\n(?=(?:cảnh|scene)\s*\d)/iu).filter(Boolean);
  if(parts.length<2)parts=body.match(/[^.!?…]+(?:[.!?…]+|$)/gu)?.map(x=>x.trim()).filter(Boolean)??[body];
  if(parts.length<2){
    const words=body.split(/\s+/u);
    if(words.length<5)throw Error('Hãy nhập ít nhất hai cảnh hoặc một đoạn kể có từ năm từ.');
    const middle=Math.ceil(words.length/2);
    parts=[words.slice(0,middle).join(' '),words.slice(middle).join(' ')];
  }
  if(parts.length>12){
    const group=Math.ceil(parts.length/10);
    parts=parts.filter((_,i)=>i%group===0).map((_,i)=>parts.slice(i*group,(i+1)*group).join(' '));
  }
  const scriptLength=parts.reduce((n,p)=>n+p.length,0);
  if(scriptLength>5100)throw Error('Kịch bản quá dài. Hãy chia thành từng tập ngắn.');
  const castNames=new Map<string,Scene['actors'][number]['id']>();
  let current:Scene['location']='hallway';
  const scenes=parts.map((p,i)=>{
    current=inferLocation(p,current);
    const dialogue:Scene['dialogue']=[];
    const paragraphs=p.split(/\n/u).filter(line=>!/^\s*(?:cảnh|scene)\s*\d/i.test(line));
    const narration=paragraphs.flatMap(line=>{
      const match=line.match(/^\s*([\p{L}][\p{L} ]{0,20}):\s*(.+)$/u);
      if(!match||dialogue.length>=3||match[2].length>260)return [line.trim()];
      const label=match[1].toLowerCase();
      if(/^(?:lời kể|kể chuyện|narrator)$/.test(label))return [match[2]];
      if(!castNames.has(label))castNames.set(label,people[castNames.size%people.length]);
      dialogue.push({speaker:castNames.get(label)!,text:match[2]});
      return [];
    }).filter(Boolean).join(' ');
    if(narration.length>440)throw Error('Cảnh '+(i+1)+' quá dài. Hãy tách bằng dòng trắng.');
    const action=/điện thoại|tin nhắn|phone|message/i.test(p)?'read-message':/chạy|run/i.test(p)?'run':/mở cửa|open.*door/i.test(p)?'open-door':i%2===0?'walk':'look-right';
    const ids=[...new Set(dialogue.map(x=>x.speaker))];
    const actorIds=ids.length?ids:['student' as const];
    return {id:'scene-'+(i+1),seconds:Math.max(2,Math.min(17,request.seconds/parts.length)),location:current,
      actors:actorIds.map((id,k)=>({id,x:actorIds.length===1?251:154+k*110,expression:i===0?'surprised':'tense',action:ids.length?'talk':action})),
      props:action==='read-message'?[{id:'phone',x:365,y:485}]:action==='open-door'?[{id:'door',x:365,y:490}]:[],
      shot:['close','wide','medium'][i%3],move:['dolly-in','track','pan','reveal'][i%4],
      narration,dialogue,beat:i===0?'hook':i===parts.length-1?'ending':'escalation',
      sounds:action==='read-message'?['ping']:action==='open-door'?['door']:i%2===0?['step']:[]
    };
  });
  return validateStory({title:first,language:request.language,genre:request.genre,style:request.style,voice:request.voice,
    subtitleStyle:request.subtitleStyle,premise:body.trim().slice(0,280),scenes});
}
