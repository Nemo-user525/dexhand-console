export const FINGERS = ['thumb','index','middle','ring','pinky'];
export const NAMES = {thumb:'拇指',index:'食指',middle:'中指',ring:'无名指',pinky:'小指'};
export const JOINTS = {flex:'整指弯曲',base:'根关节',middle:'中关节',tip:'末关节',opposition:'拇指对掌'};
export const DEFAULT_MAPPING = [
  {id:'thumb-flex',finger:'thumb',joint:'flex',servo:1,port:'待指定',min:0,max:100,invert:false},
  {id:'thumb-opp',finger:'thumb',joint:'opposition',servo:2,port:'待指定',min:0,max:100,invert:false},
  ...FINGERS.slice(1).map((finger,i)=>({id:`${finger}-flex`,finger,joint:'flex',servo:i+3,port:'待指定',min:0,max:100,invert:false}))
];
export const clamp = (n,min=0,max=100) => Math.min(max,Math.max(min,Number.isFinite(Number(n))?Number(n):min));
export function validateMapping(value) {
  if(!Array.isArray(value)||value.length<1||value.length>24) throw new Error('配置需要 1–24 个舵机通道');
  const ids=new Set(), servos=new Set(), joints=new Set();
  return value.map((v,i)=>{
    if(!v||typeof v!=='object') throw new Error(`第 ${i+1} 行格式错误`);
    if(typeof v.id!=='string'||!/^[a-zA-Z0-9_-]{1,40}$/.test(v.id)||ids.has(v.id)) throw new Error('通道 ID 重复或格式错误');
    if(!FINGERS.includes(v.finger)||!Object.hasOwn(JOINTS,v.joint)||(v.joint==='opposition'&&v.finger!=='thumb')) throw new Error('手指或关节关联无效');
    if(!Number.isInteger(v.servo)||v.servo<0||v.servo>253||servos.has(v.servo)) throw new Error('舵机 ID 必须为 0–253，且不能重复');
    if(!Number.isFinite(v.min)||!Number.isFinite(v.max)||v.min<0||v.max>100||v.min>=v.max) throw new Error('行程范围需要满足 0 ≤ 最小值 < 最大值 ≤ 100');
    const joint=`${v.finger}:${v.joint}`;
    if(joints.has(joint)) throw new Error('同一关节只能关联一个通道');
    if(v.joint==='flex'&&value.some(x=>x.finger===v.finger&&['base','middle','tip'].includes(x.joint))) throw new Error('整指弯曲和独立关节不能同时配置，请选择一种控制方式');
    ids.add(v.id);servos.add(v.servo);joints.add(joint);
    return {id:v.id,finger:v.finger,joint:v.joint,servo:v.servo,port:String(v.port||'待指定').slice(0,60),min:v.min,max:v.max,invert:Boolean(v.invert)};
  });
}
export function toWire(mapping,pose) {
  return mapping.map(m=>[m.servo,Math.round((m.min+(m.max-m.min)*(m.invert?100-clamp(pose[m.id]):clamp(pose[m.id]))/100)*10)]);
}
export function fromWire(m,value) {
  const raw=clamp((value/10-m.min)/(m.max-m.min)*100);
  return Math.round(m.invert?100-raw:raw);
}
export const emptyPose=mapping=>Object.fromEntries(mapping.map(m=>[m.id,0]));
export function gesturePose(mapping,name) {
  const poses={open:[0,0,0,0,0,0],fist:[85,65,95,95,95,95],peace:[75,45,0,0,95,95],ok:[60,85,65,0,0,0],point:[75,40,0,90,90,90],thumbs:[0,0,95,95,95,95]};
  const p=poses[name]||poses.open;
  return Object.fromEntries(mapping.map(m=>[m.id,m.joint==='opposition'?p[1]:p[{thumb:0,index:2,middle:3,ring:4,pinky:5}[m.finger]]]));
}
export function validateSequence(data,mapping) {
  if(!data||!Array.isArray(data.frames)||data.frames.length<1||data.frames.length>100) throw new Error('动作序列需要包含 1–100 个关键帧');
  const ids=new Set(mapping.map(m=>m.id));
  return {name:String(data.name||'我的手势').slice(0,40),frames:data.frames.map(f=>{
    if(!Number.isInteger(f.duration)||f.duration<200||f.duration>30000||!f.pose||Object.keys(f.pose).length!==ids.size||Object.keys(f.pose).some(id=>!ids.has(id))||Object.values(f.pose).some(v=>!Number.isFinite(v)||v<0||v>100)) throw new Error('关键帧通道必须与映射一致，位置为 0–100，时长为 200–30000 ms');
    return {duration:f.duration,pose:{...f.pose}};
  })};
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
