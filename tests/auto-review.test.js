import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewScheduler} from '../auto-review.js';
function fixture({legacy=false}={}){
  let clock=0,seq=0,isBusy=false,active=false;
  const timers=new Map(), scans=[], notices=[];
  const c={chatId:'chat1',chat:[{is_user:true,mes:'hello'}]};
  if(!legacy)c.isGenerating=()=>active;
  const q=createReviewScheduler({
    getContext:()=>c,enabled:()=>true,blocked:()=>isBusy||active,
    review:i=>scans.push([i,c.chat[i].mes]),status:s=>notices.push(s),
    setTimer:(fn,ms)=>{timers.set(++seq,{fn,at:clock+ms});return seq;},
    clearTimer:id=>timers.delete(id),now:()=>clock,delay:10,maxWait:100
  });
  function tick(ms=10){const end=clock+ms;while(true){const ready=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!ready)break;clock=ready[1].at;timers.delete(ready[0]);ready[1].fn();}clock=end;}
  function add(text='NPC answer.'){c.chat.push({mes:text,swipe_id:0});return c.chat.length-1;}
  return {q,c,scans,notices,tick,add,active:v=>active=v,busy:v=>isBusy=v};
}
test('end before received still starts a review',()=>{
  const f=fixture();f.q.start('normal');f.q.end();f.q.receive(f.add(),'normal');f.tick();assert.equal(f.scans.length,1);
});
test('received before end waits for active generation then scans once',()=>{
  const f=fixture();f.q.start('normal');f.active(true);const i=f.add();f.q.receive(i,'normal');f.q.render(i,'normal');f.tick(30);assert.equal(f.scans.length,0);f.active(false);f.q.end();f.tick(20);assert.equal(f.scans.length,1);
});
test('duplicate received/render events during settle coalesce',()=>{
  const f=fixture();f.q.start('normal');const i=f.add();f.q.receive(i);f.q.render(i);f.q.receive(i);f.q.end();f.tick(50);assert.equal(f.scans.length,1);
});
test('text updated during streaming gets latest complete text',()=>{
  const f=fixture();f.q.start('normal');const i=f.add('partial');f.q.receive(i);f.c.chat[i].mes='Complete response.';f.tick();assert.equal(f.scans.length,0);f.tick();assert.deepEqual(f.scans,[[1,'Complete response.']]);
});
test('render-only fallback works for genuinely generated reply',()=>{
  const f=fixture();f.q.start('normal');const i=f.add();f.q.render(i);f.q.end();f.tick();assert.equal(f.scans.length,1);
});
test('render of pre-existing reply and quiet/dry-run events do not queue',()=>{
  const f=fixture();const i=f.add();f.q.render(i);f.q.start('normal',{},true);f.q.render(i);f.q.start('quiet');f.q.receive(i,'quiet');f.tick(20);assert.equal(f.scans.length,0);
});
test('dry-run during pending scan does not erase candidate',()=>{
  const f=fixture();f.q.start('normal');f.q.end();f.q.receive(f.add());f.q.start('normal',{},true);f.tick();assert.equal(f.scans.length,1);
});
test('changing chat or swipe invalidates queued review',()=>{
  for(const mutate of [f=>f.c.chatId='chat2',f=>f.c.chat[1].swipe_id=1,f=>f.c.chat=[...f.c.chat]]){
    const f=fixture();f.q.start('normal');f.q.receive(f.add());mutate(f);f.tick(20);assert.equal(f.scans.length,0);
  }
});
test('legacy Tavern waits for generation ended',()=>{
  const f=fixture({legacy:true});f.q.start('normal');f.q.receive(f.add());f.tick(30);assert.equal(f.scans.length,0);f.q.end();f.tick();assert.equal(f.scans.length,1);
});
test('a stopped or cancelled generation never scans',()=>{
  const f=fixture();f.q.start('normal');f.q.receive(f.add());f.q.cancel();f.tick(50);assert.equal(f.scans.length,0);
});
test('busy review waits up to limit without duplicate scans',()=>{
  const f=fixture();f.busy(true);f.q.receive(f.add());f.tick(120);f.busy(false);f.tick();assert.equal(f.scans.length,0);assert(f.notices.some(n=>n.includes('skipped')));
});
