
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access,appendFile,mkdir,mkdtemp,rename,rm,statfs,writeFile} from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const scripts=dirname(fileURLToPath(import.meta.url));
const root=resolve(scripts,'..');
const directory=join(process.env.TWIST_DATA_DIR?resolve(process.env.TWIST_DATA_DIR):join(root,'data'),'voice');
const pack=join(directory,'piper-vais1000-v15');
const model='vi_VN-vais1000-medium.onnx';
const version='1.5.0';
const weights='https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium/';

function run(exe,args){
  return new Promise((resolve,reject)=>{
    const process=spawn(exe,args,{stdio:'inherit',windowsHide:true});
    process.once('error',reject);
    process.once('close',code=>code===0?resolve():reject(Error(exe+' thất bại ('+code+').')));
  });
}
async function download(url,path,sha256){
  await run('curl.exe',['-fLsS','--retry','2','--max-time','120',url,'-o',path]);
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(path))hash.update(chunk);
  if(hash.digest('hex')!==sha256)throw Error('Tệp tải xuống sai checksum: '+url);
}
async function setup(){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Gói này dành cho Windows 64-bit.');
  if(await access(join(pack,'ready.json')).then(()=>true,()=>false)){
    console.log('Giọng Piper tiếng Việt đã sẵn sàng.');
    return;
  }
  await mkdir(directory,{recursive:true});
  const disk=await statfs(directory,{bigint:true});
  if(disk.bavail*disk.bsize<450n*1024n*1024n)throw Error('Cần ít nhất 450 MB trống để cài giọng Việt.');
  const staging=await mkdtemp(join(directory,'.install-'));
  const runtime=join(staging,'runtime');
  await mkdir(runtime);
  const pythonZip=join(staging,'python.zip'), pipZip=join(staging,'pip.zip');
  console.log('Đang tải giọng tiếng Việt VAIS-1000 (tệp model 63 MB) và các thành phần chạy cục bộ.');
  await Promise.all([
    download('https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',pythonZip,
      '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'),
    download('https://files.pythonhosted.org/packages/44/3c/d717024885424591d5376220b5e836c2d5293ce2011523c9de23ff7bf068/pip-25.3-py3-none-any.whl',pipZip,
      '9655943313a94722b7774661c21049070f6bbb0a1516bf02f7c8d5d9201514cd'),
    download(weights+model+'?download=true',join(staging,model),
      '0567643f67b8329a46b3f0b549befc58e1e7e21ef558677768068d23a41d8471'),
    download(weights+model+'.json',join(staging,model+'.json'),
      '19240ab1eb13e5eb9c7dd00f9d1de5db08ff88d591c5008cbd24f1a25f51e13a')
  ]);
  await run('tar.exe',['-xf',pythonZip,'-C',runtime]);
  await run('tar.exe',['-xf',pipZip,'-C',runtime]);
  const python=join(runtime,'python.exe');
  await run(python,['-m','pip','--disable-pip-version-check','--no-input','install','--only-binary=:all:',
    '--index-url','https://pypi.org/simple','--target',join(runtime,'Lib','site-packages'),
    'piper-tts=='+version,'onnxruntime==1.23.2','numpy==2.2.6']);
  await appendFile(join(runtime,'python312._pth'),'\r\nLib/site-packages\r\n');
  console.log('Đang thử đọc một câu tiếng Việt.');
  const result=spawnSync(python,['-X','utf8','-u',join(scripts,'piper-worker.py'),join(staging,model)],{
    input:JSON.stringify({text:'Tin nhắn đến từ chính số của tôi.',pace:1,variation:.68})+'\n',
    encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024,windowsHide:true
  });
  if(result.status!==0)throw Error(result.stderr||String(result.error??'Piper không khởi động được.'));
  const output=JSON.parse(result.stdout);
  const wav=Buffer.from(output.wav??'','base64');
  if(wav.toString('ascii',0,4)!=='RIFF'||wav.length<10000||!wav.subarray(44).some(byte=>byte!==0))
    throw Error(output.error??'Piper không tạo được WAV có tín hiệu.');
  await writeFile(join(staging,'ready.json'),JSON.stringify({provider:'piper-tts '+version,model:'vais1000-medium',verified:true}));
  await Promise.all([rm(pythonZip),rm(pipZip)]);
  await rename(staging,pack);
  console.log('Đã cài giọng Piper tiếng Việt và đọc thử thành công. Mở lại Studio nếu đang chạy.');
}
setup().catch(error=>{console.error(error.message);process.exitCode=1;});
