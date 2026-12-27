import test from 'node:test';
import assert from 'node:assert/strict';
import {settings} from '../core.js';
import {correctionLabel,createBadgeTracker,feedbackAllowed,createToastController} from '../feedback.js';
test('notification defaults migrate existing saved settings',()=>{
 const s=settings({history:20,minLength:.95});
 for(const k of ['notifyCorrections','notifyClean','notifyErrors','showBadges'])assert.equal(s[k],true);
 assert.equal(s.history,20);assert.equal(s.minLength,.95);
});
test('individual notification toggles and master switch',()=>{
 const s=settings({notifyClean:false});
 assert.equal(feedbackAllowed(s,'clean'),false);
 assert.equal(feedbackAllowed(s,'success'),true);
 assert.equal(feedbackAllowed(settings({notifyErrors:false}),'error'),false);
 assert.equal(feedbackAllowed(settings({enabled:false}),'success'),false);
});
test('singular and plural correction text are accurate',()=>{
 assert.equal(correctionLabel(1,.995),'1 paragraph corrected · 100% length retained');
 assert.equal(correctionLabel(3,1.02),'3 paragraphs corrected · 102% length retained');
});
test('badges match only exact corrected text, message object and swipe',()=>{
 const t=createBadgeTracker(),m={};
 const old={message:m,swipe:0,text:'Original'};
 assert.equal(t.get(old),null);
 t.record(old,{edits:[{}],text:'Corrected',ratio:1});
 assert.equal(t.get(old),null);
 const updated={...old,text:'Corrected'};
 assert.equal(t.get(updated).count,1);
 assert.equal(t.get({...updated,swipe:1}),null);
 assert.equal(t.get({...updated,message:{}}),null);
 assert.equal(t.get({...updated,text:'Edited by user'}),null);
});
test('undo restores prior badge or removes first correction',()=>{
 const t=createBadgeTracker(),snap={message:{},swipe:0,text:'original'};
 const previous=t.record(snap,{edits:[{}],text:'one',ratio:1});
 assert.equal(previous,null);
 const next={...snap,text:'one'};
 const prev2=t.record(next,{edits:[{},{}],text:'two',ratio:1});
 assert.equal(t.get({...snap,text:'two'}).count,2);
 t.restore(next,prev2);assert.equal(t.get(next).count,1);
 t.restore(snap,previous);assert.equal(t.get(next),null);
});
test('toast uses inert text, replaces old toast and dismisses on timer',()=>{
 const nodes=[];
 const el=()=>({children:[],textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v},append(...a){this.children.push(...a)},remove(){this.removed=true}});
 const doc={createElement:el,body:{append(n){nodes.push(n)}}};
 let cb;const controller=createToastController(doc,{setTimer:f=>{cb=f;return 1},clearTimer:()=>{}});
 controller.show('success','<img>');assert.equal(nodes[0].children[1].textContent,'<img>');assert.equal(nodes[0].attrs.role,'status');
 controller.show('error','fail');assert(nodes[0].removed);assert.equal(nodes[1].attrs.role,'alert');cb();assert(nodes[1].removed);
});
