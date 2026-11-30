
import {writeFile,readFile,mkdir,rename,rm} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const dataDir=process.env.TWIST_DATA_DIR?resolve(process.env.TWIST_DATA_DIR):resolve(root,'data');
export const defaultOutput=resolve(root,'outputs');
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
