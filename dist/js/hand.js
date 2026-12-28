import * as THREE from '../vendor/three.module.js';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {clamp,neutralValue} from './core.js';
import {createHandRig,applyHandPose,dragChannels} from './hand-rig.js?v=prototype2';

export class HandView {
  constructor(container,{onSelect,onDrag}){
    this.container=container;
    this.onSelect=onSelect;
    this.onDrag=onDrag;
    this.target={};
    this.values={};
    this.mapping=[];
    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color('#edf1ee');
    const renderer=this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    container.prepend(renderer.domElement);
    renderer.domElement.setAttribute('aria-label','绳驱灵巧手三维模型，可拖动手指和拇指转台');
    this.camera=new THREE.PerspectiveCamera(30,1,2,1800);
    this.controls=new OrbitControls(this.camera,renderer.domElement);
    this.controls.enableDamping=true;
    this.controls.minDistance=120;
    this.controls.maxDistance=1100;
    this.controls.enablePan=false;
    this.controls.maxPolarAngle=Math.PI*.75;
    this.controls.addEventListener('change',()=>this.dirty=true);
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x9aa4ae,1.85));
    const key=new THREE.DirectionalLight(0xfff5e7,3.15);
    key.position.set(-160,255,240);
    key.castShadow=true;
    key.shadow.mapSize.set(1536,1536);
    Object.assign(key.shadow.camera,{left:-190,right:190,top:210,bottom:-140,near:20,far:620});
    key.shadow.normalBias=.33;
    key.shadow.bias=-.00025;
    this.scene.add(key);
    const rim=new THREE.DirectionalLight(0xd7eaff,3.6);
    rim.position.set(120,100,-100);
    this.scene.add(rim);
    const rear=new THREE.DirectionalLight(0xfff8eb,2.5);
    rear.position.set(-100,40,-150);
    this.scene.add(rear);
    const fill=new THREE.DirectionalLight(0xd8e6ff,1.25);
    fill.position.set(120,-45,100);
    this.scene.add(fill);
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(2200,2200),
      new THREE.ShadowMaterial({opacity:.15,color:0x34473d}));
    floor.rotation.x=-Math.PI/2;
    floor.position.y=-43;
    floor.receiveShadow=true;
    this.scene.add(floor);
    const grid=new THREE.GridHelper(1000,50,0xbdc9c1,0xd4deda);
    grid.position.y=-42.9;
    grid.material.transparent=true;
    grid.material.opacity=.52;
    this.scene.add(grid);
    this.rig=createHandRig();
    this.scene.add(this.rig.root);
    this.ray=new THREE.Raycaster();
    this.pointer=new THREE.Vector2();
    this.fit();
    this.view('perspective');
    this.resize=new ResizeObserver(()=>this.fit());
    this.resize.observe(container);
    this.bind();
    this.select('index');
    this.tick=this.tick.bind(this);
    this.lastTime=0;
    this.frame=requestAnimationFrame(this.tick);
  }
  fit(){
    const {width,height}=this.container.getBoundingClientRect();
    if(!width||!height)return;
    this.camera.aspect=width/height;
    this.camera.fov=width<560?33:30;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width,height);
    this.dirty=true;
  }
  setPose(pose,mapping){
    this.mapping=mapping;
    this.target={...pose};
    for(const m of mapping)this.values[m.id]??=pose[m.id]??neutralValue(m.joint);
    this.moving=true;
  }
  select(finger){
    for(const link of this.rig.pickables){
      const active=link.userData.finger===finger&&!link.userData.metal;
      link.material.emissive.setHex(active?0x005348:0);
    }
    this.dirty=true;
  }
  view(name){
    const directions={perspective:[-.48,.27,1],front:[0,0,1],back:[0,0,-1],
      side:[1,.045,.055],pinky:[-1,.08,.22]};
    const lateral=name==='side'||name==='pinky';
    this.controls.target.set(lateral?0:8,61,lateral?30:7);
    const distance=Math.max(lateral?486:465,400/this.camera.aspect);
    this.camera.position.set(...(directions[name]||directions.perspective))
      .setLength(distance).add(this.controls.target);
    this.controls.update();
    this.dirty=true;
  }
  wireframe(enabled){
    this.rig.root.traverse(o=>{if(o.isMesh)o.material.wireframe=enabled;});
    this.dirty=true;
  }
  hit(e){
    const r=this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
    this.ray.setFromCamera(this.pointer,this.camera);
    return this.ray.intersectObjects(this.rig.pickables,false)[0]?.object.userData;
  }
  bind(){
    const canvas=this.renderer.domElement;
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||this.drag)return;
      const hit=this.hit(e);
      if(!hit)return;
      this.onSelect(hit.finger);
      const {x,y}=dragChannels(this.mapping,hit);
      if(!x&&!y)return;
      this.controls.enabled=false;
      this.drag={id:e.pointerId,x,y,x0:e.clientX,y0:e.clientY,
        xStart:x?(this.target[x.id]??50):0,yStart:y?(this.target[y.id]??0):0,
        sign:this.camera.position.z>=this.controls.target.z?-1:1};
      canvas.setPointerCapture(e.pointerId);
    },true);
    canvas.addEventListener('pointermove',e=>{
      const d=this.drag;
      if(d){
        if(e.pointerId!==d.id)return;
        if(d.y)this.onDrag(d.y.id,clamp(d.yStart+(e.clientY-d.y0)*.48));
        if(d.x)this.onDrag(d.x.id,clamp(d.xStart+d.sign*(e.clientX-d.x0)*.48));
      }else{
        const h=this.hit(e);
        canvas.style.cursor=h?(h.joint==='base'?'move':'ns-resize'):'grab';
      }
    });
    const end=e=>{
      if(e.pointerId!==this.drag?.id)return;
      this.drag=null;
      this.controls.enabled=true;
    };
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,end);
  }
  tick(time){
    this.frame=requestAnimationFrame(this.tick);
    if(document.hidden)return;
    const dt=Math.min((time-this.lastTime)/1000,.06);
    this.lastTime=time;
    if(this.moving){
      this.moving=false;
      for(const [id,v] of Object.entries(this.target)){
        const remaining=(this.values[id]-v)*Math.exp(-dt*18);
        if(Math.abs(remaining)>.02)this.moving=true;
        this.values[id]=Math.abs(remaining)>.02?v+remaining:v;
      }
      applyHandPose(this.rig,this.values,this.mapping);
      this.dirty=true;
    }
    this.controls.update();
    if(this.dirty){
      this.renderer.render(this.scene,this.camera);
      this.dirty=false;
    }
  }
  dispose(){
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();if(o.isInstancedMesh)o.dispose();});
    this.renderer.dispose();
  }
}
