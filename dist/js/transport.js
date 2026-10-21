import {LineDecoder} from './core.js';
export class USBTransport extends EventTarget {
  constructor(){super();this.port=null;this.ready=false;this.armed=false;this.seq=0;this.pending=new Map();this.chain=Promise.resolve();this.closing=false;}
  emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}));}
  async connect(){
    if(!globalThis.isSecureContext||!navigator.serial) throw new Error('请在桌面 Chrome / Edge 中通过 localhost 或 HTTPS 打开，再连接 USB。');
    if(this.port) return;
    this.port=await navigator.serial.requestPort();
    try{
      await this.port.open({baudRate:115200});
      if(this.port.setSignals)await this.port.setSignals({dataTerminalReady:true});
      this.writer=this.port.writable.getWriter();this.reader=this.port.readable.getReader();this.closing=false;
      this.reading=this.readLoop();
      const hello=await this.request({type:'hello',protocol:'dexhand',version:1},2500);
      if(hello.type!=='hello'||hello.protocol!=='dexhand'||hello.version!==1||!Number.isInteger(hello.channels)||hello.channels<1||hello.channels>24) throw new Error('设备未返回兼容的 DEXHAND v1 握手，请检查 USB Device 固件');
      this.ready=true;this.info=hello;this.emit('connected',hello);
      this.heartbeat=setInterval(()=>{if(this.ready)this.request({type:'ping'},900).catch(e=>this.fail(e));},300);
    }catch(error){await this.disconnect();throw error;}
  }
  request(command,timeout=1400){
    if(!this.writer) return Promise.reject(new Error('USB 连接已关闭'));
    if(this.pending.size>8)return Promise.reject(new Error('设备响应过慢'));
    const seq=++this.seq, message={...command,seq};
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(seq);reject(new Error('设备应答超时'));},timeout);
      this.pending.set(seq,{resolve,reject,timer});
      const task=this.chain.then(()=>this.writer?.write(new TextEncoder().encode(JSON.stringify(message)+'\n')));
      this.chain=task.catch(()=>{});
      task.then(()=>this.emit('tx',message)).catch(error=>{const p=this.pending.get(seq);if(p){clearTimeout(p.timer);this.pending.delete(seq);reject(error);}});
    });
  }
  async readLoop(){
    const decoder=new TextDecoder();const lines=new LineDecoder(msg=>this.receive(msg));
    try{while(!this.closing){const {value,done}=await this.reader.read();if(done)break;lines.push(decoder.decode(value,{stream:true}));}}
    catch(error){if(!this.closing)this.fail(error);}
    finally{if(!this.closing)this.fail(new Error('USB 设备已断开'));}
  }
  receive(msg){
    if(!msg||typeof msg!=='object')return;
    this.emit('rx',msg);
    const p=this.pending.get(msg.seq);
    if(p){clearTimeout(p.timer);this.pending.delete(msg.seq);msg.type==='error'?p.reject(new Error(String(msg.message||'设备拒绝命令'))):p.resolve(msg);}
    if(msg.type==='state')this.emit('state',msg);
    if(msg.type==='stopped'){this.armed=false;this.emit('stopped',msg);}
  }
  async arm(){if(!this.ready)throw new Error('请先连接兼容主控');try{const ack=await this.request({type:'arm',enabled:true});if(ack.type!=='armed'||ack.enabled!==true)throw new Error('主控未确认启用输出');this.armed=true;}catch(error){this.fail(error);throw error;}}
  async stop(){this.armed=false;if(this.ready){const ack=await this.request({type:'stop'});if(ack.type!=='stopped')throw new Error('主控未确认停止');}}
  async pose(values,duration){if(!this.ready||!this.armed)return;const ack=await this.request({type:'pose',values,duration});if(ack.type!=='ack')throw new Error('主控未确认位置命令');return ack;}
  fail(error){if(this.closing)return;this.ready=false;this.armed=false;this.emit('error',error);void this.disconnect();}
  async disconnect(){
    if(this.closing)return;this.closing=true;clearInterval(this.heartbeat);this.ready=false;this.armed=false;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('连接已关闭'));}this.pending.clear();
    try{await this.reader?.cancel();await this.reading;}catch{}
    try{this.reader?.releaseLock();this.writer?.releaseLock();await this.port?.close();}catch{}
    this.port=null;this.reader=null;this.writer=null;this.info=null;this.closing=false;this.emit('disconnected');
  }
}
