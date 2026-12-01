
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {spawn} from 'node:child_process';
import type {Story,Actor} from './schema.ts';
import {castLibrary} from './assets.ts';
import {localVoiceId,localVoiceInstalled,localVoiceNotice,speakLocal} from './piper-local.ts';
import {edgeNotice,edgeProvider} from './edge-tts.ts';
import type {Scene} from './schema.ts';
// @ts-expect-error The upstream Emscripten entry point has no declarations.
import ESpeakNg from 'espeak-ng';

const require=createRequire(import.meta.url);
const wasmBinary=readFileSync(join(dirname(require.resolve('espeak-ng')),'espeak-ng.wasm'));
export const sampleRate=22050;
export const voiceNotice={name:'eSpeak NG',license:'GPL-3.0-or-later (phần mềm tổng hợp)',source:'https://github.com/espeak-ng/espeak-ng',type:'giọng tổng hợp offline'};
const settings={narrator:{pitch:43,speed:182},bright:{pitch:60,speed:184},low:{pitch:32,speed:173}};
type Voice = keyof typeof settings;
type Beat=Scene['beat'];
const beatPace:Record<Beat,number>={hook:.95,setup:1,escalation:.94,reveal:1.06,ending:1.10};
function delivery(voice:Voice,beat:Beat){
  const profile=voice==='low'?1.05:voice==='bright'?.93:1;
  return {pace:beatPace[beat]*profile,variation:beat==='reveal'||beat==='ending'?.76:.68};
}
export function decodeWav(wav:Buffer):Float32Array {
  if(wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE') throw Error('Cần tệp WAV PCM.');
  let rate=0,channels=0,bit=0,format=0,data:Buffer|undefined;
  for(let i=12;i+8<=wav.length;){
    const n=wav.readUInt32LE(i+4), tag=wav.toString('ascii',i,i+4), start=i+8;
    if(start+n>wav.length) throw Error('Tệp WAV bị cắt.');
    if(tag==='fmt '&&n>=16){format=wav.readUInt16LE(start); channels=wav.readUInt16LE(start+2); rate=wav.readUInt32LE(start+4); bit=wav.readUInt16LE(start+14);}
    if(tag==='data') data=wav.subarray(start,start+n);
    i=start+n+(n%2);
  }
  if(!data||format!==1||bit!==16||channels<1||channels>2||rate<8000||rate>96000) throw Error('Cần WAV PCM 16-bit, mono hoặc stereo, 8–96 kHz.');
  const srcLength=Math.floor(data.length/(channels*2));
  if(!srcLength||srcLength/rate>35) throw Error('Mỗi cảnh cần WAV có âm thanh dài tối đa 35 giây.');
  const result=new Float32Array(Math.floor(srcLength*sampleRate/rate));
  const at=(i:number)=>channels===1?data!.readInt16LE(i*2)/32768:(data!.readInt16LE(i*4)+data!.readInt16LE(i*4+2))/65536;
  for(let i=0;i<result.length;i++){
    const p=i*rate/sampleRate,s=Math.floor(p),f=p-s;
    result[i]=at(s)*(1-f)+at(Math.min(srcLength-1,s+1))*f;
  }
  return result;
}
export function encodeWav(samples:Float32Array) {
  const wav=Buffer.alloc(44+samples.length*2);
  wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(sampleRate,24);wav.writeUInt32LE(sampleRate*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
  wav.write('data',36);wav.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++) wav.writeInt16LE(Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),44+i*2);
  return wav;
}

export type VoiceProvider = {
  id:string;
  available:(language:Story['language'])=>boolean;
  speak:(text:string,language:Story['language'],voice:Voice,beat?:Beat,edgeVoice?:string)=>Promise<Buffer>;
};
export const espeak:VoiceProvider={
  id:'espeak-ng-1.0.2',
  available:()=>true,
  async speak(text,language,voice){
    const {pitch,speed}=settings[voice];
    const instance=await ESpeakNg({wasmBinary,printErr:()=>{},arguments:['-w','voice.wav','-b','1','-v',language==='vi'?'vi':'en-us','-p',String(pitch),'-s',String(speed),'--',text]});
    return Buffer.from(instance.FS.readFile('voice.wav'));
  }
};

const piperExe=process.env.TWIST_PIPER_EXE;
const piperModel=process.env.TWIST_PIPER_VI_MODEL;
const piper:VoiceProvider={
  id:'piper:'+piperModel,
  available:language=>language==='vi'&&Boolean(piperExe&&piperModel),
  speak(text,language,voice,beat='setup'){
    return new Promise((resolve,reject)=>{
      const {pace,variation}=delivery(voice,beat);
      const proc=spawn(piperExe!,['--model',piperModel!,'--length-scale',String(pace),'--noise-w-scale',String(variation),'--output-raw'],
        {windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:60000});
      const chunks:Buffer[]=[]; let error='';
      proc.stdout.on('data',c=>chunks.push(c));
      proc.stderr.on('data',c=>{error=(error+String(c)).slice(-1000);});
      proc.once('error',reject);proc.stdin.on('error',reject);
      proc.once('close',async code=>{
        if(code!==0)return reject(Error('Piper không tạo được giọng: '+error));
        try {
          const config=JSON.parse(await readFile(piperModel!+'.json','utf8'));
          const raw=Buffer.concat(chunks), wav=encodeWav(new Float32Array(raw.length/2));
          raw.copy(wav,44);
          wav.writeUInt32LE(config.audio.sample_rate,24);
          wav.writeUInt32LE(config.audio.sample_rate*2,28);
          resolve(wav);
        } catch(error){reject(error);}
      });
      proc.stdin.end(text.replace(/\n/g,' ')+'\n');
    });
  }
};
const bundledPiper:VoiceProvider={
  id:localVoiceId,
  available:language=>language==='vi'&&localVoiceInstalled(),
  speak(text,language,voice,beat='setup'){
    const {pace,variation}=delivery(voice,beat);
    return speakLocal(text,pace,variation);
  }
};
/** Giọng Việt mặc định là Edge TTS (cần mạng). TWIST_VOICE_PROVIDER=edge/piper/espeak để ép giọng; TWIST_EDGE_DISABLED=1 bỏ qua Edge. */
export const getProvider=(language:Story['language'])=>{
  if(language!=='vi')return espeak;
  const forced=process.env.TWIST_VOICE_PROVIDER?.trim().toLowerCase();
  const edgeOn=process.env.TWIST_EDGE_DISABLED!=='1';
  if(forced==='espeak')return espeak;
  if(forced==='piper')return piper.available(language)?piper:bundledPiper.available(language)?bundledPiper:espeak;
  if(forced==='edge')return edgeOn?edgeProvider:piper.available(language)?piper:bundledPiper.available(language)?bundledPiper:espeak;
  if(edgeOn)return edgeProvider;
  return piper.available(language)?piper:bundledPiper.available(language)?bundledPiper:espeak;
};
export const piperNotice={name:'Piper, model do người vận hành cấu hình',license:'Xem thẻ giấy phép của model đã cài. Gợi ý VAIS-1000, CC BY 4.0 cho bộ dữ liệu.',source:'https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md'};
export function speechNotice(id?:string){
  if(id?.startsWith('edge:'))return edgeNotice;
  if(id?.startsWith('piper:vais1000-medium-'))return localVoiceNotice;
  return id?.startsWith('piper:')?piperNotice:voiceNotice;
}
// Edge vừa lỗi mạng thì bỏ qua Edge trong 10 phút, để các câu sau đi thẳng sang giọng dự phòng thay vì chờ hết timeout từng câu.
let edgeFailedAt=0;
const edgeUnavailable=()=>Date.now()-edgeFailedAt<10*60*1000;
/**
 * Đọc một câu. edgeVoice (tùy chọn, Phase F): giọng Edge riêng của nhân vật
 * trong Character Bible — chỉ có tác dụng khi provider là Edge; Piper/eSpeak
 * vẫn dùng hồ sơ giọng (pitch/speed) như trước. Cache WAV đổi theo giọng.
 */
export async function speech(cache:string, text:string, story:Story,speaker?:Actor['id'],beat:Beat='setup',provider=getProvider(story.language),edgeVoice?:string) {
  const voice=speaker?castLibrary[speaker].voice:story.voice;
  const fallbacks:VoiceProvider[]=[bundledPiper.available(story.language)?bundledPiper:piper.available(story.language)?piper:espeak,espeak];
  const candidates=provider.id.startsWith('edge:')
    ?[provider,...fallbacks.filter((candidate,index,self)=>self.findIndex(other=>other.id===candidate.id)===index)]
    :[provider];
  let firstError:Error|undefined;
  for(const candidate of candidates){
    if(candidate.id.startsWith('edge:')&&edgeUnavailable())continue;
    const key=createHash('sha256').update(JSON.stringify([candidate.id,story.language,voice,beat,text,edgeVoice??''])).digest('hex');
    const file=join(cache,key+'.wav');
    try{return decodeWav(await readFile(file));}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    try{
      const buffer=await candidate.speak(text,story.language,voice,beat,edgeVoice);
      const audio=decodeWav(buffer);
      if(!audio.some(value=>Math.abs(value)>.015)) throw Error('Bộ lồng tiếng trả về âm thanh rỗng.');
      await mkdir(cache,{recursive:true});
      await writeFile(file,buffer);
      return audio;
    }catch(error){
      const failure=error instanceof Error?error:Error(String(error));
      if(!firstError)firstError=failure;
      if(candidate.id.startsWith('edge:'))edgeFailedAt=Date.now();
    }
  }
  if(firstError&&candidates.length>1){
    throw Error('Edge TTS không đọc được, kiểm tra mạng rồi thử lại. Lỗi Edge: '+firstError.message+' Giọng dự phòng cũng lỗi.');
  }
  throw firstError??Error('Bộ lồng tiếng không tạo được âm thanh.');
}
