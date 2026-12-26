import * as THREE from '../vendor/three.module.js';
import {FINGERS,clamp,neutralValue} from './core.js';

// Palm facing +Z, fingertips +Y, thumb on the viewer's right. Dimensions
// and angular travel are estimates from the prototype video, not calibration.
const layout = {
  //             x   y   z   rest spread    segment lengths
  thumb:  [     36, 13, 26, -.55,          [51, 29, 21]],
  index:  [     30, 76, 12, -.032,         [43, 26, 22]],
  middle: [     10, 78, 12, -.008,         [47, 29, 23]],
  ring:   [    -10, 77, 12,  .018,         [45, 27, 22]],
  pinky:  [    -30, 73, 12,  .052,         [36, 22, 19]]
};

// Physical servo numbers are different from protocol channel IDs.
// USER/SERVO/SERVO.c and SERVO.h: distal, left/right differential,
// left/right travel (%), and net preload on each side (%).
const drives = {
  thumb:  [5,  4,  3, 100,  50,  0,  0],
  index:  [1, 10, 15,  90,  65, 10, 10],
  middle: [8, 12, 16, 100, 100, 35, 30],
  ring:   [7, 11, 13,  90,  75, 30,  0],
  pinky:  [6,  9, 14, 100,  65, 20, 10]
};

export function dragChannels(mapping,{finger,joint}){
  const find=(...keys)=>keys.map(k=>mapping.find(m=>m.finger===finger&&m.joint===k)).find(Boolean);
  if(joint==='turn')return {y:find('turn','opposition')};
  if(joint==='middle'||joint==='tip')return {y:find('curl',joint,'flex')};
  return {y:find('curl2','base','flex'),x:find('move')};
}

export function applyHandPose(rig,pose,mapping){
  const inputs={};
  for(const name of FINGERS)inputs[name]={};
  for(const m of mapping)inputs[m.finger][m.joint]=clamp(pose[m.id]??neutralValue(m.joint));
  const pull=[];
  for(const name of FINGERS){
    const f=rig.fingers[name], v=inputs[name], thumb=name==='thumb';
    const base=v.curl2??v.base??v.flex??0;
    const middle=v.curl??v.middle??v.flex??0;
    const tip=v.curl??v.tip??v.flex??0;
    const move=(v.move??50)-50;
    // The -50 position swings the four fingers towards the thumb in palm view.
    f.swing.rotation.z=move*(thumb ? .007 : .009);
    // Approximate link angles, independent of the actual PWM endpoints.
    // The thumb takes up less of its base travel in the first half.
    f.pivots[0].rotation.x=thumb ? .92*(base/100)**2 : base*.01465;
    f.pivots[1].rotation.x=middle*(thumb ? .0155 : .0162);
    f.pivots[2].rotation.x=tip*(thumb ? .013 : .0135);
    if(thumb){
      const turn=v.turn??v.opposition??0;
      // Opposition reorients the whole hinge plane before MCP flexion.
      f.rotor.rotation.y=-.66-turn*.0091;
      f.rest.rotation.z=layout.thumb[3]-turn*.002;
      f.rest.rotation.x=-turn*.0078;
      pull[2]=turn;
    }
    const [distal,left,right,ls,rs,lo,ro]=drives[name];
    pull[distal]=middle;
    pull[left]=clamp(Math.trunc(base*ls/100)+lo+move);
    pull[right]=clamp(Math.trunc(base*rs/100)+ro-move);
  }
  // BSP/PWM/PWM.c: mirrored horn travel, in degrees, relative to assembly zero.
  for(const [id,hub] of rig.hubs){
    const reversed=(id>=2&&id<=7)||id>=13;
    const range=id===10||id===16?110:120;
    hub.rotation.z=THREE.MathUtils.degToRad((reversed?-1:1)*range*pull[id]/100);
  }
  rig.root.updateMatrixWorld(true);
  rig.updateCables();
}

const graphite=0x252832, polymer=0x161923, edge=0x383c45, steel=0xaeb5bb;
const black=0x0c1016, brass=0xb18a48, cord=0xd4cd97, rose=0xd7afb1;
const sides=[-1,1], halfPI=Math.PI/2;
const vector=(...xyz)=>new THREE.Vector3(...xyz);

function group(parent,x=0,y=0,z=0){
  const g=new THREE.Group();
  g.position.set(x,y,z);
  parent.add(g);
  return g;
}

// Batch the rigid details of each moving link into one draw per finish.
// All triangles of a pickable link share one joint, including its fasteners.
class Part {
  constructor(parent,finger,joint){
    this.parent=parent;
    this.hit=finger?{finger,joint}:{};
    this.batches=new Map();
  }
  add(geometry,color,x,y,z,rx=0,ry=0,rz=0){
    const metal=color===steel||color===brass;
    if(!this.batches.has(metal))this.batches.set(metal,{position:[],normal:[],color:[]});
    const data=this.batches.get(metal),c=new THREE.Color(color);
    geometry.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
    const {position,normal}=geometry.attributes;
    const index=geometry.index;
    for(let i=0;i<(index?.count??position.count);i++){
      const j=index?index.getX(i):i;
      data.position.push(position.getX(j),position.getY(j),position.getZ(j));
      data.normal.push(normal.getX(j),normal.getY(j),normal.getZ(j));
      data.color.push(c.r,c.g,c.b);
    }
    geometry.dispose();
  }
  box(color,x,y,z,w,h,d,rz=0){
    this.add(new THREE.BoxGeometry(w,h,d),color,x,y,z,0,0,rz);
  }
  plate(color,x,y,z,w,h,d,r=1,rz=0){
    const shape=new THREE.Shape();
    const a=w/2,b=h/2;
    shape.moveTo(-a+r,-b);
    shape.lineTo(a-r,-b);shape.quadraticCurveTo(a,-b,a,-b+r);
    shape.lineTo(a,b-r);shape.quadraticCurveTo(a,b,a-r,b);
    shape.lineTo(-a+r,b);shape.quadraticCurveTo(-a,b,-a,b-r);
    shape.lineTo(-a,-b+r);shape.quadraticCurveTo(-a,-b,-a+r,-b);
    this.extrude(shape,color,x,y,z,d,rz);
  }
  extrude(shape,color,x,y,z,d,rz=0){
    const bevel=Math.min(.35,d*.2);
    const g=new THREE.ExtrudeGeometry(shape,{depth:d-2*bevel,bevelSize:bevel,
      bevelThickness:bevel,bevelSegments:1,curveSegments:3});
    this.add(g,color,x,y,z-d/2+bevel,0,0,rz);
  }
  pin(color,x,y,z,r,h,axis='z',n=20){
    this.add(new THREE.CylinderGeometry(r,r,h,n),color,x,y,z,axis==='z'?halfPI:0,0,axis==='x'?halfPI:0);
  }
  screw(x,y,z,r=1.45){
    this.pin(steel,x,y,z,r,1,'z',12);
    this.pin(black,x,y,z+.53,r*.52,.12,'z',6);
  }
  hose(color,r,points){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>vector(...p)));
    this.add(new THREE.TubeGeometry(curve,points.length*4,r,7),color,0,0,0);
  }
  finish(){
    for(const [metal,data] of this.batches){
      const geo=new THREE.BufferGeometry();
      for(const [name,values] of Object.entries(data))
        geo.setAttribute(name,new THREE.Float32BufferAttribute(values,3));
      const mat=new THREE.MeshStandardMaterial({vertexColors:true,metalness:metal ? .68 : .12,roughness:metal ? .32 : .58});
      const mesh=new THREE.Mesh(geo,mat);
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.userData={...this.hit,metal};
      this.parent.add(mesh);
    }
    this.batches.clear();
  }
}

function bearing(part,y,r,width){
  part.pin(black,0,y,0,r,width,'x');
  for(const s of sides){
    const x=s*width/2;
    part.pin(steel,x,y,0,r,.95,'x');
    part.pin(edge,x+s*.53,y,0,r*.84,.24,'x');
    part.pin(steel,x+s*.72,y,0,r*.58,.24,'x');
    part.pin(black,x+s*.86,y,0,r*.41,.15,'x',10);
  }
}

function fingerLink(parent,finger,index,length){
  const p=new Part(parent,finger,['base','middle','tip'][index]);
  const thumb=finger==='thumb',w=thumb?14:12;
  const radius=index===0?5.5:index===1?4.8:4.3;
  bearing(p,0,radius,w+1);
  if(index===2){
    p.plate(graphite,0,length*.49,-.55,w-1,length,6,4);
    p.plate(polymer,0,length*.57,2.9,w-2,length*.81,1.9,3.5);
    for(let j=0;j<4;j++)p.box(edge,0,length-3-j*1.65,3.94,w-4,.55,.28);
    p.pin(brass,0,length-7,4,1.55,.55);
    p.pin(black,0,length-7,4.32,.64,.22,'z',6);
    p.screw(0,length-7,-3.9,1.5);
  }else{
    // Forked link with a recessed tendon channel and a tapered proximal strut.
    const a=w/2,b=index===0?3.6:4.4;
    const shape=new THREE.Shape();
    shape.moveTo(-a,2);shape.lineTo(a,2);shape.lineTo(a,6);
    shape.lineTo(b,length-7);shape.lineTo(b,length-2);
    shape.lineTo(-b,length-2);shape.lineTo(-b,length-7);shape.lineTo(-a,6);
    p.extrude(shape,graphite,0,0,-1.2,5.4);
    for(const s of sides){
      const taper=index===0 ? 2.2 : .4;
      p.plate(polymer,s*(w/2-1.2-taper/2),length*.5,-.1,2.4,length-2,7,1,s*taper/length);
      p.pin(graphite,s*(w/2-1.2),length,0,4.8,2.9,'x');
      p.pin(steel,s*2.35,length,0,4.95,1.6,'x');
      if(index===0){
        p.pin(steel,s*4.25,length-8,3,1.05,1.5,'x');
        p.pin(edge,s*(w/2-1),8,2.2,2.6,2.4,'x');
        p.pin(steel,s*(w/2+.4),8,2.2,1.05,.6,'x');
      }
    }
    p.box(black,0,length*.5,1.8,2.6,length-9,.65);
    for(const y of [7,length-7])p.pin(steel,0,y,4,.53,w-1,'x',10);
    p.plate(polymer,0,length/2,-4,w-3,length-11,1.5,1.1);
    if(index===1)p.screw(0,length/2,-4.8,1.25);
  }
  p.finish();
}

function makeFinger(rig,name){
  const [x,y,z,spread,lengths]=layout[name];
  const mount=group(rig.root,x,y,z),rotor=group(mount);
  const thumb=name==='thumb';
  const socket=new Part(mount,name,thumb?'turn':'base');
  if(thumb){
    socket.pin(polymer,0,-4,0,11,12,'y');
    socket.pin(steel,0,-1,0,10.5,1.2,'y');
    socket.pin(edge,0,-9,0,12,2,'y');
    const turn=new Part(rotor,name,'turn');
    turn.pin(graphite,0,-1,0,9,5,'y');
    turn.plate(polymer,0,-4,6,16,10,6,2);
    for(const s of sides)turn.screw(s*5,-4,9);
    turn.box(brass,0,-4,9.2,1.4,5,.4);
    turn.finish();
  }else{
    socket.plate(polymer,0,-7,-4,18,10,18,2.4);
    socket.pin(edge,0,0,-4,8,6);
    socket.pin(steel,0,0,-7.5,6.8,1);
    socket.pin(black,0,0,-8.3,5.6,1);
    for(const s of sides)socket.screw(s*6.6,-6.5,5.2,1.15);
  }
  socket.finish();
  const rest=group(rotor);rest.rotation.set(0,0,spread,'ZXY');
  const swing=group(rest),pivots=[];
  let parent=swing;
  for(const [i,len] of lengths.entries()){
    const pivot=group(parent,0,lengths[i-1]??0,0);
    fingerLink(pivot,name,i,len);
    pivots.push(pivot);
    parent=pivot;
  }
  rig.fingers[name]={mount,rotor,rest,swing,pivots,lengths};
  const [base,mid,tip]=pivots;
  rig.cable(rose,.46,[
    [rotor,0,-6,5.6],[base,0,6,5.2],[base,0,lengths[0]-6,5.2],
    [mid,0,6,5],[mid,0,lengths[1]-5,5],[tip,0,5,4.5],[tip,0,lengths[2]-7,4.5]
  ]);
  for(const s of sides){
    const guide=thumb?[rig.root,28+s*8,4,28]:[mount,s*6.6,-6.5,6];
    rig.cable(cord,.39,[guide,[base,s*5.1,9,4.6],[base,s*4.7,lengths[0]-8,3.1]]);
  }
}


// Numbered white horns on the exposed palm. Each column drives one MCP.
// Only the palm bank is visible on this section of the prototype.
function makeServo(rig,frame,id,x,y){
  frame.plate(polymer,x,y,0,17.5,23,25,1.3);
  frame.plate(graphite,x,y,13,17.7,22,2,1);
  frame.pin(black,x,y,15,7,3);
  frame.pin(steel,x,y,17,3,2);
  for(const s of sides){
    frame.box(black,x+s*8.7,y,1,1,19,14);
    frame.box(0x9a5725,x+s*8.9,y,1,.8,14,7);
    frame.box(polymer,x+s*9.4,y,1,.3,13,5.2);
    frame.box(brass,x+s*9.6,y,0,.2,10,.65);
  }
  const hub=group(rig.root,x,y,18);
  rig.hubs.set(id,hub);
  const p=new Part(hub);
  p.pin(0xbfc2c3,0,0,0,8.65,1.2,'z',40);
  p.pin(0xe0e1df,0,0,.64,8.6,.24,'z',40);
  for(let i=0;i<4;i++){
    const a=i*halfPI;
    for(let j=0;j<4;j++){
      const r=3.3+j*1.3;
      p.pin(edge,r*Math.cos(a),r*Math.sin(a),.79,.36,.12,'z',8);
    }
  }
  p.pin(edge,0,0,1,1.94,.75);
  p.pin(black,0,0,1.48,1.4,.32);
  for(const a of [0,halfPI])p.box(steel,0,0,1.68,1.9,.3,.1,a);
  p.box(0xfffdf4,0,-4.7,1,7.6,4.55,.28);
  // Two stamped digits, also legible without a texture or external font.
  const segments=[[0,1.45,1.6,.38],[.82,.73,.38,1.45],[.82,-.73,.38,1.45],
    [0,-1.45,1.6,.38],[-.82,-.73,.38,1.45],[-.82,.73,.38,1.45],[0,0,1.6,.38]];
  const digits=String(id);
  [...digits].forEach((digit,i)=>{
    for(const j of ['012345','12','01643','01623','5612','05623','056432','012','0123456','012356'][digit]){
      const [dx,dy,w,h]=segments[j];
      p.box(graphite,dx+(i-(digits.length-1)/2)*2.8,dy-4.7,1.18,w,h,.12);
    }
  });
  p.pin(brass,6,0,1,.64,.6);
  p.finish();
  return hub;
}

function makeChassis(rig){
  const p=new Part(rig.root);
  p.plate(polymer,0,36,-14,81,70,5,6);
  p.plate(graphite,0,37,-17,69,60,1.6,6);
  for(const s of sides){
    for(const y of [13,38]){
      p.box(0x995425,s*41.1,y,1,.5,20,10);
      p.box(polymer,s*41.4,y,1,.3,19,8.5);
      p.box(brass,s*41.6,y,-1.7,.2,18,1.6);
      for(let i=0;i<4;i++)p.box(steel,s*41.6,y-5+i*3,2,.2,1.6,2.3);
    }
    p.pin(steel,s*41,57,1,2,1.3,'x');
    p.pin(black,s*41.8,57,1,1,.4,'x',6);
  }
  for(const x of [-30,-10,10,30]){
    p.plate(edge,x,39,-18,9,46,1,4);
    p.box(black,x,39,-18.65,4,37,.6);
    for(const y of [13,65])p.screw(x,y,-19);
  }
  p.plate(polymer,0,65,1,82,8,26,2);
  p.plate(graphite,0,64,14,82,5,2,1.5);
  for(const x of [-40,-20,0,20,40]){
    p.box(graphite,x,33,1,1.8,64,29);
    p.pin(steel,x,34,15.6,.86,62,'y');
    p.screw(x,64,16.4,1.5);
  }
  for(const name of FINGERS.slice(1)){
    const [x,y]=layout[name], [,left,right]=drives[name];
    const top={index:46,middle:54,ring:44,pinky:38}[name];
    for(const s of sides){
      const id=s===-1?left:right;
      const hub=makeServo(rig,p,id,x,top-(id===14||id===13||id===12||id===10?25:0));
      const exit=x+s*8.9;
      rig.cable(cord,.34,[[hub,6,0,1.6],[rig.root,exit,hub.position.y+8,20.6],
        [rig.root,exit,61,20.4],[rig.root,x+s*6.6,y-6.5,18]]);
    }
  }

  // Thumb support, sheaths, bundled servo leads and slotted wrist clevis.
  p.plate(graphite,33,6,7,24,18,28,4,-.22);
  p.plate(polymer,35,6,18,23,15,9,3);
  for(const s of sides){
    p.screw(35+s*9,5,23.5);
    p.hose(0xa6bbca,1.05,[[12+s*5,-13,13],[18+s*9,-3,23],[28+s*8,4,28]]);
    p.plate(polymer,s*19,-18,0,12,42,25,5);
    p.pin(edge,s*20,-15,0,11,12,'x');
    p.pin(steel,s*26,-15,0,6,1.2,'x');
    p.pin(black,s*26.8,-15,0,4.1,.7,'x',6);
    p.pin(steel,s*17,-29,14,1.1,26,'y');
    p.hose(steel,.48,[[s*40,60,14],[s*42,2,14],[s*20,-11,15],[s*13,-37,16]]);
  }
  p.plate(graphite,0,-6,-3,54,18,27,6);
  p.plate(polymer,0,-25,-9,40,32,10,4);
  p.pin(graphite,0,-14,12,16,4,'z',36);
  p.plate(graphite,0,-24,12,31,25,4,4);
  p.plate(black,0,-22,14.1,9,26,.9,3);
  for(const s of sides){
    for(const y of [-5,-23,-34])p.screw(s*12,y,14.5,2.1);
    p.hose(0x8597a1,.84,[[s*11,-40,15],[s*7,-29,16],[s*2,-17,16]]);
  }
  for(const y of [-14,-19])p.pin(steel,0,y,15.7,1,12,'x');
  for(const [i,color] of [0x592b1d,0xc03624,0xf5a438,0x72271b,0xe36823,0xe9b33b].entries()){
    const dx=i*1.7;
    p.hose(color,.82,[[-19+dx,6,11],[-13+dx,4,17],[-7+dx,1,19],[dx,-4,14],[dx,-10,6]]);
  }
  p.finish();
}

export function createHandRig(){
  const cables=[];
  const rig={
    root:new THREE.Group(),fingers:{},hubs:new Map(),pickables:[],
    cable(color,radius,points){
      for(let i=1;i<points.length;i++){
        const anchor=([link,...xyz])=>({link,point:vector(...xyz)});
        cables.push({a:anchor(points[i-1]),b:anchor(points[i]),radius,color});
      }
    }
  };
  makeChassis(rig);
  for(const name of FINGERS)makeFinger(rig,name);
  rig.root.traverse(o=>{if(o.userData.finger)rig.pickables.push(o);});

  // Each span ends at a real guide in a moving link's local coordinates.
  const spans=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,7),
    new THREE.MeshStandardMaterial({roughness:.62}),cables.length);
  spans.frustumCulled=false;
  rig.root.add(spans);
  cables.forEach((c,i)=>spans.setColorAt(i,new THREE.Color(c.color)));
  const a=vector(),b=vector(),axis=vector(0,1,0),delta=vector(),obj=new THREE.Object3D();
  const inverse=new THREE.Matrix4();
  rig.updateCables=()=>{
    inverse.copy(rig.root.matrixWorld).invert();
    cables.forEach((c,i)=>{
      a.copy(c.a.point).applyMatrix4(c.a.link.matrixWorld).applyMatrix4(inverse);
      b.copy(c.b.point).applyMatrix4(c.b.link.matrixWorld).applyMatrix4(inverse);
      delta.subVectors(b,a);
      obj.position.lerpVectors(a,b,.5);
      obj.scale.set(c.radius,delta.length()+.25,c.radius);
      obj.quaternion.setFromUnitVectors(axis,delta.normalize());
      obj.updateMatrix();
      spans.setMatrixAt(i,obj.matrix);
    });
    spans.instanceMatrix.needsUpdate=true;
  };
  applyHandPose(rig,{},[]);
  return rig;
}
