import * as THREE from '../vendor/three.module.js';
import {FINGERS,clamp,neutralValue} from './core.js';

// Palm facing +Z, fingertips +Y, thumb on the viewer's right. Dimensions
// estimated from the back and side photographs. Travel is a video-based preview.
const layout = {
  //             x   y   z   rest spread    segment lengths
  thumb:  [     36, 13, 26, -.85,          [51, 29, 20]],
  index:  [     30, 76,  5, -.045,         [44, 26, 16]],
  middle: [     10, 80,  5,  .024,         [47, 27, 17]],
  ring:   [    -10, 76,  5,  .085,         [44, 25, 16]],
  pinky:  [    -30, 69,  5,  .135,         [38, 21, 14]]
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
    // Keep each rear guide on the bisector as the line wraps the bearing.
    f.guides[0].rotation.x=-f.pivots[1].rotation.x/2;
    f.guides[1].rotation.x=-f.pivots[2].rotation.x/2;
    if(thumb){
      const turn=v.turn??v.opposition??0;
      // Opposition reorients the whole hinge plane before MCP flexion.
      f.rotor.rotation.y=-.93-turn*.0064;
      // The opposed MCP folds on an oblique plane. Deep flexion carries
      // the thumb over the folded fingers, while a pinch stays closer in.
      f.rest.rotation.z=layout.thumb[3]+turn*(.0042-.0048*(base/100)**2);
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
  // Side profile in (height, depth), extruded along the bearing axis.
  profile(color,x,width,points){
    const shape=new THREE.Shape(points.map(([y,z])=>new THREE.Vector2(-z,y)));
    const g=new THREE.ExtrudeGeometry(shape,{depth:width-.5,bevelSize:.25,
      bevelThickness:.25,bevelSegments:1});
    this.add(g,color,x-(width-.5)/2,0,0,0,halfPI);
  }
  screw(x,y,z,r=1.45,face=1){
    this.pin(steel,x,y,z,r,1,'z',12);
    this.pin(black,x,y,z+face*.53,r*.52,.12,'z',6);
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
    part.pin(polymer,x+s*.53,y,0,r*.94,.24,'x');
    part.pin(steel,x+s*.72,y,0,r*.72,.24,'x');
    part.pin(graphite,x+s*.86,y,0,r*.63,.15,'x');
    if(r===5)part.pin(steel,x+s,y+1.8,0,.78,.35,'x',10);
  }
}

function fingerLink(parent,finger,index,length){
  const p=new Part(parent,finger,['base','middle','tip'][index]);
  const thumb=finger==='thumb',w=thumb?12:10;
  const r=[5,4.8,4.3][index];
  const L=length;
  if(index===2){
    // The distal shell narrows towards a rounded, slightly inclined nose.
    const outline=new THREE.Shape(),a=w/2-.25;
    outline.moveTo(-a,0);outline.lineTo(a,0);outline.lineTo(a,L-5);
    outline.quadraticCurveTo(a,L,a-4,L);outline.lineTo(-a+4,L);
    outline.quadraticCurveTo(-a,L,-a,L-5);
    const nose=new THREE.ExtrudeGeometry(outline,{depth:7.7,curveSegments:5,
      bevelThickness:.25,bevelSize:.25,bevelSegments:1});
    const v=nose.attributes.position;
    for(let i=0;i<v.count;i++){
      const t=Math.max(0,(v.getY(i)-L+5)/5);
      v.setZ(i,(v.getZ(i)-3.85)*(1-.54*t)+t);
    }
    nose.computeVertexNormals();
    p.add(nose,graphite,0,0,0);
    p.pin(brass,0,L-5,4,1.35,.6);
    p.pin(black,0,L-5,4.36,.6,.2,'z',6);
    p.screw(0,L-5,-4.15,1.6,-1);
    for(const s of sides)p.pin(black,s*w/2,L*.45,1.5,.96,.4,'x');
  }else{
    const base=index===0;
    const heel=base ? (thumb?10:8) : 5;
    const lug=L-(thumb?13:10);
    const profile=base
      ? [[2,-heel],[L-3,-4.7],[L-1,3.8],[lug+5,4.3],[lug+1,8.6],
         [lug-1,8.6],[lug-2.5,7.1],[lug-2.5,4],[L*.45,4.5],[6,heel],[2,heel]]
      : [[2,-4.4],[L*.42,-5.4],[L-4,-4.1],[L-1,4],[L-7,4.1],
         [L-8,6],[7,6],[6,4.3],[2,4]];
    // Side cheeks straddle a recessed centre channel on the back.
    p.profile(polymer,0,w-3.6,[[2,-4],[L-2,-4],[L-2,3.5],[2,3.5]]);
    for(const s of sides){
      const x=s*(w/2-1.3);
      p.profile(graphite,x,2.6,profile);
      p.pin(graphite,x,L,0,4.65,2.6,'x');
      const pins=base ? [[lug,6.9],[lug+1,-2.5],[L-2,-3.8]]
        : [[8,4.5],[L-9,4.5],[L*.48,-3.5]];
      for(const [y,z] of pins)p.pin(steel,s*w/2,y,z,.83,.62,'x',12);
    }
    if(base){
      const shape=new THREE.Shape();
      shape.moveTo(-7,3);shape.lineTo(7,3);shape.lineTo(5,L-3);
      shape.lineTo(1.3,L-3);shape.lineTo(1.3,L*.46);
      shape.lineTo(-1.3,L*.46);shape.lineTo(-1.3,L-3);shape.lineTo(-5,L-3);
      p.extrude(shape,graphite,0,0,-4.7,2.3);
      p.pin(black,0,L*.7,-5.88,2.5,.35);
      p.screw(0,L*.7,-6.1,1.3,-1);
      p.pin(steel,0,lug,6.9,.65,w,'x');
    }else{
      p.box(black,0,L/2,-4.15,2,L-4,.5);
      if(!thumb&&finger!=='pinky'){
        p.plate(0xeee9dc,0,L-8,-5.84,7,5.8,.35,.65,-.08);
        // Small tape tags carried by the links, not interactive channel labels.
        for(const dy of [-1,0,1])p.box(edge,dy*.35,L-8+dy,-6.07,2.5+dy,.32,.16,.12);
      }
    }
    for(const y of [7,L-6])p.pin(steel,0,y,4.6,.5,w-1,'x',10);
  }
  if(thumb&&index===0){
    const coil=Array.from({length:105},(_,i)=>{
      const angle=i*Math.PI*.5;
      return [4.5+.72*Math.cos(angle),3+i*.31,-10+i*.047+.72*Math.sin(angle)];
    });
    p.hose(0x86715a,.24,coil);
  }
  bearing(p,0,r,w+.6);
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
    socket.plate(polymer,0,-8,-3.5,18,11,28,2);
    socket.pin(graphite,0,0,-5,6.1,10);
    socket.pin(steel,0,0,-10.5,4.7,1);
    socket.pin(black,0,0,-11,4.3,.5);
    socket.pin(steel,0,0,-11.4,3.38,.5);
    socket.pin(graphite,0,0,-11.7,3.1,.4);
    socket.box(0xeae6d5,0,-7,-17.8,18.6,.8,.62);
    socket.box(0xeae6d5,0,-7,10.8,18.6,.8,.62);
    for(const s of sides){
      socket.pin(steel,s*1.65,0,-12,.76,.52);
      socket.pin(black,s*4.8,-10,-17.7,1.36,.6);
      socket.box(0xeae6d5,s*9.2,-7,-3.5,.5,.8,28.8);
      socket.pin(0xbac9c6,s*6.6,-5,12,.95,7,'y');
      socket.screw(s*6.6,-6.5,10.9,1.15);
    }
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
  const thread=name==='index'?rose:0xe2d97d;
  rig.cable(thread,.42,[
    [rotor,0,-6,thumb?5.6:12],[base,0,6,8.4],[base,0,lengths[0]-6,5.2],
    [mid,0,6,5],[mid,0,lengths[1]-5,5],[tip,0,5,4.5],[tip,0,lengths[2]-5,4.5]
  ]);
  // A return line runs up the rear slot and over both distal bearings.
  const pip=group(mid),dip=group(tip);
  rig.fingers[name].guides=[pip,dip];
  rig.cable(thread,.48,[[base,0,lengths[0]*.46,-5.6],[base,0,lengths[0]-3,-6.2],
    [pip,0,0,-6.9],[mid,0,3,-5.7],[mid,0,lengths[1]-7,-5.5]]);
  rig.cable(0xeae6d5,.53,[[mid,0,lengths[1]-7,-5.5],[mid,0,lengths[1]-2,-5.2],
    [dip,0,0,-6.2],[tip,0,3,-4.7],[tip,0,lengths[2]-5,-4.45]]);
  for(const s of sides){
    const guide=thumb?[rig.root,30+s*4,30,25]:[mount,s*6.6,-2,12];
    rig.cable(cord,.39,[guide,[base,s*(thumb?6:5),lengths[0]-(thumb?13:10),6.9]]);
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

// The eight black covers on the back belong to the same palm servos
// as the white horns. Their three-wire leads exit towards the wrist.
function makeBack(p){
  const leads=[0xffb022,0xde3826,0x673926];
  for(const name of FINGERS.slice(1)){
    const [x,y]=layout[name],s=Math.sign(x);
    const cx=x+s*4;
    const top=y-23;
    p.plate(polymer,x,(y-11)/2,-13,18.2,y-8,3.6,2);
    p.plate(graphite,x-s*4,(y-12)/2,-15.4,6.8,y-9,2.3,2);
    for(const offset of [-5,5])p.pin(black,x+offset,y-15,-15.3,1.4,1.2);
    for(const row of [0,1]){
      const cy=top-row*24;
      p.plate(black,cx,cy,-15.9,9.6,21.7,4.1,1.1);
      p.plate(graphite,cx,cy,-18.2,8.5,20.6,1.4,.8);
      p.pin(polymer,cx,cy,-19,.8,.45);
      for(const dx of [-3.45,3.45]){
        for(const dy of [-9.4,9.4])p.screw(cx+dx,cy+dy,-19,.77,-1);
      }
      const outer=Math.abs(x)>20;
        const end=s*((outer?15:5)+row*3);
      for(const [i,color] of leads.entries()){
        const dx=(i-1)*.96;
        const z=-20-row*1.7;
        const run=[[cx+dx,cy-10,-17.6],[cx+dx,cy-12,z]];
        if(name==='middle'&&row===1){
          // Loop back up the thumb-side gap, as on the exposed harness.
          run.push([21+dx,cy-15,z],[22+dx,48,z],[18+dx,62,z],[12+dx,54,z-2],[9+dx,21,z-2]);
        }else if(outer){
          run.push([s*27+dx,cy-14,z],[s*20+dx,cy-17,z],[end+dx,7,z]);
        }else{
          run.push([cx+dx,cy-15,z],[end+dx,cy-18,z]);
        }
        run.push([end+dx,2,-18],[end+dx,-8,-12]);
        p.hose(color,.54,run);
      }
    }
  }
  for(const s of sides){
    p.pin(steel,s*10,1,-19,.8,16,'x');
    p.screw(s*24,54,-17,1.85,-1);
    p.hose(0xe3dfd3,.54,[[s*24,54,-18],[s*24,32,-18],[s*22,11,-19],
      [s*16,-7,-21],[s*19,-32,-19],[s*21,-40,-12]]);
    for(const [i,color] of leads.entries()){
      p.hose(color,.68,[[s*10+i,0,-16],[s*9+i,-9,-17],[s*9+i,-25,-16],[s*13+i,-39,-15]]);
    }
  }
  // Wrist yoke, two cable windows, transverse pins and central tie.
  p.plate(polymer,0,-7,-16.5,37,14,5,4);
  p.pin(graphite,0,-16,-17,13,5);
  p.plate(polymer,0,-21,-18,27,14,4,3);
  for(const s of sides){
    p.screw(s*15,-5,-19.4,2.1,-1);
    p.plate(polymer,s*16,-29,-18,7,22,4,2,s*.16);
    p.pin(black,s*13,-22,-20,1.7,1);
  }
  p.plate(polymer,0,-32,-17,4,17,6,1);
  p.plate(polymer,0,-39,-17,40,4,6,1);
  for(const y of [-15,-24]){
    p.plate(black,0,y,-20.2,15,2.4,.8,1);
    p.pin(steel,0,y,-20.7,.5,13,'x');
  }
  p.hose(0xae8661,.61,[[0,-14,-21],[0,-24,-21.5],[0,-38,-20]]);
}

function makeChassis(rig){
  const p=new Part(rig.root);
  makeBack(p);
  for(const s of sides){
    const high=s===1?46:38;
    for(const y of [high-25,high]){
      p.box(polymer,s*41.1,y,0,1.2,22,24);
      p.box(graphite,s*41.8,y,1,.5,21,19);
      if(s<0){
        p.box(0xd49837,s*42.2,y,1,.5,20,10);
        p.box(black,s*42.5,y,2,.3,20,6.3);
        for(let i=0;i<5;i++)p.box(i?steel:0xc62f24,s*42.8,y-6+i*3,2,.25,1.7,3.4,.03);
      }else{
        for(const dy of [-7,7])p.box(polymer,s*42.2,y+dy,0,.55,1,22);
      }
    }
    p.pin(steel,s*41,high+14,1,2,1.3,'x');
    p.pin(black,s*41.8,high+14,1,1,.4,'x',6);
  }
  p.plate(polymer,0,59,1,82,6,26,2);
  p.plate(graphite,0,59,14,82,5,2,1.5);
  for(const x of [-40,-20,0,20,40]){
    p.box(graphite,x,30,1,1.8,58,29);
    p.pin(steel,x,31,15.6,.86,57,'y');
    p.screw(x,59,16.4,1.5);
  }
  for(const name of FINGERS.slice(1)){
    const [x,y]=layout[name], [,left,right]=drives[name];
    const top={index:46,middle:54,ring:44,pinky:38}[name];
    for(const s of sides){
      const id=s===-1?left:right;
      const hub=makeServo(rig,p,id,x,top-(id===14||id===13||id===12||id===10?25:0));
      const exit=x+s*8.9;
      rig.cable(cord,.34,[[hub,6,0,1.6],[rig.root,exit,hub.position.y+8,20.6],
        [rig.root,exit,61,20.4],[rig.root,x+s*6.6,y-6.5,17]]);
    }
  }

  // Thumb support, sheaths, bundled servo leads and slotted wrist clevis.
  p.plate(graphite,33,6,7,24,18,28,4,-.22);
  p.plate(polymer,35,6,18,23,15,9,3);
  p.plate(polymer,30,30,21,13,6,7,2);
  p.profile(polymer,41,6,[[-2,-10],[-4,9],[-3,25],[1,33],[9,35],
    [12,29],[6,19],[4,8],[10,-6],[8,-11]]);
  for(const [y,z] of [[4,-4],[7,28]]){
    p.pin(black,44,y,z,4.4,1,'x');
    p.pin(steel,44.7,y,z,2,1,'x');
    p.pin(black,45.3,y,z,.98,.4,'x',6);
  }
  p.hose(0xa6bbca,.95,[[25,0,22],[23,12,23],[26,29,25]]);
  for(const s of sides)p.pin(steel,30+s*4,30,25,1.35,1);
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
