
export const castLibrary = {
  student:{name:'Minh', hair:'spike', skin:'#d78768', hairColor:'#172032', clothing:'#398d9a', trim:'#fab771', width:1, height:1, voice:'bright'},
  'young-man':{name:'An',hair:'short',skin:'#c48163',hairColor:'#291b24',clothing:'#75689f',trim:'#c8a9e5',width:1.05,height:1.06,voice:'low'},
  'young-woman':{name:'Lan / Vy',hair:'bob',skin:'#e39f7f',hairColor:'#252136',clothing:'#b8546e',trim:'#f6bc83',width:.92,height:.98,voice:'bright'},
  adult:{name:'Hà',hair:'short',skin:'#9d5c48',hairColor:'#261b32',clothing:'#527069',trim:'#dfb582',width:1.14,height:1.07,voice:'low'},
  elder:{name:'Ông Lâm',hair:'bald',skin:'#b77257',hairColor:'#b6b6d3',clothing:'#757164',trim:'#e0b480',width:1.13,height:.91,voice:'low'},
  stranger:{name:'Người lạ',hair:'hood',skin:'#8b695b',hairColor:'#191527',clothing:'#514069',trim:'#be8fee',width:1.07,height:1.13,voice:'low'}
} as const;

export const locationsLibrary = {
  hallway:{name:'Hành lang chung cư',kind:'passage',accent:'#ce83ad',label:'TẦNG 07'},
  apartment:{name:'Căn hộ',kind:'room',accent:'#db976e',label:'CĂN HỘ'},
  elevator:{name:'Thang máy',kind:'passage',accent:'#b7a9db',label:'THANG MÁY'},
  bedroom:{name:'Phòng ngủ',kind:'room',accent:'#766bbc',label:'PHÒNG NGỦ'},
  street:{name:'Đường phố',kind:'exterior',accent:'#ee8e8d',label:'PHỐ ĐÊM'},
  school:{name:'Trường học',kind:'passage',accent:'#70d8d3',label:'KHU B · TRƯỜNG HỌC'},
  stairs:{name:'Cầu thang',kind:'stairs',accent:'#eaa962',label:'LỐI XUỐNG TẦNG B'},
  office:{name:'Văn phòng',kind:'room',accent:'#a3afdb',label:'VĂN PHÒNG'},
  warehouse:{name:'Nhà kho',kind:'room',accent:'#e8927b',label:'KHO'},
  security:{name:'Phòng giám sát',kind:'control',accent:'#68ddc4',label:'PHÒNG GIÁM SÁT'},
  rooftop:{name:'Sân thượng',kind:'exterior',accent:'#ffb885',label:'SÂN THƯỢNG'},
  station:{name:'Bến xe',kind:'station',accent:'#dfa881',label:'BẾN XE · 00'}
} as const;

export const palettes = {
  cinematic:{air:'#23344e',shadow:'#151a33',floor:'#24334c',rim:'#94dee1',ink:'#101525'},
  mystery:{air:'#263354',shadow:'#171932',floor:'#202b42',rim:'#7dd9d2',ink:'#101426'},
  depth:{air:'#403551',shadow:'#29203a',floor:'#38314b',rim:'#ffc08b',ink:'#161423'},
  cartoon:{air:'#5b5076',shadow:'#353253',floor:'#524461',rim:'#ffe2a6',ink:'#22203b'}
};
