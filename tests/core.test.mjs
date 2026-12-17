import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MAPPING,validateMapping,toWire,fromWire,emptyPose,
  toDisplayPercent,fromDisplayPercent,gesturePose,buildPresetTask,
  PRESET_TASKS,validateSequence,validateRecords,LineDecoder
} from '../dist/js/core.js';

test('mapping applies calibrated travel and inversion in both directions',()=>{
  const m={...DEFAULT_MAPPING[0],min:20,max:80,invert:true};
  assert.deepEqual(toWire([m],{[m.id]:25}),[[1,650]]);
  assert.equal(fromWire(m,650),25);
  assert.deepEqual(toWire([m],{[m.id]:200}),[[1,200]]);
});

test('16-channel tendon mapping validates and handles signed move neutral at 500',()=>{
  assert.equal(validateMapping(DEFAULT_MAPPING).length,16);
  const open=emptyPose(DEFAULT_MAPPING);
  assert.equal(open['thumb-turn'],0);
  assert.equal(open['thumb-move'],50);
  assert.equal(toDisplayPercent('move',open['thumb-move']),0);
  assert.equal(fromDisplayPercent('move',-50),0);
  assert.equal(fromDisplayPercent('move',50),100);
  const wire=new Map(toWire(DEFAULT_MAPPING,open));
  assert.equal(wire.get(1),0);
  assert.equal(wire.get(4),500);
  assert.equal(wire.get(7),500);
  assert.equal(wire.get(16),500);
});

test('mapping rejects duplicate hardware IDs, conflicting joints and invalid ranges',()=>{
  for(const mutate of [
    m=>m[1].servo=1,
    m=>m[0].min=100,
    m=>m[4].joint='turn',
    m=>m[2].finger='bad'
  ]){
    const m=structuredClone(DEFAULT_MAPPING);
    mutate(m);
    assert.throws(()=>validateMapping(m));
  }
  assert.throws(()=>validateMapping([...DEFAULT_MAPPING,{...DEFAULT_MAPPING[4],id:'index-flex',servo:17,joint:'flex'}]));
});

test('gesture maps to 16 tendon channels and arbitrary legacy IDs',()=>{
  const p=gesturePose(DEFAULT_MAPPING,'demo1');
  assert.equal(p['thumb-turn'],100);
  assert.equal(p['thumb-curl'],100);
  assert.equal(p['thumb-curl2'],60);
  assert.equal(p['index-curl'],0);
  assert.equal(p['middle-curl'],80);
  assert.equal(p['middle-curl2'],70);
  assert.equal(p['middle-move'],50);

  const custom=[{...DEFAULT_MAPPING[4],id:'custom-index',joint:'base'},{...DEFAULT_MAPPING[10],id:'custom-ring',joint:'curl'}];
  assert.deepEqual(gesturePose(custom,'peace'),{'custom-index':0,'custom-ring':80});
});

test('all preset tasks build valid sequences matching active 16-channel map',()=>{
  for(const t of PRESET_TASKS){
    const seq=buildPresetTask(DEFAULT_MAPPING,t.id);
    const validated=validateSequence(seq,DEFAULT_MAPPING);
    assert.ok(validated.frames.length>=4);
  }
});

test('sequence imports must match the active channel map exactly',()=>{
  const pose=gesturePose(DEFAULT_MAPPING,'peace');
  assert.equal(validateSequence({frames:[{pose,duration:800}]},DEFAULT_MAPPING).frames.length,1);
  for(const f of [
    {pose:{},duration:800},
    {pose,duration:-1},
    {pose:{...pose,extra:0},duration:800},
    {pose:{...pose,'thumb-turn':NaN},duration:800}
  ]) assert.throws(()=>validateSequence({frames:[f]},DEFAULT_MAPPING));
});

test('saved pose records validate and preserve all 16 tendon channels',()=>{
  const p={...emptyPose(DEFAULT_MAPPING),'index-move':80,'index-curl2':65};
  const recs=validateRecords([{name:'食指右摆30%碰中指',pose:p,createdAt:'2026-12-17 11:18:00'}],DEFAULT_MAPPING);
  assert.equal(recs.length,1);
  assert.equal(recs[0].name,'食指右摆30%碰中指');
  assert.equal(toDisplayPercent('move',recs[0].pose['index-move']),30);
  assert.equal(recs[0].pose['index-curl2'],65);
  assert.equal(recs[0].pose['thumb-move'],50);
  assert.throws(()=>validateRecords('bad',DEFAULT_MAPPING));
  assert.throws(()=>validateRecords([{name:'bad',pose:{unknown:1}}],DEFAULT_MAPPING));
});

test('CDC decoder tolerates fragmented/multiple lines and recovers after malformed/oversized lines',()=>{
  const messages=[];
  const d=new LineDecoder(m=>messages.push(m));
  d.push('{"type":"sta');
  d.push('te"}\nno-json\n{"x":2}\r\n');
  d.push('x'.repeat(4100)+'\n{"ok":true}\n');
  assert.deepEqual(messages,[{type:'state'},{x:2},{ok:true}]);
});
