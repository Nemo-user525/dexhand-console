export const FINGERS = ['thumb','index','middle','ring','pinky'];
export const NAMES = {thumb:'拇指',index:'食指',middle:'中指',ring:'无名指',pinky:'小指'};
export const JOINTS = {
  turn:'掌根旋转',
  curl:'上双节弯曲',
  curl2:'掌根弯曲',
  move:'掌根左右摆',
  flex:'整指弯曲',
  base:'根关节',
  middle:'中关节',
  tip:'末关节',
  opposition:'拇指对掌'
};

export const isCenteredJoint = joint => joint === 'move';
export const neutralValue = joint => isCenteredJoint(joint) ? 50 : 0;

export const DEFAULT_MAPPING = [
  {id:'thumb-turn',  finger:'thumb',  joint:'turn',  servo:1,  port:'finger1_turn / servo2 (TIM1_CH2)',      min:0,max:100,invert:false},
  {id:'thumb-curl',  finger:'thumb',  joint:'curl',  servo:2,  port:'finger1_curl / servo5 (TIM2_CH3)',      min:0,max:100,invert:false},
  {id:'thumb-curl2', finger:'thumb',  joint:'curl2', servo:3,  port:'finger1_curl2 / servo4+3 (TIM1)',       min:0,max:100,invert:false},
  {id:'thumb-move',  finger:'thumb',  joint:'move',  servo:4,  port:'finger1_move / servo4+3 差动 (-50~50)', min:0,max:100,invert:false},
  {id:'index-curl',  finger:'index',  joint:'curl',  servo:5,  port:'finger2_curl / servo1 (TIM1_CH1)',      min:0,max:100,invert:false},
  {id:'index-curl2', finger:'index',  joint:'curl2', servo:6,  port:'finger2_curl2 / servo10+15',            min:0,max:100,invert:false},
  {id:'index-move',  finger:'index',  joint:'move',  servo:7,  port:'finger2_move / servo10+15 差动 (-50~50)',min:0,max:100,invert:false},
  {id:'middle-curl', finger:'middle', joint:'curl',  servo:8,  port:'finger3_curl / servo8 (TIM3_CH4)',      min:0,max:100,invert:false},
  {id:'middle-curl2',finger:'middle', joint:'curl2', servo:9,  port:'finger3_curl2 / servo12+16',            min:0,max:100,invert:false},
  {id:'middle-move', finger:'middle', joint:'move',  servo:10, port:'finger3_move / servo12+16 差动 (-50~50)',min:0,max:100,invert:false},
  {id:'ring-curl',   finger:'ring',   joint:'curl',  servo:11, port:'finger4_curl / servo7 (TIM3_CH3)',      min:0,max:100,invert:false},
  {id:'ring-curl2',  finger:'ring',   joint:'curl2', servo:12, port:'finger4_curl2 / servo11+13',            min:0,max:100,invert:false},
  {id:'ring-move',   finger:'ring',   joint:'move',  servo:13, port:'finger4_move / servo11+13 差动 (-50~50)',min:0,max:100,invert:false},
  {id:'pinky-curl',  finger:'pinky',  joint:'curl',  servo:14, port:'finger5_curl / servo6 (TIM2_CH4)',      min:0,max:100,invert:false},
  {id:'pinky-curl2', finger:'pinky',  joint:'curl2', servo:15, port:'finger5_curl2 / servo9+14',             min:0,max:100,invert:false},
  {id:'pinky-move',  finger:'pinky',  joint:'move',  servo:16, port:'finger5_move / servo9+14 差动 (-50~50)', min:0,max:100,invert:false}
];

export const clamp = (n,min=0,max=100) => Math.min(max,Math.max(min,Number.isFinite(Number(n))?Number(n):min));
export const toDisplayPercent = (joint,internalVal) => isCenteredJoint(joint) ? Math.round(clamp(internalVal)) - 50 : Math.round(clamp(internalVal));
export const fromDisplayPercent = (joint,displayVal) => isCenteredJoint(joint) ? Math.round(clamp(Number(displayVal)+50,0,100)) : Math.round(clamp(displayVal,0,100));

export function isLegacyPlaceholderMapping(value) {
  return Array.isArray(value) && value.length === 6 && value.every(v => v && v.port === '待指定');
}

export function validateMapping(value) {
  if(!Array.isArray(value)||value.length<1||value.length>24) throw new Error('配置需要 1–24 个舵机通道');
  const ids=new Set(), servos=new Set(), joints=new Set();
  return value.map((v,i)=>{
    if(!v||typeof v!=='object') throw new Error(`第 ${i+1} 行格式错误`);
    if(typeof v.id!=='string'||!/^[a-zA-Z0-9_-]{1,40}$/.test(v.id)||ids.has(v.id)) throw new Error('通道 ID 重复或格式错误');
    if(!FINGERS.includes(v.finger)||!Object.hasOwn(JOINTS,v.joint)||((v.joint==='opposition'||v.joint==='turn')&&v.finger!=='thumb')) throw new Error('手指或关节关联无效');
    if(!Number.isInteger(v.servo)||v.servo<0||v.servo>253||servos.has(v.servo)) throw new Error('舵机 ID 必须为 0–253，且不能重复');
    if(!Number.isFinite(v.min)||!Number.isFinite(v.max)||v.min<0||v.max>100||v.min>=v.max) throw new Error('行程范围需要满足 0 ≤ 最小值 < 最大值 ≤ 100');
    const joint=`${v.finger}:${v.joint}`;
    if(joints.has(joint)) throw new Error('同一关节只能关联一个通道');
    if(v.joint==='flex'&&value.some(x=>x.finger===v.finger&&['base','middle','tip','curl','curl2'].includes(x.joint))) throw new Error('整指弯曲和独立关节不能同时配置，请选择一种控制方式');
    ids.add(v.id);servos.add(v.servo);joints.add(joint);
    return {id:v.id,finger:v.finger,joint:v.joint,servo:v.servo,port:String(v.port||'待指定').slice(0,60),min:v.min,max:v.max,invert:Boolean(v.invert)};
  });
}

export function toWire(mapping,pose) {
  return mapping.map(m=>{
    const val = Object.hasOwn(pose,m.id) ? clamp(pose[m.id]) : neutralValue(m.joint);
    const pct = m.invert ? 100 - val : val;
    return [m.servo, Math.round((m.min + (m.max - m.min) * pct / 100) * 10)];
  });
}

export function fromWire(m,value) {
  const raw=clamp((value/10-m.min)/(m.max-m.min)*100);
  return Math.round(m.invert?100-raw:raw);
}

export const emptyPose = mapping => Object.fromEntries(mapping.map(m=>[m.id,neutralValue(m.joint)]));

/* Gesture table using firmware percent semantics:
 * turn/curl/curl2: 0..100, move: -50..+50 (converted to 0..100 internal via +50) */
const GESTURE_SPECS = {
  open:   {thumb:{turn:0,  curl:0,  curl2:0, move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:0},   pinky:{curl:0, curl2:0, move:0}},
  fist:   {thumb:{turn:100,curl:70, curl2:80,move:0},  index:{curl:90,curl2:90,move:0},   middle:{curl:90,curl2:90,move:0},  ring:{curl:90,curl2:90,move:0},   pinky:{curl:90,curl2:90,move:0}},
  demo0:  {thumb:{turn:100,curl:70, curl2:80,move:0},  index:{curl:90,curl2:90,move:0},   middle:{curl:90,curl2:90,move:0},  ring:{curl:90,curl2:90,move:0},   pinky:{curl:90,curl2:90,move:0}},
  point:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:80,curl2:70,move:0},  ring:{curl:80,curl2:70,move:0},   pinky:{curl:80,curl2:70,move:0}},
  demo1:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:80,curl2:70,move:0},  ring:{curl:80,curl2:70,move:0},   pinky:{curl:80,curl2:70,move:0}},
  peace:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:-20}, middle:{curl:0, curl2:0, move:20}, ring:{curl:80,curl2:70,move:0},   pinky:{curl:80,curl2:70,move:0}},
  demo2:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:80,curl2:70,move:0},   pinky:{curl:80,curl2:70,move:0}},
  demo3:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:0},   pinky:{curl:80,curl2:70,move:0}},
  demo4:  {thumb:{turn:100,curl:100,curl2:60,move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:0},   pinky:{curl:0, curl2:0, move:0}},
  demo5:  {thumb:{turn:0,  curl:0,  curl2:0, move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:0},   pinky:{curl:0, curl2:0, move:0}},
  demo6:  {thumb:{turn:0,  curl:0,  curl2:0, move:0},  index:{curl:80,curl2:70,move:0},   middle:{curl:80,curl2:70,move:0},  ring:{curl:80,curl2:70,move:0},   pinky:{curl:0, curl2:0, move:0}},
  demo7:  {thumb:{turn:100,curl:45, curl2:55,move:0},  index:{curl:55,curl2:45,move:0},   middle:{curl:60,curl2:50,move:0},  ring:{curl:95,curl2:70,move:0},   pinky:{curl:95,curl2:70,move:0}},
  demo8:  {thumb:{turn:0,  curl:0,  curl2:0, move:0},  index:{curl:0, curl2:0, move:0},   middle:{curl:80,curl2:70,move:0},  ring:{curl:80,curl2:70,move:0},   pinky:{curl:80,curl2:70,move:0}},
  demo9:  {thumb:{turn:100,curl:100,curl2:30,move:0},  index:{curl:80,curl2:15,move:0},   middle:{curl:80,curl2:95,move:0},  ring:{curl:80,curl2:95,move:0},   pinky:{curl:80,curl2:95,move:0}},
  ok:     {thumb:{turn:95, curl:55, curl2:55,move:0},  index:{curl:65,curl2:60,move:0},   middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:0},   pinky:{curl:0, curl2:0, move:0}},
  thumbs: {thumb:{turn:0,  curl:0,  curl2:0, move:0},  index:{curl:90,curl2:90,move:0},   middle:{curl:90,curl2:90,move:0},  ring:{curl:90,curl2:90,move:0},   pinky:{curl:90,curl2:90,move:0}},
  spread: {thumb:{turn:0,  curl:0,  curl2:0, move:-35},index:{curl:0, curl2:0, move:-35}, middle:{curl:0, curl2:0, move:0},  ring:{curl:0, curl2:0, move:30},  pinky:{curl:0, curl2:0, move:40}}
};

export function gesturePose(mapping,name) {
  const spec = GESTURE_SPECS[name] || GESTURE_SPECS.open;
  return Object.fromEntries(mapping.map(m=>{
    const f = spec[m.finger] || {turn:0,curl:0,curl2:0,move:0};
    let val = 0;
    if (m.joint === 'turn' || m.joint === 'opposition') val = f.turn ?? 0;
    else if (m.joint === 'curl' || m.joint === 'middle' || m.joint === 'tip') val = f.curl ?? 0;
    else if (m.joint === 'curl2' || m.joint === 'base') val = f.curl2 ?? 0;
    else if (m.joint === 'move') val = fromDisplayPercent('move', f.move ?? 0);
    else val = Math.round(((f.curl ?? 0) + (f.curl2 ?? 0)) / 2);
    return [m.id, clamp(val)];
  }));
}

export const PRESET_TASKS = [
  {id:'count-1-9-0', name:'数数演示 1→9→0', desc:'复现固件 demo_1 ~ demo_9 → demo_0 → 张开'},
  {id:'wave-fingers', name:'逐指波浪', desc:'食指到小指依次卷曲再展开'},
  {id:'mcp-swing', name:'掌根左右摆', desc:'测试五指 move (-40% ↔ +40%)'},
  {id:'grasp-cycle', name:'抓握释放循环', desc:'张开 → 预抓 → 握拳 → 张开'}
];

export function buildPresetTask(mapping,taskId) {
  const mk = (patch) => {
    const p = emptyPose(mapping);
    for (const m of mapping) {
      const f = patch[m.finger];
      if (!f) continue;
      if (m.joint === 'turn' && f.turn !== undefined) p[m.id] = clamp(f.turn);
      else if (m.joint === 'curl' && f.curl !== undefined) p[m.id] = clamp(f.curl);
      else if (m.joint === 'curl2' && f.curl2 !== undefined) p[m.id] = clamp(f.curl2);
      else if (m.joint === 'move' && f.move !== undefined) p[m.id] = fromDisplayPercent('move', f.move);
      else if (m.joint === 'flex' && (f.curl !== undefined || f.curl2 !== undefined)) p[m.id] = clamp(Math.round(((f.curl??0)+(f.curl2??0))/2));
    }
    return p;
  };
  if (taskId === 'count-1-9-0') {
    const fourFist = mk({index:{curl:90,curl2:90},middle:{curl:90,curl2:90},ring:{curl:90,curl2:90},pinky:{curl:90,curl2:90}});
    return {
      name:'数数演示 1→9→0',
      frames:[
        {pose:gesturePose(mapping,'open'),  duration:600},
        {pose:gesturePose(mapping,'demo1'), duration:800},
        {pose:gesturePose(mapping,'demo2'), duration:700},
        {pose:gesturePose(mapping,'demo3'), duration:700},
        {pose:gesturePose(mapping,'demo4'), duration:700},
        {pose:gesturePose(mapping,'demo5'), duration:700},
        {pose:gesturePose(mapping,'demo6'), duration:900},
        {pose:gesturePose(mapping,'demo7'), duration:900},
        {pose:gesturePose(mapping,'demo8'), duration:900},
        {pose:gesturePose(mapping,'demo9'), duration:900},
        {pose:fourFist,                     duration:600},
        {pose:gesturePose(mapping,'demo0'), duration:700},
        {pose:gesturePose(mapping,'open'),  duration:900}
      ]
    };
  }
  if (taskId === 'wave-fingers') {
    return {
      name:'逐指波浪',
      frames:[
        {pose:gesturePose(mapping,'open'), duration:500},
        {pose:mk({index:{curl:85,curl2:75}}), duration:500},
        {pose:mk({middle:{curl:85,curl2:75}}), duration:500},
        {pose:mk({ring:{curl:85,curl2:75}}), duration:500},
        {pose:mk({pinky:{curl:85,curl2:75}}), duration:500},
        {pose:mk({thumb:{turn:85,curl:70,curl2:55}}), duration:600},
        {pose:gesturePose(mapping,'open'), duration:700}
      ]
    };
  }
  if (taskId === 'mcp-swing') {
    const swing = v => mk({thumb:{move:v},index:{move:v},middle:{move:v},ring:{move:v},pinky:{move:v}});
    return {
      name:'掌根左右摆',
      frames:[
        {pose:gesturePose(mapping,'open'), duration:500},
        {pose:swing(-40), duration:700},
        {pose:swing(40),  duration:900},
        {pose:gesturePose(mapping,'spread'), duration:700},
        {pose:gesturePose(mapping,'open'), duration:600}
      ]
    };
  }
  const preGrasp = mk({thumb:{turn:85,curl:30,curl2:35},index:{curl:40,curl2:35},middle:{curl:40,curl2:35},ring:{curl:40,curl2:35},pinky:{curl:40,curl2:35}});
  const fourClose = mk({thumb:{turn:30,curl:10,curl2:10},index:{curl:90,curl2:90},middle:{curl:90,curl2:90},ring:{curl:90,curl2:90},pinky:{curl:90,curl2:90}});
  return {
    name:'抓握释放循环',
    frames:[
      {pose:gesturePose(mapping,'open'), duration:600},
      {pose:preGrasp, duration:700},
      {pose:fourClose, duration:600},
      {pose:gesturePose(mapping,'fist'), duration:700},
      {pose:gesturePose(mapping,'open'), duration:900}
    ]
  };
}

export function validateSequence(data,mapping) {
  if(!data||!Array.isArray(data.frames)||data.frames.length<1||data.frames.length>100) throw new Error('动作序列需要包含 1–100 个关键帧');
  const ids=new Set(mapping.map(m=>m.id));
  return {name:String(data.name||'我的手势').slice(0,40),frames:data.frames.map(f=>{
    if(!Number.isInteger(f.duration)||f.duration<200||f.duration>30000||!f.pose||Object.keys(f.pose).length!==ids.size||Object.keys(f.pose).some(id=>!ids.has(id))||Object.values(f.pose).some(v=>!Number.isFinite(v)||v<0||v>100)) throw new Error('关键帧通道必须与映射一致，位置为 0–100，时长为 200–30000 ms');
    return {duration:f.duration,pose:{...f.pose}};
  })};
}

export function validateRecords(data,mapping) {
  if(!Array.isArray(data)) throw new Error('记录文件必须为数组格式');
  const ids=new Set(mapping.map(m=>m.id));
  return data.slice(0,200).map((r,i)=>{
    if(!r||typeof r!=='object'||!r.pose||typeof r.pose!=='object') throw new Error(`第 ${i+1} 条记录格式错误`);
    const pose={};
    for(const m of mapping){
      const v=r.pose[m.id];
      pose[m.id]=Number.isFinite(v)?clamp(v):neutralValue(m.joint);
    }
    if(Object.keys(r.pose).every(k=>!ids.has(k))) throw new Error(`第 ${i+1} 条记录与当前通道映射不匹配`);
    return {
      id:String(r.id||`rec-${Date.now()}-${i}`).slice(0,48),
      name:String(r.name||`姿态记录 ${i+1}`).slice(0,60),
      note:String(r.note||'').slice(0,200),
      createdAt:String(r.createdAt||'').slice(0,40),
      pose
    };
  });
}

export class LineDecoder {
  constructor(onLine){this.buffer='';this.onLine=onLine;}
  push(chunk){
    for(const ch of chunk){
      if(ch==='\n'){if(!this.overflow&&this.buffer.trim()){try{this.onLine(JSON.parse(this.buffer));}catch{}}this.buffer='';this.overflow=false;}
      else if(!this.overflow){this.buffer+=ch;if(this.buffer.length>4096){this.buffer='';this.overflow=true;}}
    }
  }
}
