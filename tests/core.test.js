import test from 'node:test';
import assert from 'node:assert/strict';
import {settings,splitParagraphs,applyPatches,makeRequest,snapshot,isCurrent,commit,extractContext} from '../core.js';
const original='*Mira finds the new student impossibly magnetic and looks at him with overwhelming admiration.*\n\n"Please open your book to page twelve."\n\n*The teacher writes the assignment on the board.*';
const replacement='*Mira raises one eyebrow at the new student, then looks down at her open notebook.*';
const patch=(id=1,extra={})=>({id,category:'favoritism',severity:3,reason:'Unearned fascination',replacement,...extra});
const json=(...patches)=>JSON.stringify({patches});
test('only touched paragraph changes; original separators, dialogue and ending survive',()=>{
  const r=applyPatches(original,json(patch()));
  assert.equal(r.text,replacement+original.slice(original.indexOf('\n\n')));
  assert.equal(r.edits.length,1);
  assert(r.ratio>=.9);
});
test('no-op leaves everything exact',()=>assert.equal(applyPatches(original,json()).text,original));
test('CRLF, spaces and blank lines preserved',()=>{
 const text=original.replaceAll('\n','\r\n').replaceAll('\r\n\r\n','\r\n  \r\n\r\n');
 assert.equal(applyPatches(text,json(patch())).text,replacement+text.slice(text.indexOf('\r\n')));
});
test('invalid, truncated and empty JSON rejected',()=>{
 for(const raw of ['{"patches":[','', '{}','{"patches":null}','Here is the corrected response'])assert.throws(()=>applyPatches(original,raw));
});
test('duplicate, missing and disabled categories fail closed',()=>{
 assert.throws(()=>applyPatches(original,json(patch(),patch())));
 assert.throws(()=>applyPatches(original,json(patch(99))));
 assert.throws(()=>applyPatches(original,json(patch()),{favoritism:false}));
});
test('truncated replacement and shortened response rejected',()=>{
 assert.throws(()=>applyPatches(original,json(patch(1,{replacement:'*Mira raises one eyebrow at the student, then looks down at her'}))));
 assert.throws(()=>applyPatches(original,json(patch(1,{replacement:'*Mira looks down.*'}))));
});
test('replacing entire message with disproportionately short fragments rejected',()=>{
 const t='*'+('She looks at the door and sighs. '.repeat(8)).trim()+'*';
 const small='*'+('She looks at the door and sighs. '.repeat(6)).trim()+'*';
 assert.throws(()=>applyPatches(t,json(patch(1,{replacement:small}))));
});
test('protect code, HUD and reasoning across paragraphs',()=>{
 const t='<think>private\n\nmore thoughts</think>\n\n    ```js\ncode\n\nmore code\n```\n\nHP: 100\n\n'+original;
 const {paragraphs}=splitParagraphs(t);
 assert(paragraphs.slice(0,5).every(p=>p.protected));
 assert(!paragraphs[5].protected);
 assert.throws(()=>applyPatches(t,json(patch(1))));
});
test('gentle mode ignores low severity, strict permits subtle valid patch',()=>{
 const p=patch(1,{severity:1});
 assert.equal(applyPatches(original,json(p),{sensitivity:'gentle'}).text,original);
 assert.notEqual(applyPatches(original,json(p),{sensitivity:'strict'}).text,original);
});
test('valid fenced JSON permitted',()=>assert.equal(applyPatches(original,'```json\n'+json(patch())+'\n```').edits.length,1));
test('settings clamp invalid extremes and keep defaults',()=>{
 const s=settings({history:200,maxTokens:0,minLength:.1,mode:'bad'});
 assert.equal(s.history,40);assert.equal(s.maxTokens,512);assert.equal(s.minLength,.7);assert.equal(s.mode,'apply');
});
test('editor request includes history, category definitions, paragraphs without requiring a full rewrite',()=>{
 const r=JSON.parse(makeRequest(original,[{text:'I am better than all of you.'}],{name:'Mira'},{attraction:false}));
 assert.equal(r.paragraphs.length,3);assert.equal(r.character.name,'Mira');
 assert(!r.categories.some(c=>c.category==='attraction'));
});
function mock(){
 const m={mes:original,swipe_id:1,swipes:['other',original],extra:{reasoning:'do not change'}};
 return {chat:[{is_user:true,mes:'Hello'},m],chatId:'a',updateMessageBlock(){},async saveChat(){}};
}
test('commit updates active swipe only, retains reasoning and other swipes',async()=>{
 const c=mock(),s=snapshot(c,1);await commit(c,s,replacement);
 assert.equal(c.chat[1].mes,replacement);assert.equal(c.chat[1].swipes[0],'other');assert.equal(c.chat[1].swipes[1],replacement);assert.equal(c.chat[1].extra.reasoning,'do not change');
});
test('chat switch, message edit and swipe change reject stale output',async()=>{
 for(const change of [c=>c.chatId='b',c=>c.chat[1].mes='edited',c=>c.chat[1].swipe_id=0,c=>c.chat=[...c.chat]]){
  const c=mock(),s=snapshot(c,1);change(c);assert(!isCurrent(c,s));await assert.rejects(commit(c,s,replacement));
 }
});
test('save failure rolls back text and swipe',async()=>{
 const c=mock(),s=snapshot(c,1);c.saveChat=async()=>{throw Error('save failed')};
 await assert.rejects(commit(c,s,replacement));assert.equal(c.chat[1].mes,original);assert.equal(c.chat[1].swipes[1],original);
});
test('user/system messages never eligible; bounded recent context',()=>{
 const c=mock();assert.equal(snapshot(c,0),null);
 const data=extractContext(c,1,{history:2});assert.equal(data.history.length,1);assert.equal(data.history[0].text,'Hello');
});
