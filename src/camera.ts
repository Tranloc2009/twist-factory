import {fps} from './schema.ts';
import type {Shot} from './schema.ts';

const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
const zoomByShot={establishing:.89,wide:1,medium:1.16,close:1.58,extreme:2.22,'over-shoulder':1.29,pov:1.39} as const;

/** Bán kính (đơn vị khung hình) dùng để giữ đạo cụ có chữ luôn lọt trong khung. */
export const propRadius:Record<string,number>={door:65,phone:58,tv:88,computer:88,letter:65,photo:65,clock:39,key:48,camera:40,box:55,mirror:43,desk:78};

/**
 * Tính zoom và độ dịch chuyển của camera cho một khung hình.
 * Logic y hệt bản cũ trong remotion.tsx, chỉ tách ra file thuần để test được:
 * góc cận (close/extreme) thu hẹp zoom sao cho đạo cụ có chữ và nhân vật
 * chính đều lọt trong khung, không bị cắt chữ ở hai mép.
 */
export function camera(shot:Shot, local:number) {
  const time=local/fps, r=clamp01(local/Math.max(1,shot.frames-1));
  const eased=.5-.5*Math.cos(r*Math.PI);
  const move=shot.move;
  const magnification=move==='dolly-in'?.13*eased:move==='slow-zoom'?.065*eased:
    move==='dolly-out'||move==='reveal'?.18*(1-eased):0;
  const anchor=shot.shot==='extreme'||shot.shot==='pov'?shot.props[0]?.x:shot.actors[0]?.x;
  const x=(270-(anchor??270))*(shot.shot==='close'?.7:shot.shot==='extreme'?.95:.24)
    +(move==='pan'?(eased-.5)*61:move==='track'?(eased-.5)*-38:move==='shake'?Math.sin(time*31)*5*(1-r):0);
  const y=shot.shot==='extreme'?-(shot.props[0]?.y??425)+425:move==='tilt'?(eased-.5)*85:0;
  const feature=shot.props.find(prop=>prop.label);
  const principal=shot.actors[0]?.x;
  let zoom=zoomByShot[shot.shot]+magnification, safeX=x;
  if(feature){
    const radius=propRadius[feature.id]??60;
    const prioritizeProp=shot.shot==='extreme'||shot.shot==='pov';
    const min=prioritizeProp||principal===undefined?feature.x-radius:Math.min(feature.x-radius,principal-64);
    const max=prioritizeProp||principal===undefined?feature.x+radius:Math.max(feature.x+radius,principal+64);
    zoom=Math.min(zoom,474/(max-min));
    safeX=Math.max(33-270-(min-270)*zoom,Math.min(507-270-(max-270)*zoom,x));
  }
  return {zoom,x:safeX,y,angle:move==='dutch'?-6:0};
}

/** Vị trí x trên màn hình (khung 540px) của một điểm x trong khung hình gốc. */
export function screenX(pointX:number, cam:ReturnType<typeof camera>):number{
  return 270+cam.x+(pointX-270)*cam.zoom;
}
