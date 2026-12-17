import {
  FINGERS,NAMES,JOINTS,DEFAULT_MAPPING,PRESET_TASKS,
  clamp,isCenteredJoint,toDisplayPercent,fromDisplayPercent,
  isLegacyPlaceholderMapping,validateMapping,toWire,fromWire,
  emptyPose,gesturePose,buildPresetTask,validateSequence
} from './core.js';
import {USBTransport} from './transport.js';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const icon=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let storageError=false;
function load(key,fallback){try{return JSON.parse(localStorage.getItem(`dexhand:${key}`))??fallback;}catch{storageError=true;return fallback;}}
function save(key,value){try{localStorage.setItem(`dexhand:${key}`,JSON.stringify(value));}catch{toast('浏览器无法保存数据，请导出 JSON 备份。',true);}}

let mapping;
{
  const stored=load('mapping',null);
  if(!stored || isLegacyPlaceholderMapping(stored)){
    mapping=structuredClone(DEFAULT_MAPPING);
    save('mapping',mapping);
  } else {
    try{mapping=validateMapping(stored);}
    catch{mapping=structuredClone(DEFAULT_MAPPING);storageError=true;}
  }
}

let pose=emptyPose(mapping),actual={},selected='index',filter='all',duration=700,activeGesture='',activeTask='',playToken=0,playing=false,running=false,model,draft=structuredClone(mapping),tx=0,rx=0,logs=[],dirty=false,sending=false,pendingDuration=700;
let custom=load('custom',[]);if(!Array.isArray(custom))custom=[];custom=custom.filter(c=>{try{validateSequence({frames:[{pose:c.pose,duration:800}]},mapping);return typeof c.name==='string';}catch{return false;}}).slice(0,20);
let sequence;
try{sequence=validateSequence(load('sequence',buildPresetTask(mapping,'count-1-9-0')),mapping);}
catch{sequence=buildPresetTask(mapping,'count-1-9-0');}

const usb=new USBTransport();
const gestures=[
  ['open','张开'],
  ['fist','握拳(0)'],
  ['demo1','1 · 指向'],
  ['peace','2 · 胜利'],
  ['demo3','数字 3'],
  ['demo4','数字 4'],
  ['demo6','6 · 六六'],
  ['demo7','7 · 捏合'],
  ['demo8','8 · 手枪'],
  ['demo9','9 · 钩指'],
  ['ok','OK'],
  ['spread','五指张摆']
];

function toast(message,error=false){const t=$('#toast');t.textContent=message;t.classList.toggle('error',error);t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),error?6500:3200);}
function log(direction,message){logs.push(`${new Date().toLocaleTimeString('zh-CN',{hour12:false})} ${direction} ${typeof message==='string'?message:JSON.stringify(message)}`);logs=logs.slice(-100);$('#log-content').textContent=logs.join('\n');$('#tx-count').textContent=`TX ${tx} · RX ${rx}`;}
function persistSequence(){save('sequence',sequence);}
function switchPanel(name){if(!['control','sequence','mapping','guide'].includes(name))return;$$('.panel').forEach(p=>{p.hidden=p.id!==`panel-${name}`;p.classList.toggle('active',!p.hidden);});$$('[data-panel]').forEach(b=>{b.classList.toggle('active',b.dataset.panel===name);if(b.classList.contains('tab'))b.setAttribute('aria-current',b.dataset.panel===name?'page':'false');});if(name==='mapping'){draft=structuredClone(mapping);renderMapping();}if(name==='sequence')renderSequence();history.replaceState(null,'',`#${name}`);}

function fingerSummary(finger){
  const ms=mapping.filter(m=>m.finger===finger&&m.joint!=='move'&&m.joint!=='turn'&&m.joint!=='opposition');
  return ms.length?Math.round(ms.reduce((s,m)=>s+(pose[m.id]||0),0)/ms.length):0;
}

function selectFinger(finger){
  selected=finger;model?.select(finger);
  $$('.slider-row').forEach(row=>row.classList.toggle('selected',mapping.find(m=>m.id===row.dataset.id)?.finger===finger));
  $('#model-selection').textContent=NAMES[finger];
  $('#model-value').textContent=`${fingerSummary(finger)}%`;
  if(filter!=='all'&&filter!==finger){filter=finger;renderSliders();renderFilters();}
}

function requireRunning(){
  if(running) return true;
  syncSliders();
  toast('当前已暂停（保持姿态），请先点击绿色「开始」恢复 init 后再调试');
  return false;
}

function applyPose(next,moveDuration=duration,markDirty=true){
  for(const m of mapping)if(Object.hasOwn(next,m.id))pose[m.id]=Math.round(clamp(next[m.id]));
  model?.setPose(pose,mapping);
  if(markDirty){dirty=true;pendingDuration=moveDuration;}
  syncSliders();
  $('#model-value').textContent=`${fingerSummary(selected)}%`;
}

function syncSliders(){
  for(const row of $$('.slider-row')){
    const m=mapping.find(x=>x.id===row.dataset.id);if(!m)continue;
    const internal=pose[m.id]??0;
    const display=toDisplayPercent(m.joint,internal);
    const range=row.querySelector('input[type=range]'),number=row.querySelector('input[type=number]');
    range.value=display;
    range.style.setProperty('--fill',`${internal}%`);
    if(document.activeElement!==number)number.value=display;
    const read=row.querySelector('.readback');
    read.textContent=Number.isFinite(actual[m.id])?`设备 ${toDisplayPercent(m.joint,actual[m.id])}%`:'设备 —';
  }
}

function cancelPlayback(){
  playToken++;playing=false;activeTask='';
  document.body.classList.remove('running');
  $('#play-progress').textContent='等待播放';
  $('#play-sequence').innerHTML=icon('play')+'播放动作';
  $$('.frame-row.current').forEach(el=>el.classList.remove('current'));
  highlightTasks();
}

function userChange(id,internalValue){
  if(!requireRunning())return;
  cancelPlayback();activeGesture='';highlightGesture();
  applyPose({[id]:internalValue});
  const m=mapping.find(m=>m.id===id);if(m)selectFinger(m.finger);
}

function renderFilters(){
  const buttons=[['all','全部'],...FINGERS.map(f=>[f,NAMES[f]])];
  $('#finger-filter').innerHTML=buttons.map(([key,name])=>`<button data-filter="${key}" class="${filter===key?'active':''}" aria-pressed="${filter===key}">${name}</button>`).join('');
  $$('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;if(filter!=='all')selectFinger(filter);renderFilters();renderSliders();});
}

function sliderBounds(joint){
  if(isCenteredJoint(joint)) return {min:-50,max:50,hint:'左 -50% · 中位 0% · 右 +50%'};
  if(joint==='turn') return {min:0,max:100,hint:'0% 复位 · 100% 掌根旋转'};
  if(joint==='curl') return {min:0,max:100,hint:'0% 伸直 · 100% 上双节弯曲'};
  if(joint==='curl2') return {min:0,max:100,hint:'0% 伸直 · 100% 掌根弯曲'};
  return {min:0,max:100,hint:'0% / 100%'};
}

function renderSliders(){
  const ms=mapping.filter(m=>filter==='all'||m.finger===filter);
  $('#sliders').innerHTML=ms.length?ms.map(m=>{
    const b=sliderBounds(m.joint);
    const disp=toDisplayPercent(m.joint,pose[m.id]??0);
    return `<div class="slider-row ${selected===m.finger?'selected':''}" data-id="${esc(m.id)}">
      <div class="slider-head">
        <label class="slider-title" for="range-${esc(m.id)}">${NAMES[m.finger]}${m.joint==='flex'?'':` · ${JOINTS[m.joint]}`}<span class="channel-badge">CH ${m.servo}</span></label>
        <label class="slider-number"><span class="sr-only">${NAMES[m.finger]}${JOINTS[m.joint]}百分比</span><input type="number" min="${b.min}" max="${b.max}" step="1" value="${disp}" data-number="${esc(m.id)}">%</label>
      </div>
      <input type="range" id="range-${esc(m.id)}" min="${b.min}" max="${b.max}" step="1" value="${disp}" data-range="${esc(m.id)}" class="${isCenteredJoint(m.joint)?'centered-range':''}" aria-label="${NAMES[m.finger]}${JOINTS[m.joint]}">
      <div class="slider-meta"><span>${b.hint}</span><span class="readback">设备 —</span></div>
    </div>`;
  }).join(''):'<p class="subtle">这根手指还没有关联通道，可在接口映射中添加。</p>';

  $$('[data-range]').forEach(el=>el.oninput=()=>{
    const m=mapping.find(x=>x.id===el.dataset.range);if(!m)return;
    userChange(m.id,fromDisplayPercent(m.joint,Number(el.value)));
  });
  $$('[data-number]').forEach(el=>{
    el.onchange=()=>{
      const m=mapping.find(x=>x.id===el.dataset.number);if(!m)return;
      if(!requireRunning())return;
      const internal=fromDisplayPercent(m.joint,Number(el.value));
      el.value=toDisplayPercent(m.joint,internal);
      userChange(m.id,internal);
    };
  });
  syncSliders();
}

function miniHand(name){
  const p={
    open:[0,0,0,0,0],fist:[1,1,1,1,1],demo1:[1,0,1,1,1],peace:[1,0,0,1,1],
    demo3:[1,0,0,0,1],demo4:[1,0,0,0,0],demo6:[0,1,1,1,0],demo7:[1,1,1,1,1],
    demo8:[0,0,1,1,1],demo9:[1,1,1,1,1],ok:[1,1,0,0,0],spread:[0,0,0,0,0]
  }[name]||[0,0,0,0,0];
  return `<svg viewBox="0 0 44 50" aria-hidden="true"><path d="M11 27h26v13c0 5-5 8-12 8S11 43 11 37Z"/>${[0,1,2,3,4].map((_,i)=>{const x=[3,12,19,26,33][i],top=p[i]?24:[20,8,3,7,14][i],h=30-top;return `<rect x="${x}" y="${top}" width="7" height="${Math.max(h,7)}" rx="3.4"${i===0?' transform="rotate(-25 9 32)"':''}/>`;}).join('')}</svg>`;
}

function renderGestures(){
  $('#gestures').innerHTML=gestures.map(([id,name],i)=>`<button class="gesture" data-gesture="${id}" aria-label="运行${name}手势"><span class="gesture-key">${i<9?i+1:''}</span>${miniHand(id)}<span>${name}</span></button>`).join('');
  $$('[data-gesture]').forEach(b=>b.onclick=()=>runGesture(b.dataset.gesture));
  renderTasks();
  renderCustom();
}

function renderTasks(){
  const el=$('#quick-tasks');if(!el)return;
  el.innerHTML=PRESET_TASKS.map(t=>`<button class="task-btn" data-task="${t.id}" title="${esc(t.desc)}">${icon('play')}<span>${esc(t.name)}</span></button>`).join('')+
    `<button class="task-btn secondary" data-task="current-seq" title="运行动作编排里的当前任务">${icon('sequence')}<span>运行当前编排</span></button>`;
  $$('[data-task]').forEach(b=>b.onclick=()=>{
    if(!requireRunning())return;
    const tid=b.dataset.task;
    if(tid==='current-seq'){void runTaskObject(sequence,'current-seq');return;}
    const task=buildPresetTask(mapping,tid);
    sequence=task;persistSequence();renderSequence();
    void runTaskObject(task,tid);
  });
  highlightTasks();
}

function highlightTasks(){
  $$('[data-task]').forEach(b=>b.classList.toggle('active',playing && b.dataset.task===activeTask));
  const badge=$('#task-status');
  if(badge) badge.textContent=playing?($('#play-progress').textContent||'任务运行中'):(running?'点击即可直接执行任务':'已暂停 · 点击右上角「开始」后可运行');
}

function renderCustom(){
  $('#custom-gestures').innerHTML=custom.map((c,i)=>`<span class="custom-pose"><button data-custom="${i}" title="运行保存的姿态">${esc(c.name)}</button><button data-delete-custom="${i}" aria-label="删除${esc(c.name)}">${icon('trash')}</button></span>`).join('');
  $$('[data-custom]').forEach(b=>b.onclick=()=>{if(!requireRunning())return;cancelPlayback();activeGesture='';highlightGesture();void animateTo(custom[Number(b.dataset.custom)].pose,duration,playToken);});
  $$('[data-delete-custom]').forEach(b=>b.onclick=()=>{custom.splice(Number(b.dataset.deleteCustom),1);save('custom',custom);renderCustom();});
}

function highlightGesture(){$$('[data-gesture]').forEach(b=>{b.classList.toggle('active',b.dataset.gesture===activeGesture);b.setAttribute('aria-pressed',b.dataset.gesture===activeGesture);});}

function animateTo(target,ms,token){
  const start={...pose};
  return new Promise(resolve=>{
    let first;
    function step(time){
      if(token!==playToken || !running){resolve(false);return;}
      first??=time;
      const t=Math.min(1,(time-first)/ms),e=t*t*(3-2*t);
      const next=Object.fromEntries(mapping.map(m=>[m.id,start[m.id]+((target[m.id]??start[m.id])-start[m.id])*e]));
      applyPose(next,100);
      if(t<1)requestAnimationFrame(step);else resolve(true);
    }
    requestAnimationFrame(step);
  });
}

async function runGesture(id){
  if(!requireRunning())return;
  cancelPlayback();activeGesture=id;highlightGesture();
  await animateTo(gesturePose(mapping,id),duration,playToken);
}

async function runTaskObject(taskObj,taskId='current-seq'){
  if(!requireRunning())return;
  if(playing && activeTask===taskId){cancelPlayback();return;}
  if(!taskObj.frames.length){toast('先记录一个关键帧');return;}
  cancelPlayback();
  activeGesture='';highlightGesture();
  playing=true;activeTask=taskId;
  document.body.classList.add('running');
  $('#play-sequence').innerHTML=icon('stop')+'停止播放';
  highlightTasks();
  const token=playToken;
  do{
    for(let i=0;i<taskObj.frames.length;i++){
      if(token!==playToken || !running)return;
      $$('.frame-row').forEach(row=>row.classList.toggle('current',Number(row.dataset.frame)===i));
      const msg=`${taskObj.name} · ${i+1} / ${taskObj.frames.length}`;
      $('#play-progress').textContent=msg;
      if($('#task-status'))$('#task-status').textContent=msg;
      if(!await animateTo(taskObj.frames[i].pose,taskObj.frames[i].duration,token))return;
    }
  }while($('#loop').checked&&token===playToken&&running);
  if(token===playToken){
    cancelPlayback();
    $('#play-progress').textContent='任务执行完成';
    if($('#task-status'))$('#task-status').textContent=`已完成：${taskObj.name}`;
  }
}

function renderSequence(){
  $('#sequence-name').value=sequence.name;
  $('#sequence-frames').innerHTML=sequence.frames.length?sequence.frames.map((f,i)=>`<div class="frame-row" data-frame="${i}"><span class="frame-index">${String(i+1).padStart(2,'0')}</span><div class="frame-pose">${FINGERS.filter(n=>mapping.some(m=>m.finger===n)).map(n=>{const ms=mapping.filter(m=>m.finger===n&&m.joint!=='move');const avg=ms.length?Math.round(ms.reduce((sum,m)=>sum+(f.pose[m.id]||0),0)/ms.length):0;return `<span>${NAMES[n]} ${avg}%</span>`;}).join('')}</div><button class="text-btn" data-preview="${i}">预览</button><label><span class="sr-only">第 ${i+1} 帧过渡时间</span><input type="number" data-frame-duration="${i}" min="200" max="30000" step="100" value="${f.duration}">ms</label><button class="btn icon-btn" data-delete-frame="${i}" aria-label="删除第 ${i+1} 帧">${icon('trash')}</button></div>`).join(''):'<div class="empty-state">还没有关键帧。调整姿态后，点击「记录当前姿态」。</div>';
  $$('[data-preview]').forEach(b=>b.onclick=()=>{if(!requireRunning())return;cancelPlayback();const f=sequence.frames[Number(b.dataset.preview)];void animateTo(f.pose,f.duration,playToken);});
  $$('[data-frame-duration]').forEach(el=>el.onchange=()=>{cancelPlayback();el.value=Math.round(clamp(el.value,200,30000));sequence.frames[Number(el.dataset.frameDuration)].duration=Number(el.value);persistSequence();});
  $$('[data-delete-frame]').forEach(b=>b.onclick=()=>{cancelPlayback();sequence.frames.splice(Number(b.dataset.deleteFrame),1);persistSequence();renderSequence();});
}

function playSequence(){void runTaskObject(sequence,'current-seq');}

function renderMapping(){
  $('#mapping-body').innerHTML=draft.map((m,i)=>`<tr><td><select data-row="${i}" data-key="finger" aria-label="通道 ${i+1} 手指">${FINGERS.map(f=>`<option value="${f}" ${f===m.finger?'selected':''}>${NAMES[f]}</option>`).join('')}</select></td><td><select data-row="${i}" data-key="joint" aria-label="通道 ${i+1} 关节">${Object.entries(JOINTS).map(([k,v])=>`<option value="${k}" ${k===m.joint?'selected':''}>${v}</option>`).join('')}</select></td><td><input type="number" min="0" max="253" data-row="${i}" data-key="servo" aria-label="通道 ${i+1} 通道 ID" value="${m.servo}"></td><td><input data-row="${i}" data-key="port" maxlength="60" aria-label="通道 ${i+1} 接口备注" value="${esc(m.port)}" placeholder="如 finger2_curl / servo1"></td><td><input type="number" min="0" max="99" data-row="${i}" data-key="min" aria-label="通道 ${i+1} 最小行程" value="${m.min}"></td><td><input type="number" min="1" max="100" data-row="${i}" data-key="max" aria-label="通道 ${i+1} 最大行程" value="${m.max}"></td><td><input type="checkbox" data-row="${i}" data-key="invert" aria-label="通道 ${i+1} 反向" ${m.invert?'checked':''}></td><td><button data-delete-channel="${i}" class="btn icon-btn" aria-label="删除通道 ${i+1}">${icon('trash')}</button></td></tr>`).join('');
  $$('[data-key]').forEach(el=>el.oninput=()=>{draft[Number(el.dataset.row)][el.dataset.key]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;});
  $$('[data-delete-channel]').forEach(b=>b.onclick=()=>{draft.splice(Number(b.dataset.deleteChannel),1);renderMapping();});
}

async function commitMapping(next){
  try{
    const validated=validateMapping(next);
    if(usb.armed)await usb.stop();
    running=false;cancelPlayback();
    mapping=validated;draft=structuredClone(mapping);pose=emptyPose(mapping);actual={};
    sequence=buildPresetTask(mapping,'count-1-9-0');custom=[];dirty=false;
    save('mapping',mapping);persistSequence();save('custom',custom);
    $('#mapping-error').textContent='';$('#channel-count').textContent=mapping.length;
    renderSliders();renderMapping();renderCustom();renderSequence();
    model?.setPose(pose,mapping);updateConnection();
    toast('映射已保存，默认任务已按新通道更新。');
  }catch(e){$('#mapping-error').textContent=e.message;toast(e.message,true);}
}

function download(name,value){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function importFile(callback){const input=$('#file-picker');input.value='';input.onchange=async()=>{try{const f=input.files?.[0];if(!f)return;if(f.size>128000)throw new Error('JSON 文件不能超过 128 KB');await callback(JSON.parse(await f.text()));}catch(e){toast(`导入失败：${e.message}`,true);}};input.click();}

function updateRunButton(){
  const btn=$('#run-toggle');
  if(!btn)return;
  btn.classList.toggle('btn-start',!running);
  btn.classList.toggle('btn-pause',running);
  btn.setAttribute('aria-pressed',String(running));
  btn.innerHTML=running?(icon('pause')+'<span>暂停</span>'):(icon('play')+'<span>开始</span>');
  const jointSec=$('.joint-section');
  if(jointSec) jointSec.classList.toggle('is-paused',!running);
  const hint=$('#joint-status-hint');
  if(hint) hint.textContent=running?(usb.ready?'调试中 · 百分比调节实时同步真机':'调试中 · 可自由调节百分比与运行任务'):'当前已暂停（保持姿态）· 点击右上角「开始」恢复 init 后调节';
  highlightTasks();
}

function updateConnection(message){
  const connected=usb.ready;
  $('#connection-label').textContent=connected?'USB 已连接':'模拟模式';
  $$('.connection-state .status-dot').forEach(dot=>dot.classList.toggle('connected',connected));
  $('#connect').innerHTML=icon('usb')+(connected?'<span>断开 USB</span>':'<span>连接 USB 设备</span>');
  $('#mode-notice').classList.toggle('hardware',connected);
  $('#notice-text').textContent=message||(connected?`主控 ${usb.info?.device||'DEXHAND'} 已握手（${usb.info?.channels||16} 通道）。${running?'运行调试中：调节百分比实时同步真机；点击红色「暂停」保持当前姿态。':'点击右上角绿色「开始」恢复 init 全张开后即可调试。'}`:(running?'模拟调试中：已恢复 init，可调节 16 通道百分比或运行任务；点击红色「暂停」保持当前姿态。':'当前为模拟模式（已暂停）。点击右上角绿色「开始」恢复 init 后调试，或先点击「连接 USB 设备」接入真机。'));
  $('#footer-status').textContent=connected?(running?'USB 运行中 · 实时同步真机':'USB 已连接 · 已暂停（保持）'):(running?'模拟运行中':'模拟已暂停');
  $('#footer-dot').classList.toggle('connected',connected);
  updateRunButton();
}

async function startRun(){
  const btn=$('#run-toggle');
  btn.disabled=true;
  try{
    cancelPlayback();
    dirty=false;
    if(usb.ready){
      if(mapping.length>usb.info.channels) throw new Error(`映射有 ${mapping.length} 个通道，主控只支持 ${usb.info.channels} 个`);
      await usb.arm();
    }
    running=true;
    activeGesture='open';
    highlightGesture();
    /* Restore init (open hand: turn/curl/curl2 = 0%, move = 0% / wire 500) */
    applyPose(emptyPose(mapping),500,false);
    if(usb.ready && usb.armed){
      await usb.pose(toWire(mapping,pose),500);
    }
    updateConnection();
    toast(usb.ready?'已开始：真机已恢复 init 全张开，可调节 percent 调试':'已开始：已恢复 init 全张开，可调节 percent 调试');
  }catch(e){
    running=false;
    if(usb.armed){try{await usb.stop();}catch{}}
    updateConnection();
    toast(`启动失败：${e.message}`,true);
  }finally{
    btn.disabled=false;
  }
}

async function pauseRun(showToast=true){
  const btn=$('#run-toggle');
  if(btn)btn.disabled=true;
  cancelPlayback();
  dirty=false;
  running=false;
  try{
    if(usb.ready){
      await usb.stop();
    }
    updateConnection();
    if(showToast) toast(usb.ready?'已暂停：真机已保持当前姿态':'已暂停：已保持当前姿态');
  }catch(e){
    updateConnection();
    toast(`暂停指令未确认：${e.message}。请检查硬件连接。`,true);
    usb.fail(e);
  }finally{
    if(btn)btn.disabled=false;
  }
}

usb.addEventListener('connected',()=>{running=false;dirty=false;actual={};syncSliders();$('#mode-notice').classList.remove('fault');updateConnection();toast('USB 握手成功！点击绿色「开始」恢复 init 后即可调试');});
usb.addEventListener('disconnected',()=>{running=false;cancelPlayback();actual={};dirty=false;syncSliders();updateConnection();});
usb.addEventListener('error',e=>{running=false;cancelPlayback();dirty=false;actual={};syncSliders();$('#mode-notice').classList.add('fault');updateConnection(`USB 通信中断：${e.detail.message}。输出已停止并保持姿态，请检查连接后重连。`);toast(`USB 通信中断：${e.detail.message}`,true);});
usb.addEventListener('stopped',()=>{running=false;cancelPlayback();dirty=false;updateConnection();});
usb.addEventListener('tx',e=>{tx++;log('TX',e.detail);});usb.addEventListener('rx',e=>{rx++;log('RX',e.detail);});
usb.addEventListener('state',e=>{if(!Array.isArray(e.detail.values))return;for(const pair of e.detail.values){if(!Array.isArray(pair)||pair.length!==2||!Number.isInteger(pair[0])||!Number.isFinite(pair[1])||pair[1]<0||pair[1]>1000)continue;const m=mapping.find(m=>m.servo===pair[0]);if(m)actual[m.id]=fromWire(m,pair[1]);}syncSliders();if(e.detail.armed===false&&usb.armed){usb.armed=false;running=false;cancelPlayback();dirty=false;updateConnection('主控已暂停输出，请检查设备后点击「开始」重新启动。');}});

setInterval(async()=>{
  if(!dirty||sending||!running||!usb.armed||!usb.ready)return;
  sending=true;dirty=false;
  try{
    if(mapping.length>usb.info.channels)throw new Error(`映射有 ${mapping.length} 个通道，主控只支持 ${usb.info.channels} 个`);
    await usb.pose(toWire(mapping,pose),pendingDuration);
  }catch(e){usb.fail(e);}
  finally{sending=false;}
},80);

$$('[data-panel]').forEach(b=>b.onclick=e=>{e.preventDefault();switchPanel(b.dataset.panel);});
$('.brand-mark').onclick=e=>{e.preventDefault();switchPanel('control');};
$('#connect').onclick=async()=>{
  const b=$('#connect');b.disabled=true;
  try{
    if(usb.ready){
      if(usb.armed)await usb.stop();
      running=false;
      await usb.disconnect();
    }else{
      await usb.connect();
    }
  }catch(e){
    if(e.name!=='NotFoundError')toast(e.message,true);
  }finally{
    b.disabled=false;
  }
};
$('#run-toggle').onclick=()=>{if(running)void pauseRun(true);else void startRun();};
$('#stop').onclick=()=>pauseRun(true);
$('#reset-pose').onclick=()=>runGesture('open');
$('#duration').oninput=e=>{duration=Number(e.target.value);$('#duration-value').value=duration;e.target.style.setProperty('--fill',`${(duration-200)/2800*100}%`);};$('#duration').dispatchEvent(new Event('input'));
$('#save-pose').onclick=()=>{if(custom.length>=20){toast('最多保存 20 个姿态，请先删除一个');return;}custom.push({name:`姿态 ${custom.length+1}`,pose:{...pose}});save('custom',custom);renderCustom();toast('当前姿态已保存到手势库');};
$$('[data-view]').forEach(b=>b.onclick=()=>{model?.view(b.dataset.view);$$('[data-view]').forEach(x=>x.classList.toggle('active',x===b));});
$('#reset-camera').onclick=()=>{model?.view('perspective');$$('[data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view==='perspective'));};
$('#wireframe').onclick=()=>{const b=$('#wireframe'),enabled=b.getAttribute('aria-pressed')!=='true';b.setAttribute('aria-pressed',String(enabled));model?.wireframe(enabled);};
$('#record-frame').onclick=()=>{cancelPlayback();if(sequence.frames.length>=100){toast('最多支持 100 个关键帧');return;}sequence.frames.push({pose:{...pose},duration});persistSequence();renderSequence();toast(`已记录第 ${sequence.frames.length} 个关键帧`);};
$('#sequence-name').oninput=e=>{sequence.name=e.target.value;persistSequence();};
$('#play-sequence').onclick=playSequence;
$('#export-sequence').onclick=()=>download('dexhand-sequence.json',{version:1,...sequence});
$('#import-sequence').onclick=()=>importFile(data=>{const next=validateSequence(data,mapping);cancelPlayback();sequence=next;persistSequence();renderSequence();toast('动作序列已导入');});
$('#save-mapping').onclick=()=>commitMapping(draft);
if($('#reset-mapping'))$('#reset-mapping').onclick=()=>{draft=structuredClone(DEFAULT_MAPPING);renderMapping();toast('已恢复 16 通道绳驱默认映射，点击「保存映射」生效');};
$('#add-channel').onclick=()=>{if(draft.length>=24){toast('最多支持 24 个通道');return;}let servo=1;while(draft.some(m=>m.servo===servo))servo++;draft.push({id:`channel-${Date.now().toString(36)}`,finger:'index',joint:'curl',servo,port:'待指定',min:0,max:100,invert:false});renderMapping();};
$('#export-mapping').onclick=()=>{try{download('dexhand-mapping.json',{version:1,mapping:validateMapping(draft)});}catch(e){toast(e.message,true);}};
$('#import-mapping').onclick=()=>importFile(data=>{draft=validateMapping(data.mapping||data);renderMapping();toast('配置已载入，请检查后点击保存映射');});
$('#toggle-log').onclick=()=>{const p=$('#log-panel');p.hidden=!p.hidden;$('#toggle-log').setAttribute('aria-expanded',String(!p.hidden));};
$('#clear-log').onclick=()=>{logs=[];$('#log-content').textContent='日志已清空';};

document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();void pauseRun(true);return;}
  if(['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)||e.ctrlKey||e.altKey||e.metaKey)return;
  const num=Number(e.key);
  if(num>=1&&num<=9&&gestures[num-1])void runGesture(gestures[num-1][0]);
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)void pauseRun(false);});

renderFilters();renderSliders();renderGestures();renderSequence();$('#channel-count').textContent=mapping.length;switchPanel(location.hash.slice(1)||'control');updateConnection();
try{const {HandView}=await import('./hand.js');model=new HandView($('#viewport'),{onSelect:selectFinger,onDrag:userChange});model.setPose(pose,mapping);}catch(e){$('#model-fallback').hidden=false;log('UI',`三维视图不可用：${e.message}`);}
if(storageError)toast('旧配置无法读取，已加载默认 16 通道配置；可重新导入 JSON。',true);
