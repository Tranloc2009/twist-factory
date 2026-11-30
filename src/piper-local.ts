
import {spawn} from 'node:child_process';
import type {ChildProcessWithoutNullStreams} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {dataDir,root} from './io.ts';

const pack=join(dataDir,'voice','piper-vais1000-v15');
export const localVoiceId='piper:vais1000-medium-1.5.0-directed-1';
export const localVoiceNotice={
  name:'Piper · VAIS-1000 tiếng Việt',
  engineLicense:'GPL-3.0-or-later (phần mềm Piper)',
  dataset:'VAIS-1000 Vietnamese Speech Synthesis Corpus',
  datasetLicense:'CC BY 4.0 theo thẻ model',
  source:'https://huggingface.co/rhasspy/piper-voices/blob/main/vi/vi_VN/vais1000/medium/MODEL_CARD',
  datasetSource:'https://ieee-dataport.org/documents/vais-1000-vietnamese-speech-synthesis-corpus',
  changes:'Đã thay nhịp đọc theo cảnh và trộn với nhạc, hiệu ứng của phim.'
};
const python=join(pack,'runtime','python.exe');
const weights=join(pack,'vi_VN-vais1000-medium.onnx');
export const localVoiceInstalled=()=>[python,weights,weights+'.json',join(pack,'ready.json')].every(existsSync);
type Reply={wav?:string;error?:string};
type Pending={resolve:(wav:Buffer)=>void;reject:(error:Error)=>void;timeout:NodeJS.Timeout};
type Worker={child:ChildProcessWithoutNullStreams;pending:Pending[];error:string;idle?:NodeJS.Timeout};
let worker:Worker|undefined;

function closeWorker(current:Worker,error?:Error) {
  if(worker===current)worker=undefined;
  clearTimeout(current.idle);
  for(const request of current.pending.splice(0)){
    clearTimeout(request.timeout);
    request.reject(error??Error('Bộ đọc tiếng Việt đã dừng.'));
  }
  if(error)current.child.kill();
  else current.child.stdin.end();
}

function openWorker() {
  const child=spawn(python,['-X','utf8','-u',join(root,'launch','piper-worker.py'),weights],
    {cwd:pack,windowsHide:true,env:{...process.env,OMP_NUM_THREADS:'2'}});
  const current:Worker={child,pending:[],error:''};
  child.stderr.on('data',chunk=>{current.error=(current.error+String(chunk)).slice(-1200);});
  const failed=(error:Error)=>closeWorker(current,error);
  child.on('error',failed);
  child.stdin.on('error',failed);
  child.on('close',code=>{
    if(worker===current)failed(Error('Piper dừng ('+code+'). '+current.error.trim()));
  });
  createInterface({input:child.stdout}).on('line',line=>{
    const request=current.pending.shift();
    if(!request)return;
    clearTimeout(request.timeout);
    try{
      const reply=JSON.parse(line) as Reply;
      if(!reply.wav)throw Error(reply.error??'Piper không trả WAV.');
      request.resolve(Buffer.from(reply.wav,'base64'));
    }catch(error){request.reject(error instanceof Error?error:Error(String(error)));}
    if(!current.pending.length)current.idle=setTimeout(()=>closeWorker(current),3500);
  });
  return current;
}

export async function speakLocal(text:string,pace:number,variation:number){
  const current=worker??=openWorker();
  clearTimeout(current.idle);
  return new Promise<Buffer>((resolve,reject)=>{
    const timeout=setTimeout(()=>closeWorker(current,Error('Piper mất quá lâu để đọc câu này.')),45000);
    current.pending.push({resolve,reject,timeout});
    current.child.stdin.write(JSON.stringify({text,pace,variation})+'\n','utf8');
  });
}
