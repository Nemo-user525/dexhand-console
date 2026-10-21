import * as THREE from '../vendor/three.module.js';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {FINGERS,clamp} from './core.js';

function roundedGeometry(w,h,d,r=.1){
  const s=new THREE.Shape(),x=-w/2,y=-h/2;
  s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
  const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:.045,bevelThickness:.045,bevelSegments:3,steps:1,curveSegments:6});g.translate(0,0,-d/2);return g;
}
export class HandView {
  constructor(container,{onSelect,onDrag}){
    this.container=container;this.onSelect=onSelect;this.onDrag=onDrag;this.selected='index';this.target={};this.values={};this.links=[];this.pickables=[];this.fingers={};
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#edf1ee');
    this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.setClearColor('#edf1ee');container.prepend(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label','可拖动的三维机械手模型；也可使用右侧键盘可操作的滑条');
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1;
    this.camera=new THREE.PerspectiveCamera(32,1,.1,100);this.camera.position.set(6.9,5.1,12.8);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);this.controls.target.set(-.1,2.5,0);this.controls.enableDamping=true;this.controls.minDistance=8;this.controls.maxDistance=23;this.controls.enablePan=false;this.controls.maxPolarAngle=Math.PI*.75;
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x71827a,3));
    const key=new THREE.DirectionalLight(0xfff5e7,5);key.position.set(-4,9,7);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.camera.left=-7;key.shadow.camera.right=7;key.shadow.camera.top=9;key.shadow.camera.bottom=-7;key.shadow.normalBias=.04;this.scene.add(key);
    const rim=new THREE.DirectionalLight(0xc9e7e3,3);rim.position.set(5,4,-4);this.scene.add(rim);
    this.metal=new THREE.MeshStandardMaterial({color:0x485454,metalness:.74,roughness:.35});this.shell=new THREE.MeshStandardMaterial({color:0xc9cfca,metalness:.42,roughness:.31});this.dark=new THREE.MeshStandardMaterial({color:0x1c2829,metalness:.52,roughness:.38});this.accent=new THREE.MeshStandardMaterial({color:0x209989,metalness:.6,roughness:.28});
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0xedf1ee,roughness:1}));floor.rotation.x=-Math.PI/2;floor.position.y=-.7;floor.receiveShadow=true;this.scene.add(floor);
    const grid=new THREE.GridHelper(30,40,0xc2cec7,0xdce3de);grid.position.y=-.695;grid.material.transparent=true;grid.material.opacity=.48;this.scene.add(grid);
    this.hand=new THREE.Group();this.scene.add(this.hand);
    this.build();this.resize=new ResizeObserver(()=>this.fit());this.resize.observe(container);this.fit();
    this.ray=new THREE.Raycaster();this.pointer=new THREE.Vector2();this.bind();this.select('index');this.lastTime=0;
    this.tick=this.tick.bind(this);this.frame=requestAnimationFrame(this.tick);
  }
  mesh(geo,mat,parent,x=0,y=0,z=0,finger=null,joint='flex'){
    const o=new THREE.Mesh(geo,mat.clone());o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);
    if(finger){o.userData={finger,joint,baseColor:o.material.color.clone()};this.links.push(o);this.pickables.push(o);}return o;
  }
  box(w,h,d,mat,parent,x=0,y=0,z=0,r=.1,finger=null,joint='flex'){return this.mesh(roundedGeometry(w,h,d,r),mat,parent,x,y,z,finger,joint);}
  axle(parent,y,w,finger,joint){
    const axis=this.mesh(new THREE.CylinderGeometry(.15,.15,w+.13,20),this.dark,parent,0,y,0,finger,joint);axis.rotation.z=Math.PI/2;
    for(const side of [-1,1]){const pin=this.mesh(new THREE.CylinderGeometry(.105,.105,.045,16),this.accent,parent,side*(w/2+.08),y,0,finger,joint);pin.rotation.z=Math.PI/2;}
  }
  build(){
    this.box(1.58,.35,1.15,this.dark,this.hand,0,-.42,0,.16);
    this.box(1.04,.9,.72,this.metal,this.hand,0,.14,0,.12);
    for(let i=0;i<4;i++)this.box(.065,.57,.08,this.accent,this.hand,-.3+i*.2,.12,.42,.02);
    this.box(2.58,2.37,.68,this.dark,this.hand,0,1.55,0,.28);
    this.box(2.4,2.11,.16,this.shell,this.hand,0,1.6,.39,.22);
    this.box(1.8,1.72,.055,this.metal,this.hand,0,1.66,.515,.15);
    this.box(.9,.24,.02,this.dark,this.hand,0,1.65,.573,.03);
    for(let i=0;i<5;i++)this.box(.035,.12,.025,this.accent,this.hand,-.3+i*.15,1.65,.6,.01);
    for(const x of [-.92,.92])for(const y of [.78,2.36]){const screw=this.mesh(new THREE.CylinderGeometry(.055,.055,.035,12),this.dark,this.hand,x,y,.505);screw.rotation.x=Math.PI/2;}
    const xs=[-.93,-.3,.37,1.00],lengths=[[1.12,.79,.61],[1.3,.9,.65],[1.19,.83,.6],[.89,.63,.5]];
    FINGERS.slice(1).forEach((finger,i)=>this.buildFinger(finger,xs[i],2.77,0,lengths[i],.48,i===3?-.07:i===0?.055:0));
    this.buildFinger('thumb',-1.28,1.25,.05,[.85,.73,.57],.57,.88);
    this.box(1.15,.05,.54,this.accent,this.hand,0,-.23,0,.02);
  }
  buildFinger(name,x,y,z,lengths,width,splay){
    const root=new THREE.Group();root.position.set(x,y,z);root.rotation.z=splay;this.hand.add(root);
    const opposition=new THREE.Group();root.add(opposition);const pivots=[];let parent=opposition;
    lengths.forEach((len,i)=>{
      const pivot=new THREE.Group();if(i)pivot.position.y=lengths[i-1];parent.add(pivot);pivots.push(pivot);
      const joint=['base','middle','tip'][i];this.axle(pivot,0,width,name,joint);
      this.box(width,len-.17,.43,this.metal,pivot,0,len/2,.0,.1,name,joint);
      this.box(width*.83,len-.33,.13,this.shell,pivot,0,len/2,.25,.08,name,joint);
      this.box(width*.54,Math.max(.16,len-.42),.065,this.dark,pivot,0,len/2,-.25,.06,name,joint);
      if(i===2)this.box(width*.69,.24,.075,this.dark,pivot,0,len-.18,.29,.07,name,joint);
      for(const side of [-1,1])this.box(.045,Math.max(.15,len-.35),.04,this.dark,pivot,side*width*.42,len/2,.34,.015,name,joint);
      parent=pivot;
    });
    this.fingers[name]={root,opposition,pivots};
  }
  fit(){const {width,height}=this.container.getBoundingClientRect();if(!width||!height)return;this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.renderer.setSize(width,height);}
  setPose(pose,mapping){this.mapping=mapping;this.target={...pose};}
  select(finger){this.selected=finger;for(const o of this.links){o.material.color.copy(o.userData.baseColor);if(o.userData.finger===finger)o.material.color.lerp(new THREE.Color('#139b87'),.62);}}
  view(name){const positions={perspective:[6.9,5.1,12.8],front:[0,2.8,15],side:[13,3.8,4]};this.camera.position.set(...(positions[name]||positions.perspective));this.controls.target.set(-.1,2.5,0);this.controls.update();}
  wireframe(enabled){for(const o of this.links)o.material.wireframe=enabled;}
  hit(e){const r=this.renderer.domElement.getBoundingClientRect();this.pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);this.ray.setFromCamera(this.pointer,this.camera);return this.ray.intersectObjects(this.pickables,false)[0]?.object.userData;}
  bind(){
    const canvas=this.renderer.domElement;
    canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;const hit=this.hit(e);if(!hit)return;this.controls.enabled=false;this.select(hit.finger);this.onSelect(hit.finger);const m=this.mapping?.find(m=>m.finger===hit.finger&&m.joint===hit.joint)||this.mapping?.find(m=>m.finger===hit.finger&&m.joint==='flex');if(!m)return;this.drag={id:m.id,y:e.clientY,start:this.target[m.id]||0};canvas.setPointerCapture(e.pointerId);},true);
    canvas.addEventListener('pointermove',e=>{if(this.drag)this.onDrag(this.drag.id,clamp(this.drag.start+(e.clientY-this.drag.y)*.48));else canvas.style.cursor=this.hit(e)?'ns-resize':'grab';});
    const end=()=>{this.drag=null;this.controls.enabled=true;};canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);canvas.addEventListener('lostpointercapture',end);
  }
  tick(time){
    this.frame=requestAnimationFrame(this.tick);if(document.hidden)return;const dt=Math.min((time-this.lastTime)/1000,.06);this.lastTime=time;const alpha=1-Math.exp(-dt*18);
    for(const [id,v] of Object.entries(this.target))this.values[id]=(this.values[id]||0)+(v-(this.values[id]||0))*alpha;
    for(const name of FINGERS){const ms=(this.mapping||[]).filter(m=>m.finger===name);const val=j=>{const m=ms.find(m=>m.joint===j);return m?(this.values[m.id]||0)/100:0;};const flex=val('flex');this.fingers[name].pivots.forEach((p,i)=>p.rotation.x=(ms.some(m=>m.joint==='flex')?flex:val(['base','middle','tip'][i]))*[1.2,1.65,1.25][i]);this.fingers[name].opposition.rotation.y=-val('opposition')*1.1;}
    this.controls.update();this.renderer.render(this.scene,this.camera);
  }
  dispose(){cancelAnimationFrame(this.frame);this.resize.disconnect();this.controls.dispose();this.renderer.dispose();}
}
