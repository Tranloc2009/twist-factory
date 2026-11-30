
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {dataDir} from './io.ts';
export const backgroundsDir=join(dataDir,'backgrounds');
export const maxBackgroundBytes=768*1024;
export function backgroundData(file:Buffer,mime:string){
  if(!file.length||file.length>maxBackgroundBytes)throw Error('Ảnh nền cần nhỏ hơn 768 KB.');
  if(mime==='image/png'){
    const magic=Buffer.from('89504e470d0a1a0a','hex');
    if(file.length<45||!file.subarray(0,8).equals(magic)||file.toString('ascii',12,16)!=='IHDR'||file.toString('ascii',file.length-8,file.length-4)!=='IEND')throw Error('Ảnh PNG không hợp lệ.');
    const w=file.readUInt32BE(16),h=file.readUInt32BE(20);
    if(w<1||h<1||w>4096||h>4096)throw Error('Mỗi chiều của PNG cần nằm trong 1–4096 pixel.');
  }else if(mime==='image/svg+xml'){
    const svg=file.toString('utf8').replace(/^\uFEFF/,'').trim();
    if(!/^(?:<\?xml[\s\S]*?\?>\s*)?<svg(?:\s|>)/i.test(svg)||!/<\/svg>\s*$/i.test(svg)||
      /<!|<\?xml-stylesheet|<(?:[\w.-]+:)?(?:script|style|foreignObject|iframe|image|a|video|audio|animate|set)\b|\bon[a-z]+\s*=/i.test(svg)||
      /url\(\s*['"]?[^#]/i.test(svg)||
      [...svg.matchAll(/\b(?:xlink:)?href\s*=\s*(["'])(.*?)\1/gi)].some(match=>!match[2].startsWith('#')))
      throw Error('SVG cần là một ảnh tĩnh, dùng hình vẽ, gradient và tham chiếu chứa trong cùng tệp.');
  }else throw Error('Chọn tệp PNG hoặc SVG.');
  return 'data:'+mime+';base64,'+file.toString('base64');
}
export async function storeBackground(file:Buffer,mime:string){
  const data=backgroundData(file,mime),id=randomUUID();
  await mkdir(backgroundsDir,{recursive:true});
  await writeFile(join(backgroundsDir,id+'.txt'),data,'utf8');
  return id;
}
export async function readBackground(id:string){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Mã ảnh nền không hợp lệ.');
  const data=await readFile(join(backgroundsDir,id+'.txt'),'utf8').catch(()=>{throw Error('Không tìm thấy ảnh nền. Hãy nhập lại ảnh.');});
  if(data.length>maxBackgroundBytes*1.34+100||!/^data:image\/(?:png|svg\+xml);base64,[a-zA-Z0-9+/=]+$/.test(data))throw Error('Ảnh nền đã lưu không hợp lệ.');
  return data;
}
