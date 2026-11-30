
import {validateStory} from './schema.ts';
import type {Actor,Scene} from './schema.ts';
const cast = (id:Actor['id'],action:Actor['action'],expression:Actor['expression'],x=265)=>({id,action,expression,x});
const scene = (id:string, seconds:number, beat:Scene['beat'], location:Scene['location'], narration:string, actors:ReturnType<typeof cast>[], shot:Scene['shot'], move:Scene['move'], extras:Partial<Scene>={}) =>
  ({id,seconds,beat,location,narration,actors,shot,move,props:[],...extras});
const phone = (label:string,x=340,y=510)=>({id:'phone' as const,x,y,label});

export const tomorrow = validateStory({
  title:'Tin nhắn từ ngày mai',language:'vi',genre:'School Mystery',style:'mystery',voice:'narrator',
  premise:'Một nam sinh nhận cảnh báo từ chính số điện thoại của mình, rồi phát hiện người gửi cũng đang chờ được cứu.',
  mystery:'Ai đang nhắn từ số của Minh và tại sao họ muốn cậu tránh cầu thang?',
  goal:'Tìm người gửi và ngăn sự việc lúc mười hai giờ.',
  alternateTitles:['Đừng xuống tầng B lúc 12:00','Tôi nhận tin nhắn từ chính mình'],
  twists:[
    {scene:'archive',belief:'Bản thân ngày mai muốn Minh tránh một tai nạn.',truth:'Người gửi là Lan. Cô dùng chiếc điện thoại có số của Minh mà cậu sẽ bỏ lại.',clueScenes:['ping','stairs'],cause:'Hình ốp nứt và chữ ký L dẫn Minh tới chiếc điện thoại thứ hai.'},
    {scene:'rescue',belief:'Muốn tránh tai nạn phải bỏ chạy khỏi cầu thang.',truth:'Lệnh tránh cầu thang để Minh đi đường khác và đến kịp chặn cửa sập nhốt Lan.',clueScenes:['stairs','door','archive'],cause:'Chuỗi tin nhắn khiến Minh đến từ phía có thanh chốt.'}
  ],
  scenes:[
    scene('ping',5.6,'hook','school','Điện thoại tôi rung. Tin nhắn đến từ chính số tôi: “Mười hai giờ, đừng xuống cầu thang.”',[cast('student','hold-phone','surprised',219)],'close','dolly-in',{props:[phone('SỐ CỦA TÔI\nĐỪNG XUỐNG CẦU THANG',380,465)],sounds:['ping'],light:'phone',visual:'Tin nhắn bật sáng cạnh gương mặt Minh.'}),
    scene('stairs',8.7,'setup','stairs','Người gửi ký chữ L. Họ gửi cả ảnh chiếc ốp nứt của tôi. Trong ảnh, đồng hồ ghi ngày mai.',[cast('student','walk','doubt',278)],'wide','track',{props:[{id:'clock',x:365,y:340,label:'11:59'},phone('ẢNH ĐÍNH KÈM · L',163,460)],sounds:['step','heart'],visual:'Một vết nứt trên màn hình và chữ ký L.'}),
    scene('door',8.2,'escalation','school','Tôi nghe Lan gõ sau cửa phòng kỹ thuật. Gió kéo cửa vào trong. Ngoài hành lang, thanh chốt đang trượt.',[cast('student','run','tense',235)],'medium','pan',{props:[{id:'door',x:355,y:505,label:'KỸ THUẬT'}],sounds:['knock','wind','door'],light:'flicker',visual:'Cửa kỹ thuật có then sập tự động.'}),
    scene('archive',9.3,'reveal','security','Một ảnh nữa hiện lên. Lan cầm điện thoại của tôi, ngồi sau cánh cửa đã khóa. Hóa ra ngày mai, tôi đã bỏ chạy.',[cast('student','step-back','alarm',168),cast('young-woman','sit','afraid',346)],'over-shoulder','reveal',{props:[{id:'tv',x:361,y:369,label:'LAN · NGÀY MAI'}],sounds:['ping','rise'],light:'neon',transition:'flash',visual:'Lan xuất hiện trong tín hiệu nhiễu.'}),
    scene('rescue',10.2,'reveal','school','Lan bảo tôi tránh cầu thang để vòng ra hành lang. Chỉ từ phía này tôi mới giữ được chốt cửa. Tôi lao tới, vừa kịp.',[cast('student','open-door','tense',232),cast('young-woman','stand','surprised',348)],'medium','track',{props:[{id:'door',x:341,y:510,label:'CHỐT NGOÀI'}],sounds:['step','door','impact'],light:'window',visual:'Minh kéo then từ phía hành lang.'}),
    scene('ending',7.5,'ending','school','Lan bước ra. Tin nhắn cũ biến mất. Rồi điện thoại rung lần nữa: “Lần này, cậu ở lại.”',[cast('student','read-message','happy',200),cast('young-woman','gesture','happy',330)],'medium','dolly-out',{props:[phone('LẦN NÀY, CẬU Ở LẠI.',375,449)],sounds:['ping'],music:'soft',light:'window',visual:'Hai người đứng bên cửa mở.'})
  ]
},true);

const directedLines=[
  'Tin nhắn đến từ chính số của tôi.\n“Mười hai giờ, đừng xuống cầu thang.”',
  'Người gửi chỉ ký một chữ L. Kèm theo là ảnh chiếc ốp nứt của tôi.\nNgày chụp ghi… ngày mai.',
  'Đến phòng kỹ thuật, tôi nghe tiếng Lan gõ cửa. Gió kéo cánh cửa vào trong. Tôi nhìn lên: thanh chốt đang trượt.',
  'Máy lại rung. Trong ảnh, Lan bị nhốt và đang cầm điện thoại của tôi.\nThì ra, ngày mai tôi đã bỏ chạy.',
  'Lan muốn tôi đi vòng ra hành lang. Chỉ ở phía này tôi mới với được thanh chốt.\nTôi lao tới. Vừa kịp.',
  'Lan bước ra. Dòng tin cũ biến mất.\nRồi máy rung. “Lần này, cậu ở lại.”'
];
export const tomorrowDirected=validateStory({
  ...tomorrow,title:'Tin nhắn từ ngày mai · Bản giọng mới',
  scenes:tomorrow.scenes.map((scene,i)=>({...scene,narration:directedLines[i]}))
},true);

export const station = validateStory({
  title:'Phòng chờ chuyến số không',language:'vi',genre:'Emotional Drama',style:'depth',voice:'bright',
  premise:'Một trạm xe đã đóng cửa nhận trả hành lý cho những người từng bỏ dở một lời hứa.',
  goal:'Tìm chủ nhân của chiếc hộp cuối cùng.',mystery:'Ai đã ghi tên Vy lên tem của chuyến số không?',
  alternateTitles:['Chiếc hộp ở bến xe bỏ hoang','Chuyến xe chỉ chạy một lần'],
  twists:[
    {scene:'ticket',belief:'Chiếc hộp dành cho một vị khách tên Vy.',truth:'Hộp do Vy để lại khi còn nhỏ.',clueScenes:['bench'],cause:'Tem mang nét chữ ngược Vy dùng khi còn bé.'},
    {scene:'home',belief:'Chuyến xe sẽ đưa Vy quay về quá khứ.',truth:'Nó chỉ mang đi lời cô đã nói ra, để Vy có thể về nhà hôm nay.',clueScenes:['driver','ticket'],cause:'Người lái xe cần một lời gửi đi chứ không cần hành khách.'}
  ],
  scenes:[
    scene('bench',6,'hook','station','Bến xe bỏ hoang bật đèn. Trên ghế là chiếc hộp đề tên tôi, bằng nét chữ viết ngược.',[cast('young-woman','walk','surprised',198)],'wide','pan',{props:[{id:'box',x:349,y:576,label:'VY'}],sounds:['wind','step'],weather:'rain',light:'neon'}),
    scene('driver',7,'escalation','station','Ông lái xe già nói chuyến số không chỉ nhận một lời nhắn. Tôi cứ tưởng ông đang đùa.',[cast('elder','gesture','neutral',322),cast('young-woman','look-right','doubt',170)],'medium','dolly-in',{sounds:['rain'],weather:'rain'}),
    scene('ticket',7,'reveal','station','Trong hộp là vé tôi tự vẽ năm lên tám. Sau lưng vé có dòng chữ: “Con sẽ gọi cho ba.”',[cast('young-woman','pick-up','sad')],'close','focus',{props:[{id:'letter',x:333,y:486,label:'CON SẼ GỌI CHO BA'}],sounds:['rise'],light:'phone'}),
    scene('home',6,'reveal','station','Tôi đặt vé lên ghế và nói: “Con xin lỗi.” Còi xe đáp lại. Chuyến xe đi, còn tôi ở lại.',[cast('young-woman','reach','sad',224),cast('elder','turn','happy',369)],'wide','reveal',{sounds:['impact','wind'],light:'window',music:'soft'}),
    scene('call',5,'ending','street','Tôi bước ra đường và gọi. Đầu dây bên kia, ba hỏi tôi có đói không.',[cast('young-woman','hold-phone','happy')],'medium','dolly-out',{sounds:['ping'],light:'window',music:'soft'})
  ]
},true);
