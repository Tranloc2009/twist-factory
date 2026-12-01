
import {randomBytes} from 'node:crypto';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {availableParallelism,totalmem} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const data=join(root,'data');
const key=join(data,'launcher-token.txt');
const url='http://127.0.0.1:4177';
const action=process.argv[2];
const silent=process.argv.includes('--no-browser');
const identity=async()=>{
  try{
    const response=await fetch(url+'/api/identity',{signal:AbortSignal.timeout(1200)});
    return response.ok?await response.json():undefined;
  } catch {return undefined;}
};
const sameProject=info=>info?.project?.toLowerCase()===root.toLowerCase();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function openBrowser(){
  if(silent)return;
  const processHandle=spawn('explorer.exe',[url],{detached:true,windowsHide:true,stdio:'ignore'});
  processHandle.on('error',()=>console.log('Mở '+url+' trong trình duyệt.'));
  processHandle.unref();
}
async function main(){
  const current=await identity();
  if(current&&!sameProject(current))throw Error('Cổng 4177 đang có một bản Studio khác.');
  if(action==='stop'){
    if(!current){console.log('Studio đang tắt.');return;}
    const token=await readFile(key,'utf8').catch(()=>{throw Error('Phiên này được mở ngoài launcher. Hãy đóng từ nơi đã mở.');});
    const response=await fetch(url+'/api/shutdown',{method:'POST',headers:{'X-Studio-Launcher':token}});
    if(!response.ok)throw Error('Không xác thực được lệnh tắt.');
    for(let i=0;i<20&&await identity();i++)await sleep(250);
    console.log('Studio đã nhận lệnh tắt và lưu hàng đợi.');
    return;
  }
  if(action!=='start')throw Error('Chọn Start-Studio.cmd hoặc Stop-Studio.cmd.');
  if(current){openBrowser();return;}
  if(Number(process.versions.node.split('.')[0])<23||!existsSync(join(root,'dist','index.html'))||!existsSync(join(root,'node_modules','@remotion','renderer')))
    throw Error('Cần Node.js 24 và các gói đi kèm. Chạy Setup-Studio.cmd một lần.');
  await mkdir(data,{recursive:true});
  const token=randomBytes(32).toString('hex');
  await writeFile(key,token);
  const out=await open(join(data,'studio.log'),'w');
  const errPath=join(data,'studio-error.log');
  const err=await open(errPath,'w');
  // Heap Node cho máy 16GB (Phase J): mặc định 4096 MB, ghi đè bằng
  // TWIST_NODE_HEAP_MB (512–12288). Heap mặc định của Node thường chỉ ~2 GB,
  // dễ hết bộ nhớ khi storyboard lớn hoặc nhiều asset data URI.
  const heapMb=(()=>{const n=Number(process.env.TWIST_NODE_HEAP_MB);return Number.isFinite(n)?Math.max(512,Math.min(12288,Math.floor(n))):4096;})();
  console.log(`Twist Factory · ${availableParallelism()} luồng CPU · RAM ${Math.round(totalmem()/1024**3)} GB · heap Node ${heapMb} MB · dựng ${Math.max(2,Math.min(8,availableParallelism()))} khung song song (TWIST_CONCURRENCY để đổi)`);
  const child=spawn(process.execPath,['--max-old-space-size='+heapMb,'src/server.ts'],{cwd:root,detached:true,windowsHide:true,stdio:['ignore',out.fd,err.fd],
    env:{...process.env,TWIST_LAUNCHER_TOKEN:token}});
  let ended=false, failure;
  child.once('error',error=>{failure=error;ended=true;});
  child.once('exit',()=>{ended=true;});child.unref();
  await Promise.all([out.close(),err.close()]);
  for(let i=0;i<30&&!ended;i++){
    if(sameProject(await identity())){openBrowser();console.log('Studio đang chạy tại '+url);return;}
    await sleep(450);
  }
  const detail=await readFile(errPath,'utf8').catch(()=>'');
  throw failure??Error('Không thể mở Studio. '+detail.slice(-1600));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
