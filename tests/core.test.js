import test from 'node:test';
import assert from 'node:assert/strict';
import {settings,splitParagraphs,applyPatches,makeRequest,reviewCues,planReview,textSegments,replaceRanges,normalizeRoleplayFormatting,snapshot,isCurrent,commit,extractContext} from '../core.js';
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
 const a=applyPatches(original,json(patch(1,{replacement:'*Mira raises one eyebrow at the student, then looks down at her'})));assert.equal(a.text,original);assert.equal(a.skipped.length,1);
 const b=applyPatches(original,json(patch(1,{replacement:'*Mira looks down.*'})));assert.equal(b.text,original);assert.equal(b.skipped.length,1);
});
test('replacing entire message with disproportionately short fragments rejected',()=>{
 const t='*'+('She looks at the door and sighs. '.repeat(8)).trim()+'*';
 const small='*'+('She looks at the door and sighs. '.repeat(6)).trim()+'*';
 const r=applyPatches(t,json(patch(1,{replacement:small})));assert.equal(r.text,t);assert.equal(r.skipped.length,1);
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

test('one unsafe paragraph does not block a safe patch',()=>{
 const r=applyPatches(original,json(patch(),patch(2,{replacement:'"No."'})));
 assert.equal(r.edits.length,1);assert.equal(r.skipped.length,1);
 assert(r.text.includes('"Please open your book to page twelve."'));
 assert(r.ratio>=.9&&r.ratio<=1.25);
});
test('short dialogue can change by a few words if overall length is safe',()=>{
 const text='“Yes.”\n\n'+('The class continued working quietly on its assignments. '.repeat(12)).trim();
 const r=applyPatches(text,json(patch(1,{replacement:'“No, I disagree.”'})));
 assert.equal(r.edits.length,1);assert.equal(r.skipped.length,0);assert(r.text.startsWith('“No, I disagree.”'));
});
test('global length budget keeps high severity edit and skips lower ones',()=>{
 const a='*'+('Mira reads the assignment silently. '.repeat(4)).trim()+'*';
 const b='*'+('Mira returns to her notes. '.repeat(4)).trim()+'*';
 const shortA='*'+('Mira reads the assignment silently. '.repeat(3)).trim()+'*';
 const shortB='*'+('Mira returns to her notes. '.repeat(3)).trim()+'*';
 const text=a+'\n\n'+b+'\n\n'+a;
 const r=applyPatches(text,json(patch(1,{replacement:shortA,severity:4}),patch(2,{replacement:shortB,severity:2})));
 assert.equal(r.edits.length,1);assert.equal(r.edits[0].id,1);assert.equal(r.skipped[0].id,2);assert(r.ratio>=.9);
});
test('global maximum still applies to expanded paragraphs',()=>{
 const text='“Yes.”';
 const r=applyPatches(text,json(patch(1,{replacement:'“No, I disagree.”'})));
 assert.equal(r.text,text);assert.equal(r.skipped.length,1);
});
test('length hints included in editor payload',()=>{
 const r=JSON.parse(makeRequest(original,[],{},{}));
 assert.equal(r.paragraphs[0].originalWords,original.split('\n\n')[0].split(/\s+/).length);
});

test('context cues surface indirect romantic coding, spectator jealousy, and favoritism across paragraphs',()=>{
 const t=['*The entire class falls silent in collective disbelief.*','*Mira blushes crimson, not from romance.*','"No, we have only just met."','*She remains breathless and flustered.*','*A classmate shakes with jealousy.*','*Another finds him fascinating.*','*The teacher opens a book.*'].join('\n\n');
 const cues=reviewCues(t);
 assert.deepEqual(cues.map(c=>c.id),[1,2,4,5,6]);
 assert(cues.find(c=>c.id===2).categories.includes('attraction'));
 assert(cues.find(c=>c.id===5).categories.includes('spotlight'));
 const r=JSON.parse(makeRequest(t,[],{},{}));
 assert.deepEqual(r.contextualReviewCues,cues);
 assert(r.instructions.some(i=>i.includes('cumulative bias')));
 assert(r.instructions.some(i=>i.includes('surrounding narration')));
});
test('context cues respect category toggles and protected text',()=>{
 const t='*She blushes.*\n\n<think>jealousy and fascination</think>\n\n*The entire class stares.*';
 assert.deepEqual(reviewCues(t,{attraction:false}),[{id:3,categories:['spotlight']}]);
 assert.deepEqual(reviewCues(t,{attraction:false,spotlight:false}),[]);
});
test('a contextual cue is not an automatic edit or a violation',()=>{
 const t='*Her cheeks flush in the heat as she greets her spouse.*';
 assert.equal(reviewCues(t).length,1);
 assert.equal(applyPatches(t,json()).text,t);
 assert.equal(applyPatches(t,json()).edits.length,0);
});
test('balanced mode allows multiple clear paragraphs while preserving neutral dialogue and word count',()=>{
 const a='*The entire class freezes in utter disbelief at his question.*';
 const b='*Mira flushes crimson and stammers in a breathless voice.*';
 const c='“No, we have only just met.”';
 const d='*The other student watches with envy and barely suppressed jealousy.*';
 const t=[a,b,c,d].join('\n\n');
 const r=applyPatches(t,json(
   patch(1,{category:'spotlight',severity:2,replacement:'*Two nearby students glance up briefly before returning to their notes.*'}),
   patch(2,{category:'attraction',severity:2,replacement:'*Mira pauses and turns back toward her open notebook.*'}),
   patch(4,{category:'spotlight',severity:2,replacement:'*The other student adjusts his chair and opens his textbook.*'})
 ));
 assert.deepEqual(r.edits.map(e=>e.id),[1,2,4]);
 assert(r.text.includes(c));
 assert(r.ratio>=.9&&r.ratio<=1.25);
});

test('mixed dialogue and narration may exchange starting and ending emphasis boundaries',()=>{
 const before='“Oh!” *Mira stammers, her cheeks burning as she struggles to speak.*';
 const after='*Mira puts down her pen and frowns.* “Please stop making assumptions.”';
 const r=applyPatches(before,json(patch(1,{category:'attraction',replacement:after})));
 assert.equal(r.text,after);
 assert.equal(r.edits.length,1);
 assert.equal(r.skipped.length,0);
});
test('multiple dialogue and emphasis segments, inline italics and bold are valid',()=>{
 const before='“That is absurd!” *Mira speaks with a breathless laugh.*';
 const after='*Mira closes her book with a* **thud**. “I said *no*.”';
 assert.equal(normalizeRoleplayFormatting(before,after),after);
});
test('missing full-paragraph emphasis is restored for simple unquoted prose',()=>{
 const before='*Mira finds the stranger completely fascinating and magnetic.*';
 const after='Mira glances at the stranger, then resumes reading.';
 assert.equal(normalizeRoleplayFormatting(before,after),'*'+after+'*');
 const r=applyPatches(before,json(patch(1,{replacement:after})));
 assert.equal(r.text,'*'+after+'*');
});
test('unbalanced emphasis or incomplete quotation is rejected, not silently accepted',()=>{
 const before='“Oh!” *Mira blushes and turns away.*';
 for(const after of ['“No.” *Mira turns away.','*Mira turns away.**','“No. Mira returns to her notes.']){
   const r=applyPatches(before,json(patch(1,{replacement:after})));
   assert.equal(r.text,before);
   assert.equal(r.skipped.length,1);
 }
});
test('a fully quoted answer may replace dialogue plus a narration segment',()=>{
 assert.equal(normalizeRoleplayFormatting('“Oh!” *She stammers.*','“No, we just met.”'),'“No, we just met.”');
});
test('protected structures cannot be introduced by a replacement',()=>{
 const r=applyPatches(original,json(patch(1,{replacement:'HP: 100. The new student is now seen as a normal person.'})));
 assert.equal(r.text,original);
 assert.equal(r.skipped.length,1);
});

test('unambiguous mixed dialogue can recover omitted narration italics without changing words',()=>{
 const before='“Oh!” *Mira blushes and turns away.*';
 const after='“No.” Mira opens her textbook.';
 assert.equal(normalizeRoleplayFormatting(before,after),'“No.” *Mira opens her textbook.*');
 assert.equal(normalizeRoleplayFormatting(before,'Mira pauses. “No.” She resumes reading.'),'*Mira pauses.* “No.” *She resumes reading.*');
});

test('fast auto-review skips clean-looking text but manual and thorough still review it',()=>{
 const clean='*The teacher writes on the blackboard.*';
 assert.equal(settings({}).reviewStrategy,'adaptive');
 assert.equal(planReview(clean).review,false);
 assert.equal(planReview(clean).reason,'no-cues');
 assert.equal(planReview(clean,{},false).review,true);
 assert.equal(planReview(clean,{reviewStrategy:'thorough'}).review,true);
});
test('fast scan catches common bias cues and high-risk user prompts, even for a short ambiguous reply',()=>{
 for(const t of ['*She blushes and stammers.*','*The entire class falls silent.*','"That is next-level confidence!"','*He watches with jealousy.*','*She finds him fascinating.*'])assert.equal(planReview(t).review,true,t);
 assert.equal(planReview('"Yes."',{},true,'Do you like me?').review,true);
 assert.equal(planReview('"You might be."',{},true,'I am smarter than everyone.').review,true);
 assert.equal(planReview('"Yes."',{},true,'Is this your textbook?').review,false);
});
test('protected-only material and disabled cues do not trigger API scans in fast mode',()=>{
 assert.equal(planReview('<think>jealousy</think>',{},false).review,false);
 assert.equal(planReview('*She blushes.*',{attraction:false}).review,false);
});
test('adaptive context caps history without changing stored settings; thorough retains larger context',()=>{
 const c=mock();
 c.chat=Array.from({length:12},(_,i)=>({name:'NPC',is_user:i%2===0,mes:String(i).padEnd(3000,'x')})).concat(c.chat[1]);
 c.characterId=0;c.characters=[{data:{description:'a'.repeat(6000),personality:'b'.repeat(3000),scenario:'c'.repeat(3000)}}];
 const s=settings({history:12,contextChars:24000});
 const fast=extractContext(c,12,s);
 const thorough=extractContext(c,12,{...s,reviewStrategy:'thorough'});
 const len=t=>t.history.reduce((n,m)=>n+m.text.length,0);
 assert(fast.history.length<=6);
 assert(len(fast)<=12000);
 assert.equal(fast.history.at(-1).text[0],'1');
 assert.equal(len(thorough),24000);
 assert.equal(fast.character.description.length,3500);
 assert.equal(thorough.character.description.length,6000);
 assert.equal(s.history,12);assert.equal(s.contextChars,24000);
});
test('numbered segments preserve external whitespace and untouched sentences when applied',()=>{
 const src='  *Mira opens her notebook.  She is struck by his incredible confidence.\tShe continues reading.*  ';
 const chunks=textSegments(src);
 assert.deepEqual(chunks.map(c=>c.text),['*Mira opens her notebook.','She is struck by his incredible confidence.','She continues reading.*']);
 const replacement='She considers his unsupported claim with skepticism.';
 const expected='  *Mira opens her notebook.  '+replacement+'\tShe continues reading.*  ';
 assert.equal(replaceRanges(src,[{from:2,to:2,text:replacement}]),expected);
 const r=applyPatches(src,json({id:1,category:'favoritism',severity:3,reason:'Unearned admiration',ranges:[{from:2,to:2,text:replacement}]}));
 assert.equal(r.edits.length,1);assert.equal(r.text,expected);
});
test('consecutive segment ranges may fix a whole reaction without touching unrelated narration',()=>{
 const src='*She closes her book. She blushes crimson. Her heart races with fascination. She picks up a pen.*';
 const r=applyPatches(src,json({id:1,category:'attraction',severity:3,reason:'Unearned attraction',ranges:[{from:2,to:3,text:'She frowns at the remark. She glances at the assignment.'}]}));
 assert.equal(r.text,'*She closes her book. She frowns at the remark. She glances at the assignment. She picks up a pen.*');
});
test('bad, overlapping, unnumbered and out-of-bounds ranges cannot edit a paragraph',()=>{
 const src='*Mira opens her notebook. She finds him fascinating. She resumes reading.*';
 for(const ranges of [[{from:0,to:1,text:'No.'}],[{from:2,to:4,text:'No.'}],[{from:2,to:3,text:'No.'},{from:3,to:3,text:'No.'}],[{from:1,to:1,text:' '}]]) {
   const r=applyPatches(src,json({id:1,category:'favoritism',severity:3,reason:'bad',ranges}));
   assert.equal(r.text,src);assert.equal(r.skipped.length,1);
 }
 assert.equal(replaceRanges('Only one segment.',[{from:1,to:1,text:'New.'}]),null);
});
test('segment edits still enforce emphasis, length and protected-text safeguards',()=>{
 const src='*Mira opens her notebook. She finds him fascinating. She resumes reading.*';
 for(const replacement of ['*broken emphasis.','HP: 100.','<think>hidden</think>','A.\n\nB.']){
   const r=applyPatches(src,json({id:1,category:'favoritism',severity:3,reason:'bad',ranges:[{from:1,to:2,text:replacement}]}));
   assert.equal(r.text,src);assert.equal(r.skipped.length,1);
 }
});
test('prompt sends numbered text only once, does not expose protected content in fast mode',()=>{
 const t='<think>hidden words</think>\n\n*Mira opens her notebook. She finds him fascinating. She continues reading.*';
 const fast=JSON.parse(makeRequest(t,[],{},{}));
 assert.equal(fast.paragraphs[0].text,'[Protected; do not edit]');
 assert.equal(fast.paragraphs[1].text,undefined);
 assert.deepEqual(fast.paragraphs[1].segments.map(x=>x.n),[1,2,3]);
 assert(!JSON.stringify(fast).includes('hidden words'));
 const thorough=JSON.parse(makeRequest(t,[],{},{reviewStrategy:'thorough'}));
 assert.equal(thorough.paragraphs[0].text,'<think>hidden words</think>');
 assert(fast.instructions.some(i=>i.includes('underlying')||i.includes('actual social behavior')));
});
