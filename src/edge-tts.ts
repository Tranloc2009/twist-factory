import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import WebSocket from 'ws';
import {HttpsProxyAgent} from 'https-proxy-agent';
import {root} from './io.ts';
import type {Scene} from './schema.ts';
import type {VoiceProvider} from './voice.ts';

/**
 * Token client công khai của Edge Read Aloud (không phải khóa riêng, không theo người dùng).
 * Ghi chú: token này có 32 ký tự hex, kết thúc bằng F4.
 */
export const trustedClientToken='6A5AA1D4EAFF4E9FB37E23D68491D6F4';
/**
 * Microsoft yêu cầu thêm Sec-MS-GEC mới cho bắt tay (không có là 401/403):
 * SHA-256 hex hoa của (Windows filetime làm tròn xuống cửa sổ 5 phút + token).
 * Sec-MS-GEC-Version có mức sàn Microsoft nâng dần (dưới 1-133 hiện bị từ chối);
 * nếu mọi bắt tay bỗng lỗi 401/403 thì nâng phiên bản này lên bản Edge mới và kiểm tra đồng hồ máy.
 */
export const secMsGecVersion='1-143.0.3650.75';
/** Bắt tay bị từ chối nếu User-Agent không có Edg/. */
export const edgeUserAgent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';

/** Token Sec-MS-GEC cho một thời điểm (mặc định là bây giờ). */
export function secMsGecToken(nowMs:number=Date.now()):string{
  const ticks=Math.floor((nowMs/1000+11_644_473_600)*10_000_000);
  const floored=ticks-(ticks%3_000_000_000);
  return createHash('sha256').update(`${floored}${trustedClientToken}`).digest('hex').toUpperCase();
}

function edgeWsUrl():string{
  // Microsoft đã chuyển endpoint đọc (từ 2026-10, bắt tay vào speech.platform.bing.com trả 403):
  // wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1, xác thực bằng
  // Ocp-Apim-Subscription-Key = cùng token client công khai. Sec-MS-GEC, phiên bản và
  // ConnectionId vẫn được chấp nhận như tham số truy vấn.
  return 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1'
    +`?Ocp-Apim-Subscription-Key=${trustedClientToken}&Sec-MS-GEC=${secMsGecToken()}&Sec-MS-GEC-Version=${secMsGecVersion}&ConnectionId=${randomUUID().replace(/-/g,'')}`;
}

/** Máy sau proxy HTTP (biến HTTPS_PROXY) thì WebSocket phải đi qua proxy, nếu không sẽ không nối được Edge. */
function proxyAgent(){
  const proxy=process.env.HTTPS_PROXY||process.env.https_proxy;
  return proxy?new HttpsProxyAgent(proxy):undefined;
}

export type EdgeVoiceProfile='narrator'|'bright'|'low';
type Beat=Scene['beat'];

const endpoint=()=>edgeWsUrl();
const neuralPattern=/^vi-VN-[A-Za-z]+Neural$/;

/** Giọng mặc định theo hồ sơ giọng của Studio. */
export const edgeVoices:Record<EdgeVoiceProfile,string>={
  narrator:'vi-VN-NamMinhNeural',
  bright:'vi-VN-HoaiMyNeural',
  low:'vi-VN-NamMinhNeural'
};
const envVoiceKey:Record<EdgeVoiceProfile,string>={
  narrator:'TWIST_EDGE_VOICE_NARRATOR',
  bright:'TWIST_EDGE_VOICE_BRIGHT',
  low:'TWIST_EDGE_VOICE_LOW'
};

/** Đọc giọng Edge cho một hồ sơ, ưu tiên TWIST_EDGE_VOICE rồi biến riêng từng hồ sơ. */
export function edgeVoiceFor(profile:EdgeVoiceProfile):string{
  const voice=(process.env.TWIST_EDGE_VOICE?.trim()||process.env[envVoiceKey[profile]]?.trim()||edgeVoices[profile]);
  if(!neuralPattern.test(voice))throw Error('Giọng Edge không hợp lệ: '+voice+'. Chỉ dùng giọng Neural tiếng Việt, ví dụ vi-VN-NamMinhNeural.');
  return voice;
}

/** Id provider gồm tên các giọng đang dùng, để cache WAV đổi theo giọng. */
export function edgeProviderId():string{
  const voices=[...new Set((['narrator','bright','low'] as const).map(profile=>edgeVoiceFor(profile)))];
  return 'edge:'+voices.join('+');
}

export const edgeNotice={
  name:'Microsoft Edge TTS · Giọng Neural tiếng Việt (NamMinh / HoaiMy)',
  license:'Giọng Neural của Microsoft Edge, dùng qua dịch vụ Read Aloud, cần mạng',
  source:'https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1'
};

function escapeXml(text:string){
  return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}

const beatRate:Record<Beat,number>={hook:-5,setup:0,escalation:-3,reveal:-8,ending:-10};
const profilePitch:Record<EdgeVoiceProfile,number>={narrator:0,bright:2,low:-4};

/** Dựng SSML cho Edge: đọc chậm dần ở cảnh tiết lộ/kết, giọng trầm thấp hơn, giọng sáng cao hơn. */
export function buildSsml(text:string,voice:string,beat:Beat='setup',profile:EdgeVoiceProfile='narrator'):string{
  if(!neuralPattern.test(voice))throw Error('Giọng Edge không hợp lệ: '+voice+'. Chỉ dùng giọng Neural tiếng Việt, ví dụ vi-VN-NamMinhNeural.');
  const rate=beatRate[beat];
  const pitch=profilePitch[profile];
  const prosody=pitch===0?`rate="${rate}%"`:`rate="${rate}%" pitch="${pitch>0?'+':''}${pitch}Hz"`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="${voice}"><prosody ${prosody}>${escapeXml(text)}</prosody></voice></speak>`;
}

function ffmpegPath():string{
  if(process.env.TWIST_FFMPEG)return process.env.TWIST_FFMPEG;
  const platform=process.platform==='win32'?'win32-x64-msvc':process.platform+'-'+process.arch+'-gnu';
  const bundled=join(root,'node_modules','@remotion','compositor-'+platform,'ffmpeg'+(process.platform==='win32'?'.exe':''));
  return existsSync(bundled)?bundled:'ffmpeg';
}

/** Gọi Edge Read Aloud qua WebSocket, trả về MP3 thô. Hết 30 giây thì lỗi rõ bằng tiếng Việt. */
function requestEdgeMp3(ssml:string):Promise<Buffer>{
  return new Promise((resolve,reject)=>{
    const requestId=randomUUID();
    const chunks:Buffer[]=[];
    let done=false;
    const fail=(error:Error)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      try{socket.terminate();}catch{}
      reject(error);
    };
    const socket=new WebSocket(endpoint(),{agent:proxyAgent(),headers:{
      Origin:'chrome://newtab',
      'User-Agent':edgeUserAgent,
      Pragma:'no-cache','Cache-Control':'no-cache'
    }});
    const timer=setTimeout(()=>fail(Error('Edge TTS quá thời gian chờ (30 giây). Kiểm tra mạng rồi thử lại.')),30000);
    socket.once('unexpected-response',(_request,response)=>fail(Error('Edge TTS từ chối kết nối (HTTP '+response.statusCode+'). Có thể Microsoft vừa đổi cách xác thực giọng đọc; thử lại sau hoặc dùng giọng Piper.')));
    socket.once('error',()=>fail(Error('Không kết nối được Edge TTS. Kiểm tra mạng rồi thử lại.')));
    socket.once('open',()=>{
      const timestamp=new Date().toUTCString();
      const config=JSON.stringify({context:{synthesis:{audio:{metadataoptions:{sentenceBoundaryEnabled:'false',wordBoundaryEnabled:'false'},outputFormat:'audio-24khz-48kbitrate-mono-mp3'}}}});
      socket.send(`X-Timestamp:${timestamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\nX-RequestId:${requestId}\r\n\r\n${config}`);
      socket.send(`X-RequestId:${requestId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\nX-Timestamp:${timestamp}\r\n\r\n${ssml}`);
    });
    socket.on('message',(data:Buffer,isBinary:boolean)=>{
      const buffer=Buffer.isBuffer(data)?data:Buffer.from(data as unknown as string);
      let headers:string, body:Buffer;
      if(isBinary){
        // Khung nhị phân của endpoint mới: 2 byte đầu là độ dài header (big-endian),
        // rồi header text, rồi MP3 — không có dòng trống \r\n\r\n như khung text.
        if(buffer.length<2)return;
        const headerLength=buffer.readUInt16BE(0);
        headers=buffer.subarray(2,2+headerLength).toString('ascii');
        body=buffer.subarray(2+headerLength);
      }else{
        const separator=buffer.indexOf(Buffer.from('\r\n\r\n'));
        if(separator<0)return;
        headers=buffer.subarray(0,separator).toString('ascii');
        body=buffer.subarray(separator+4);
      }
      const path=headers.split('\r\n').find(line=>line.startsWith('Path:'))?.slice(5).trim();
      if(path==='audio'){
        if(body.length)chunks.push(body);
      }else if(path==='turn.end'){
        if(done)return;
        done=true;
        clearTimeout(timer);
        socket.close();
        if(!chunks.length)reject(Error('Edge TTS trả về âm thanh rỗng. Kiểm tra mạng rồi thử lại.'));
        else resolve(Buffer.concat(chunks));
      }else if(path==='response'){
        try{
          const parsed=JSON.parse(body.toString('utf8')) as {error?:unknown};
          if(parsed.error)fail(Error('Edge TTS báo lỗi. Kiểm tra mạng rồi thử lại.'));
        }catch{}
      }
    });
    socket.once('close',()=>{
      if(!done)fail(Error('Edge TTS ngắt kết nối giữa chừng. Kiểm tra mạng rồi thử lại.'));
    });
  });
}

/** Chuyển MP3 của Edge sang WAV PCM 16-bit mono 22050 Hz bằng FFmpeg. Ghi ra tệp tạm vì FFmpeg không vá được kích thước header WAV khi ghi ra pipe. */
async function mp3ToWav(mp3:Buffer):Promise<Buffer>{
  const dir=await mkdtemp(join(tmpdir(),'twist-edge-'));
  const out=join(dir,'voice.wav');
  try{
    const ffmpeg=ffmpegPath();
    await new Promise<void>((resolve,reject)=>{
      const proc=spawn(ffmpeg,['-hide_banner','-loglevel','error','-f','mp3','-i','pipe:0','-ac','1','-ar','22050','-f','wav',out],{windowsHide:true});
      let error='';
      proc.stderr.on('data',chunk=>{error=(error+String(chunk)).slice(-1000);});
      proc.once('error',()=>reject(Error('Edge TTS cần FFmpeg để chuyển âm thanh sang WAV. Kiểm tra FFmpeg trong thư mục Studio hoặc đặt TWIST_FFMPEG.')));
      proc.once('close',code=>{
        if(code!==0)reject(Error('Edge TTS cần FFmpeg để chuyển âm thanh sang WAV. '+error.trim()));
        else resolve();
      });
      proc.stdin.on('error',()=>{});
      proc.stdin.end(mp3);
    });
    return await readFile(out);
  }finally{
    await rm(dir,{recursive:true,force:true});
  }
}

/** Đọc một câu bằng giọng Edge, trả về WAV PCM 16-bit mono 22050 Hz. */
export async function synthesizeEdge(text:string,voice:string,beat:Beat='setup',profile:EdgeVoiceProfile='narrator'):Promise<Buffer>{
  const mp3=await requestEdgeMp3(buildSsml(text,voice,beat,profile));
  return mp3ToWav(mp3);
}

export const edgeProvider:VoiceProvider={
  get id(){return edgeProviderId();},
  available:()=>true,
  async speak(text,language,voice,beat='setup',edgeVoice){
    if(language!=='vi')throw Error('Edge TTS trong Studio chỉ hỗ trợ giọng tiếng Việt.');
    // Giọng riêng từng nhân vật (Phase F): ưu tiên giọng Edge trong
    // Character Bible, sai định dạng thì báo rõ thay vì lặng lẽ dùng giọng mặc định.
    const chosen=edgeVoice??edgeVoiceFor(voice);
    if(!/^vi-VN-[A-Za-z]+Neural$/.test(chosen))throw Error('Giọng Edge không hợp lệ: '+chosen+'. Chỉ dùng giọng Neural tiếng Việt, ví dụ vi-VN-NamMinhNeural.');
    return synthesizeEdge(text,chosen,beat,voice);
  }
};
