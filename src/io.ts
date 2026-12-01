
import {writeFile,readFile,mkdir,rename,rm} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const dataDir=process.env.TWIST_DATA_DIR?resolve(process.env.TWIST_DATA_DIR):resolve(root,'data');
export const defaultOutput=process.env.TWIST_OUTPUT_DIR?resolve(process.env.TWIST_OUTPUT_DIR):resolve(root,'outputs');

/**
 * Cổng Studio dùng chung cho server + URL nội bộ (font phụ đề, asset video).
 * Host cloud (Railway/Render/Fly.io) cấp PORT — ưu tiên PORT, rồi TWIST_PORT,
 * rồi mặc định 4177. Giá trị sai thì về 4177; server.ts kiểm tra chặt lúc
 * khởi động nên giá trị sai sẽ báo lỗi thay vì lặng lẽ chạy sai cổng.
 */
export function studioPort():number{
  const raw=process.env.PORT??process.env.TWIST_PORT;
  if(raw===undefined||raw.trim()==='')return 4177;
  const value=Number(raw);
  return Number.isInteger(value)&&value>=1&&value<=65535?value:4177;
}

/** Chế độ cloud: host đã cấp PORT (Railway/Render/Fly.io đều làm vậy). */
export function cloudMode():boolean{
  return process.env.PORT!==undefined&&process.env.PORT.trim()!=='';
}

/**
 * Địa chỉ bind: local mặc định loopback (giữ nguyên hành vi PC + AGENTS.md);
 * cloud thì 0.0.0.0 để host kiểm tra sống và proxy được vào container.
 * TWIST_HOST ghi đè cả hai khi cần.
 */
export function studioHost():string{
  const raw=process.env.TWIST_HOST?.trim();
  if(raw)return raw;
  return cloudMode()?'0.0.0.0':'127.0.0.1';
}

/** URL nội bộ mà trình duyệt headless (cùng máy/container) dùng để tải font/asset khi dựng. */
export function studioUrl():string{
  return 'http://127.0.0.1:'+studioPort();
}
export async function saveJson(path:string,data:unknown){
  await mkdir(dirname(path),{recursive:true});
  const tmp=path+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(tmp,JSON.stringify(data,null,2)+'\n','utf8');
    await rename(tmp,path);
  } finally {await rm(tmp,{force:true});}
}
export async function loadJson<T>(path:string,fallback?:T):Promise<T> {
  try{return JSON.parse(await readFile(path,'utf8')) as T;}
  catch(error){if(fallback!==undefined&&(error as NodeJS.ErrnoException).code==='ENOENT')return fallback;throw error;}
}
