import {fps} from './schema.ts';
import type {Shot} from './schema.ts';

const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
const zoomByShot={establishing:.89,wide:1,medium:1.16,close:1.58,extreme:2.22,'over-shoulder':1.29,pov:1.39,
  insert:1.9,reaction:1.35,profile:1.25,'low-angle':1.2,'high-angle':1.2,'dutch-angle':1.16} as const;
// Giới hạn camera (đơn vị khung hình 540px): đủ rộng để không thay đổi hành
// vi của các phim mẫu hiện có, đủ hẹp để chặn trường hợp bệnh lý (neo vào
// đạo cụ ở mép + pan mạnh làm khung trôi khỏi sân khấu).
export const CAMERA_BOUNDS={x:200,y:150} as const;
/** Vùng UI TikTok trên sân khấu 540×960 — mặt và chữ quan trọng phải tránh. */
export const TIKTOK_SAFE_ZONES={
  topNav:{yMax:64,label:'thanh điều hướng trên'},
  rightToolbar:{xMin:466,yMin:380,yMax:720,label:'thanh tương tác phải'},
  bottomCaption:{yMin:812,label:'vùng caption + nhạc dưới'},
} as const;

/** Kẹp camera vào giới hạn an toàn (không ra khỏi khung sân khấu). */
export function clampCameraBounds(cam:{zoom:number;x:number;y:number;angle:number}){
  return {zoom:Math.max(.8,Math.min(2.6,cam.zoom)),x:Math.max(-CAMERA_BOUNDS.x,Math.min(CAMERA_BOUNDS.x,cam.x)),
    y:Math.max(-CAMERA_BOUNDS.y,Math.min(CAMERA_BOUNDS.y,cam.y)),angle:cam.angle};
}

/** Bán kính (đơn vị khung hình) dùng để giữ đạo cụ có chữ luôn lọt trong khung. */
export const propRadius:Record<string,number>={door:65,phone:58,tv:88,computer:88,letter:65,photo:65,clock:39,key:48,camera:40,box:55,mirror:43,desk:78};

/**
 * Tính zoom và độ dịch chuyển của camera cho một khung hình.
 * Logic y hệt bản cũ trong remotion.tsx, chỉ tách ra file thuần để test được:
 * góc cận (close/extreme) thu hẹp zoom sao cho đạo cụ có chữ và nhân vật
 * chính đều lọt trong khung, không bị cắt chữ ở hai mép.
 * subjectX (tùy chọn, Phase D): vị trí x hiện tại của nhân vật chính — tính
 * cả độ dịch khi đi/chạy (actorStageX) — để camera bám theo thay vì neo vào
 * vị trí tĩnh trong kịch bản. Không truyền thì giữ hành vi cũ.
 */
export function camera(shot:Shot, local:number, subjectX?:number) {
  const time=local/fps, r=clamp01(local/Math.max(1,shot.frames-1));
  const eased=.5-.5*Math.cos(r*Math.PI);
  const move=shot.move;
  const magnification=move==='dolly-in'?.13*eased:move==='slow-zoom'?.065*eased:
    move==='dolly-out'||move==='reveal'?.18*(1-eased):0;
  const anchor=shot.shot==='extreme'||shot.shot==='pov'||shot.shot==='insert'?shot.props[0]?.x:(subjectX??shot.actors[0]?.x);
  const x=(270-(anchor??270))*(shot.shot==='close'?.7:shot.shot==='extreme'||shot.shot==='insert'?.95:shot.shot==='reaction'||shot.shot==='profile'?.5:.24)
    +(move==='pan'?(eased-.5)*61:move==='track'?(eased-.5)*-38:move==='shake'?Math.sin(time*31)*5*(1-r):0);
  // Góc thấp nhìn lên (chủ thể dồn lên trên), góc cao nhìn xuống (ngược lại).
  const y=(shot.shot==='extreme'?-(shot.props[0]?.y??425)+425:0)
    +(shot.shot==='low-angle'?-35:shot.shot==='high-angle'?35:0)
    +(move==='tilt'?(eased-.5)*85:0);
  const feature=shot.props.find(prop=>prop.label);
  const principal=subjectX??shot.actors[0]?.x;
  let zoom=zoomByShot[shot.shot]+magnification, safeX=x;
  if(feature){
    const radius=propRadius[feature.id]??60;
    const prioritizeProp=shot.shot==='extreme'||shot.shot==='pov'||shot.shot==='insert';
    const min=prioritizeProp||principal===undefined?feature.x-radius:Math.min(feature.x-radius,principal-64);
    const max=prioritizeProp||principal===undefined?feature.x+radius:Math.max(feature.x+radius,principal+64);
    zoom=Math.min(zoom,474/(max-min));
    safeX=Math.max(33-270-(min-270)*zoom,Math.min(507-270-(max-270)*zoom,x));
  }
  return clampCameraBounds({zoom,x:safeX,y,angle:move==='dutch'||shot.shot==='dutch-angle'?-6:0});
}

/** Vị trí x trên màn hình (khung 540px) của một điểm x trong khung hình gốc. */
export function screenX(pointX:number, cam:ReturnType<typeof camera>):number{
  return 270+cam.x+(pointX-270)*cam.zoom;
}
/** Vị trí y trên màn hình (khung 960px) của một điểm y trong khung hình gốc. */
export function screenY(pointY:number, cam:ReturnType<typeof camera>):number{
  return 462+cam.y+(pointY-462)*cam.zoom;
}
/**
 * Cảnh báo khi nhân vật chính hoặc đạo cụ có chữ rơi vào vùng UI TikTok
 * (thanh điều hướng trên, thanh tương tác phải, vùng caption dưới).
 * Nhân vật đứng quanh y=560 trên sân khấu (theo actorPoseAt/lighting).
 */
export function safeZoneWarnings(shot:Shot, cam:ReturnType<typeof camera>):string[]{
  const warnings:string[]=[];
  const check=(label:string,x:number,y:number)=>{
    if(y<TIKTOK_SAFE_ZONES.topNav.yMax)warnings.push(label+' rơi vào '+TIKTOK_SAFE_ZONES.topNav.label+' — dời camera xuống hoặc đổi góc máy.');
    if(x>TIKTOK_SAFE_ZONES.rightToolbar.xMin&&y>TIKTOK_SAFE_ZONES.rightToolbar.yMin&&y<TIKTOK_SAFE_ZONES.rightToolbar.yMax)
      warnings.push(label+' rơi vào '+TIKTOK_SAFE_ZONES.rightToolbar.label+' — dời camera sang trái hoặc thu zoom.');
    if(y>TIKTOK_SAFE_ZONES.bottomCaption.yMin)warnings.push(label+' rơi vào '+TIKTOK_SAFE_ZONES.bottomCaption.label+' — dời camera lên hoặc thu zoom.');
  };
  if(shot.actors[0])check('Nhân vật chính ở cảnh '+shot.id,screenX(shot.actors[0].x,cam),screenY(560,cam));
  for(const prop of shot.props.filter(p=>p.label))check('Đạo cụ “'+(prop.label??prop.id)+'” ở cảnh '+shot.id,screenX(prop.x,cam),screenY(prop.y,cam));
  return warnings;
}
