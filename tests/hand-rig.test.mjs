import test from 'node:test';
import assert from 'node:assert/strict';
import {Raycaster,Vector3} from '../dist/vendor/three.module.js';
import {DEFAULT_MAPPING as mapping,emptyPose,gesturePose} from '../dist/js/core.js';
import {createHandRig,applyHandPose,dragChannels} from '../dist/js/hand-rig.js';

const rig=createHandRig();
const open=emptyPose(mapping);
function tip(name){
  const {pivots,lengths}=rig.fingers[name];
  return pivots[2].localToWorld(new Vector3(0,lengths[2],0));
}
function angles(){
  const result={};
  for(const [name,{rotor,swing,pivots}] of Object.entries(rig.fingers)){
    result[name+'-turn']=rotor.rotation.y;
    result[name+'-move']=swing.rotation.z;
    for(const [i,joint] of ['base','middle','tip'].entries())
      result[name+'-'+joint]=pivots[i].rotation.x;
  }
  return result;
}

test('CH1–16 actuate only the designated joints and can be reached by dragging',()=>{
  const ids=['thumb-turn',...['thumb','index','middle','ring','pinky']
    .flatMap(f=>['curl','curl2','move'].map(j=>f+'-'+j))];
  for(const [i,id] of ids.entries()){
    const [finger,joint]=id.split('-');
    assert.equal(mapping.find(m=>m.servo===i+1).id,id);
    applyHandPose(rig,open,mapping);
    const before=angles();
    applyHandPose(rig,{...open,[id]:100},mapping);
    const after=angles();
    const affected={curl:['middle','tip'],curl2:['base'],move:['move'],turn:['turn']}[joint];
    assert.deepEqual(Object.keys(after).filter(k=>after[k]!==before[k]),affected.map(j=>finger+'-'+j));
    for(const j of affected){
      const target=rig.pickables.find(o=>o.userData.finger===finger&&o.userData.joint===(j==='move'?'base':j));
      const channels=dragChannels(mapping,target.userData);
      assert.equal(channels[j==='move'?'x':'y'].servo,i+1);
    }
  }
});

test('palm view, video lateral sign and differential drive pairs',()=>{
  applyHandPose(rig,open,mapping);
  const names=['index','middle','ring','pinky'];
  const xs=['thumb',...names].map(f=>tip(f).x);
  assert.ok(xs.every((x,i)=>i===0||x<xs[i-1]));
  const pairs=[[10,15],[12,16],[11,13],[9,14]];
  for(const [i,name] of names.entries()){
    const pose={...open,[name+'-curl2']:50};
    applyHandPose(rig,pose,mapping);
    const center=tip(name).x;
    const before=new Map([...rig.hubs].map(([id,h])=>[id,h.rotation.z]));
    applyHandPose(rig,{...pose,[name+'-move']:0},mapping);
    assert.ok(tip(name).x>center);
    assert.deepEqual([...rig.hubs].filter(([id,h])=>h.rotation.z!==before.get(id)).map(([id])=>id),pairs[i]);
    applyHandPose(rig,{...pose,[name+'-move']:100},mapping);
    assert.ok(tip(name).x<center);
  }
});

test('percentages produce progressive flexion, fingertip opposition and repeatable opening',()=>{
  applyHandPose(rig,open,mapping);
  const start=tip('index');
  for(const name of Object.keys(rig.fingers)){
    let last=[0,0,0];
    for(const value of [25,50,75,100]){
      applyHandPose(rig,{...open,[name+'-curl']:value,[name+'-curl2']:value},mapping);
      const angles=rig.fingers[name].pivots.map(p=>p.rotation.x);
      assert.ok(angles.every((a,i)=>a>last[i]&&a<Math.PI*.55));
      last=angles;
    }
  }
  applyHandPose(rig,gesturePose(mapping,'ok'),mapping);
  assert.ok(tip('thumb').distanceTo(tip('index'))<8);
  applyHandPose(rig,gesturePose(mapping,'fist'),mapping);
  for(const name of ['index','middle','ring','pinky']){
    assert.ok(tip(name).y<rig.fingers[name].mount.position.y);
    assert.ok(tip(name).z>22);
  }
  applyHandPose(rig,open,mapping);
  assert.ok(tip('index').equals(start));
});

test('remapped and missing channels do not leave a stale pose or reuse curl for the base',()=>{
  applyHandPose(rig,gesturePose(mapping,'fist'),mapping);
  const custom=[{...mapping[4],id:'custom-curl'}];
  applyHandPose(rig,{'custom-curl':60},custom);
  const {pivots}=rig.fingers.index;
  assert.equal(pivots[0].rotation.x,0);
  assert.ok(pivots[1].rotation.x>0&&pivots[2].rotation.x>0);
  assert.equal(rig.fingers.thumb.pivots[1].rotation.x,0);
  assert.equal(dragChannels(custom,{finger:'index',joint:'base'}).y,undefined);
});

test('both palm and back expose the correct draggable distal link on all four fingers',()=>{
  applyHandPose(rig,open,mapping);
  for(const name of ['index','middle','ring','pinky']){
    const {pivots,lengths}=rig.fingers[name];
    const target=pivots[2].localToWorld(new Vector3(0,lengths[2]*.6,0));
    for(const side of [-1,1]){
      const start=target.clone().add(new Vector3(0,0,side*200));
      const ray=new Raycaster(start,new Vector3(0,0,-side));
      const [hit]=ray.intersectObjects(rig.pickables,false);
      assert.equal(hit.object.userData.finger,name);
      assert.equal(dragChannels(mapping,hit.object.userData).y.id,name+'-curl');
    }
  }
});

test('rear guides bisect each moving hinge and the closed thumb clears the middle knuckle',()=>{
  for(const gesture of ['open','ok','fist']){
    applyHandPose(rig,gesturePose(mapping,gesture),mapping);
    for(const {pivots,guides} of Object.values(rig.fingers)){
      guides.forEach((g,i)=>{
        assert.ok(Math.abs(g.rotation.x*2+pivots[i+1].rotation.x)<1e-6);
      });
    }
  }
  const middle=rig.fingers.middle.pivots[2].getWorldPosition(new Vector3());
  const thumbPad=rig.fingers.thumb.pivots[2].localToWorld(new Vector3(0,14,0));
  assert.ok(thumbPad.z-middle.z>8);
});
