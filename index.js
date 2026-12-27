import { DEFAULTS, PREVENTION, EDITOR, settings, planReview, makeRequest, applyPatches, snapshot, isCurrent, extractContext, commit, words } from './core.js';
import { createReviewScheduler } from './auto-review.js';
import { correctionLabel, createBadgeTracker, feedbackAllowed, createToastController } from './feedback.js';
const KEY='st_anti_glaze';
const ctx=()=>globalThis.SillyTavern.getContext();
let root, busy=false, undo=null, epoch=0, controller=null, activeRun=null, autoQueue=null, preview=null, lastStatus='Ready', initialized=false, listeners=[];
const reviewed=new WeakMap();
const badges=createBadgeTracker();
let toast;
const cfg=()=>settings(ctx().extensionSettings?.[KEY]);
const field=id=>root?.querySelector('#ag-'+id);
function status(t){lastStatus=t;if(field('status'))field('status').textContent=t;}
function notify(kind,message){
  if(!feedbackAllowed(cfg(),kind)||typeof document==='undefined')return;
  try{toast??=createToastController(document);toast.show(kind,message);}catch(e){console.warn('[ST Anti-Glaze] Notification render:',e);}
}
function renderBadge(index){
  if(typeof document==='undefined'||!Number.isInteger(index)||index<0)return;
  const mes=document.querySelector('#chat [mesid="'+index+'"]');
  if(!mes)return;
  mes.querySelectorAll('.ag-message-badge').forEach(el=>el.remove());
  const s=cfg();
  if(!s.enabled||!s.showBadges)return;
  const info=badges.get(snapshot(ctx(),index)),text=mes.querySelector('.mes_text');
  if(!info||!text)return;
  const badge=document.createElement('div');badge.className='ag-message-badge';
  badge.textContent='✓ Anti-Glaze · '+correctionLabel(info.count,info.ratio);
  badge.title='Targeted correction applied to this reply in this browser session.';
  text.insertAdjacentElement('afterend',badge);
}
function refreshBadges(){
  if(typeof document==='undefined')return;
  document.querySelectorAll('#chat .ag-message-badge').forEach(el=>el.remove());
  if(!cfg().enabled||!cfg().showBadges)return;
  for(const el of document.querySelectorAll('#chat [mesid]'))renderBadge(Number(el.getAttribute('mesid')));
}
function correctionFeedback(snap,result){
  const old=badges.record(snap,result);
  try {renderBadge(snap.index);} catch(e){console.warn('[ST Anti-Glaze] Badge render:',e);}
  const label=correctionLabel(result.edits.length,result.ratio);
  notify('success',label+(result.skipped?.length?' · '+result.skipped.length+' unsafe edit(s) skipped':''));
  return old;
}
function save(s){ctx().extensionSettings[KEY]=settings(s);ctx().saveSettingsDebounced();syncInjection();}
function syncInjection(){
  const c=ctx(), s=cfg();
  if(typeof c.setExtensionPrompt==='function') c.setExtensionPrompt(KEY,s.enabled && s.prevention?PREVENTION:'',1,0,false,0);
}
function service(){return ctx().ConnectionManagerRequestService;}
function profiles(){try{return service()?.getSupportedProfiles?.()??[]}catch{return []}}
function fillProfiles(){
  const select=field('profileId'); if(!select)return;
  const id=cfg().profileId;
  select.replaceChildren(new Option('Choose a connection profile',''));
  for(const p of profiles()){if(p?.id)select.add(new Option(p.name||p.model||p.id,p.id));}
  if(id && ![...select.options].some(o=>o.value===id))select.add(new Option('Unavailable profile (choose another)',id));
  select.value=id||'';
}
function reflect(){
  const s=cfg();
  root.querySelectorAll('[data-setting]').forEach(el=>{
    const k=el.dataset.setting;
    if(el.type==='checkbox')el.checked=Boolean(s[k]);else el.value=s[k];
  });
  fillProfiles();
  field('profileId').disabled=s.connection!=='profile';
  field('tokensNote').textContent=s.reviewStrategy==='adaptive'?'Fast reviews use up to 6 recent messages and 12,000 history characters (or your lower limits). Thorough uses the full configured limits. Provider output limits may be lower.':'Requested output budget. Provider limits may be lower.';
  updateActions();refreshBadges();
}
function updateActions(){
  if(!root)return;
  for(const id of ['scan','test'])field(id).disabled=busy||!cfg().enabled;
  field('cancel').disabled=!busy;
  field('apply').disabled=busy||!preview||cfg().mode==='detect'||!cfg().enabled;
  field('discard').disabled=!preview;
  field('undo').disabled=busy||!undo;
}
function renderReport(result,snap,elapsed){
  const panel=field('report');panel.replaceChildren();
  const head=document.createElement('p');
  head.textContent=result.edits.length? result.edits.length+' targeted edit(s) · '+Math.round(result.ratio*100)+'% length retained · '+words(snap.text)+' → '+words(result.text)+' words.':result.skipped?.length?'No safe changes applied. Original preserved.':'No qualifying glazing detected.';
  panel.append(head);
  if(Number.isFinite(elapsed)){const timing=document.createElement('small');timing.textContent='Editor request: '+elapsed.toFixed(1)+'s';panel.append(timing);}
  if(result.skipped?.length){
    const skipped=document.createElement("details");const heading=document.createElement("summary");heading.textContent=result.skipped.length+" unsafe proposed edit(s) skipped";skipped.append(heading);
    for(const item of result.skipped){const p=document.createElement("p");p.textContent="Paragraph "+item.id+": "+item.why;skipped.append(p);}panel.append(skipped);
  }
  for(const edit of result.edits){
    const block=document.createElement('details'), title=document.createElement('summary');
    title.textContent='Paragraph '+edit.id+' · '+edit.category+' · severity '+edit.severity+'/4';block.append(title);
    const why=document.createElement('p');why.textContent=edit.reason;block.append(why);
    for(const [label,content] of [['Original',edit.before],['Correction',edit.after]]){
      const h=document.createElement('strong');h.textContent=label;
      const pre=document.createElement('pre');pre.textContent=content;block.append(h,pre);
    }
    panel.append(block);
  }
}
function clearReport(){field('report')?.replaceChildren();}
function latestIndex(){const c=ctx();for(let i=c.chat.length-1;i>=0;i--){if(c.chat[i].is_user)break;if(snapshot(c,i))return i;}return -1;}
function cancel(message='Cancelled. Original preserved.'){
  epoch++;autoQueue?.cancel();preview=null;
  controller?.abort();
  // Native generateRaw cannot be aborted safely. Ignore its result and prevent overlapping calls until it settles.
  if(activeRun)status(message+(activeRun.native?' Waiting for native request to settle.':''));
  else status(message);
  updateActions();
}
async function request(prompt,s,signal){
  const c=ctx();
  if(s.connection==='profile'){
    const svc=service();
    if(!svc?.sendRequest || !s.profileId || !profiles().some(p=>p.id===s.profileId))throw Error('Select an available Tavern Connection Manager profile.');
    const out=await svc.sendRequest(s.profileId,[{role:'system',content:EDITOR},{role:'user',content:prompt}],s.maxTokens,{stream:false,extractData:true,signal});
    if(typeof out==='string')return out;
    if(typeof out?.content==='string')return out.content;
    throw Error('Connection profile returned no text.');
  }
  if(typeof c.generateRaw!=='function')throw Error('This Tavern version does not expose generateRaw.');
  return await c.generateRaw({systemPrompt:EDITOR,prompt,responseLength:s.maxTokens,trimNames:false});
}
async function withRequest(prompt,s,signal){
  let timeoutId;
  const work=request(prompt,s,signal);
  // Keep the lock until the underlying API settles, even if the UI timeout wins.
  const run=activeRun;run.work=work;run.settled=false;
  work.then(()=>{run.settled=true;},()=>{run.settled=true;});
  try{
    return await Promise.race([work,new Promise((_,reject)=>{
      timeoutId=setTimeout(()=>{reject(Error('Editor timed out. Original preserved.'));controller?.abort();},s.timeout*1000);
    }),new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('Cancelled. Original preserved.')),{once:true}))]);
  }finally{clearTimeout(timeoutId);}
}
async function finish(){
  const run=activeRun;
  let waitingStatus;
  if(run?.work&&!run.settled){waitingStatus=lastStatus;status(waitingStatus+' Waiting for the underlying request to end…');}
  if(run?.work) {try{await run.work}catch{}}
  if(activeRun!==run)return;
  if(waitingStatus&&lastStatus===waitingStatus+' Waiting for the underlying request to end…')status(waitingStatus);
  busy=false;activeRun=null;controller=null;updateActions();
}
async function applyPreview(){
  if(!preview||busy)return;
  const p=preview;
  busy=true;updateActions();
  try{
    await commit(ctx(),p.snap,p.result.text);
    undo={snap:snapshot(ctx(),p.snap.index),text:p.snap.text,priorBadge:correctionFeedback(p.snap,p.result)};
    reviewed.set(p.snap.message,{text:p.result.text,swipe:p.snap.swipe});
    preview=null;status('Applied '+p.result.edits.length+' edit(s). Original available via Undo.');
  }catch(e){status(e.message);preview=null;notify('error','Could not apply edits. Check Anti-Glaze settings.');}
  finally{busy=false;updateActions();}
}
async function scan(index,automatic=false){
  if(busy||!cfg().enabled)return;
  const c=ctx(),s=cfg(),snap=snapshot(c,index);
  if(!snap){status('No eligible assistant reply.');return;}
  if(c.isGenerating?.()){status('Wait until Tavern finishes generating, then scan.');return;}
  if(!['sycophancy','favoritism','attraction','spotlight'].some(k=>s[k])){status('No categories enabled.');return;}
  if(snap.text.length>80000){status('Reply exceeds the 80,000-character safety limit. Original preserved.');return;}
  const previous=reviewed.get(snap.message);
  if(automatic && previous?.text===snap.text && previous?.swipe===snap.swipe)return;
  // A failed automatic attempt must not retry on duplicate UI events. Manual scan stays available.
  if(automatic)reviewed.set(snap.message,{text:snap.text,swipe:snap.swipe});
  autoQueue?.cancel();
  let lastUser;for(let i=index-1;i>=0;i--){if(c.chat[i].is_user&&!c.chat[i].is_system){lastUser=c.chat[i];break;}}
  const plan=planReview(snap.text,s,automatic,lastUser?.mes);
  if(!plan.review){
    preview=null;clearReport();updateActions();
    status(plan.reason==='protected'?'No editable paragraphs. No API request.':'Fast check: no obvious glazing cues. Skipped API review. Scan manually for a full check.');
    return;
  }
  busy=true;preview=null;controller=new AbortController();activeRun={native:s.connection==='current',work:null};const runEpoch=epoch;
  updateActions();clearReport();status('Reviewing reply…');
  try{
    const data=extractContext(c,index,s);
    const prompt=makeRequest(snap.text,data.history,data.character,s,plan.cues);
    const requestStarted=performance.now();
    const raw=await withRequest(prompt,s,controller.signal);
    const elapsed=(performance.now()-requestStarted)/1000;
    if(runEpoch!==epoch || !cfg().enabled || !isCurrent(ctx(),snap) || ctx().isGenerating?.())throw Error('Chat or generation changed during review. Original preserved.');
    const result=applyPatches(snap.text,raw,s);
    renderReport(result,snap,elapsed);
    reviewed.set(snap.message,{text:snap.text,swipe:snap.swipe});
    if(!result.edits.length){if(result.skipped?.length){status('Review complete; '+result.skipped.length+' unsafe proposed edit(s) skipped. Original preserved.');notify('info','Glazing detected, but proposed edits were unsafe. Original preserved.');}else{status('Clean reply. No changes.');notify('clean','Review complete. No glazing detected.');}return;}
    if(s.mode==='detect'){status('Detected '+result.edits.length+' issue(s); detection only.');notify('info',result.edits.length+' issue(s) detected. No text changed.');return;}
    if(s.mode==='preview'){preview={snap,result};status('Review the edits below, then Apply or Discard.');notify('info',result.edits.length+' proposed edit(s) ready for review.');return;}
    await commit(ctx(),snap,result.text);
    undo={snap:snapshot(ctx(),index),text:snap.text,priorBadge:correctionFeedback(snap,result)};
    reviewed.set(snap.message,{text:result.text,swipe:snap.swipe});
    status('Corrected '+result.edits.length+' paragraph(s). '+Math.round(result.ratio*100)+'% length retained. Editor: '+elapsed.toFixed(1)+'s.'+(result.skipped?.length?' '+result.skipped.length+' unsafe edit(s) skipped.':''));
  }catch(e){status(e?.message||'Review failed. Original preserved.');if(runEpoch===epoch)notify('error','Review failed. Original preserved. Open Anti-Glaze for details.');}
  finally{await finish();}
}
async function testConnection(){
  if(busy)return;
  const s=cfg();
  busy=true;controller=new AbortController();activeRun={native:s.connection==='current',work:null};updateActions();status('Testing editor connection...');
  try{
    const raw=await withRequest('Connection test only. Return exactly {"patches":[]}. No story data included.',s,controller.signal);
    applyPatches('Connection test.',raw,s);
    status('Connection test passed.');
  }catch(e){status('Connection test failed: '+e.message)}
  finally{await finish();}
}
function addListener(type,handler){if(!type)return;const source=ctx().eventSource;source.on(type,handler);listeners.push([source,type,handler]);}
function setupEvents(){
  const e=ctx().event_types??ctx().eventTypes;
  if(!e)return;
  autoQueue?.cancel();
  autoQueue=createReviewScheduler({
    getContext:ctx, enabled:()=>cfg().enabled&&cfg().auto,
    blocked:()=>busy||Boolean(ctx().isGenerating?.()),
    review:i=>scan(i,true),status,
  });
  addListener(e.GENERATION_STARTED,(type,options,dryRun)=>{
    if(dryRun===true||['quiet','impersonate','system','append'].includes(String(type??'').toLowerCase()))return;
    if(activeRun)cancel('New generation started; previous review cancelled.');
    else{epoch++;preview=null;updateActions();}
    autoQueue.start(type,options,dryRun);
  });
  addListener(e.MESSAGE_RECEIVED,(id,type)=>{if(!busy)autoQueue.receive(id,type);});
  addListener(e.CHARACTER_MESSAGE_RENDERED,(id,type)=>{if(!busy)autoQueue.render(id,type);renderBadge(Number(id));});
  addListener(e.GENERATION_ENDED,()=>autoQueue.end());
  addListener(e.GENERATION_STOPPED,()=>cancel('Generation stopped. No automatic edit.'));
  addListener(e.CHAT_CHANGED,()=>{cancel('Chat changed.');undo=null;clearReport();syncInjection();updateActions();refreshBadges();toast?.dismiss();});
  addListener(e.MESSAGE_SWIPED,()=>{if(busy)cancel('Swipe changed.');else autoQueue.swipe();preview=null;updateActions();refreshBadges();});
  addListener(e.MESSAGE_DELETED,()=>{cancel('Message deleted.');preview=null;updateActions();refreshBadges();});
  addListener(e.MESSAGE_EDITED,()=>{cancel('Message edited.');preview=null;updateActions();refreshBadges();});
  addListener(e.MESSAGE_UPDATED,()=>refreshBadges());
  addListener(e.MORE_MESSAGES_LOADED,()=>refreshBadges());
  addListener(e.CONNECTION_PROFILE_LOADED,()=>fillProfiles());
}
function mount(){
  if(initialized)return;
  const target=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings');
  if(!ctx().extensionSettings)return;
  if(!target){console.warn('[ST Anti-Glaze] Extensions settings container not found.');return;}
  initialized=true;
  ctx().extensionSettings[KEY]=settings(ctx().extensionSettings[KEY]);
  root=document.createElement('section');root.id='st-anti-glaze';
  // Static markup only; all model/user data added with textContent.
  root.innerHTML=`
  <details open class="ag-shell"><summary class="ag-title"><strong>ST Anti-Glaze</strong><span>v1.0.6</span></summary>
  <div class="ag-body">
    <p>Keep characters independent. Edit only biased paragraphs, not entire replies.</p>
    <div class="ag-col">
      <label><input type="checkbox" data-setting="enabled"> Enable Anti-Glaze</label>
      <label><input type="checkbox" data-setting="auto"> Auto-review completed replies</label>
      <label><input type="checkbox" data-setting="prevention"> Inject short autonomy prompt before generation</label>
    </div>
    <label for="ag-reviewStrategy">Review speed</label><select id="ag-reviewStrategy" data-setting="reviewStrategy"><option value="adaptive">Fast (cue-triggered, recommended)</option><option value="thorough">Thorough (every reply)</option></select>
    <small>Fast checks the reply locally before calling the editor. It can miss subtle bias; manual scan always bypasses the cue filter.</small>
    <label for="ag-mode">Correction mode</label><select id="ag-mode" data-setting="mode"><option value="apply">Automatic targeted correction</option><option value="preview">Preview and approve edits</option><option value="detect">Detect only</option></select>
    <label for="ag-sensitivity">Sensitivity</label><select id="ag-sensitivity" data-setting="sensitivity"><option value="gentle">Gentle (severe cases)</option><option value="balanced">Balanced (recommended)</option><option value="strict">Strict (subtle favoritism too)</option></select>
    <div class="ag-box"><strong>Detect</strong><div class="ag-col">
    <label><input type="checkbox" data-setting="sycophancy"> Excessive agreement and praise</label>
    <label><input type="checkbox" data-setting="favoritism"> Biased narration</label>
    <label><input type="checkbox" data-setting="attraction"> Unearned romantic attraction</label>
    <label><input type="checkbox" data-setting="spotlight"> NPC obsession and jealousy</label></div></div>
    <details open class="ag-box"><summary>Notifications</summary>
    <div class="ag-col ag-feedback-options">
      <label><input type="checkbox" data-setting="notifyCorrections"> Correction and review-result pop-ups</label>
      <label><input type="checkbox" data-setting="notifyClean"> Clean reply pop-ups</label>
      <label><input type="checkbox" data-setting="notifyErrors"> Error pop-ups</label>
      <label><input type="checkbox" data-setting="showBadges"> Show correction badges below messages</label>
    </div>
    <small>Badges are local to this browser session; not part of chat text.</small>
    </details>
    <details class="ag-box"><summary>Model and safeguards</summary>
    <label for="ag-connection">Editor connection</label><select id="ag-connection" data-setting="connection"><option value="current">Current Tavern model</option><option value="profile">Separate Connection Manager profile</option></select>
    <label for="ag-profileId">Connection profile</label><select id="ag-profileId" data-setting="profileId"></select>
    <button type="button" class="menu_button" id="ag-test">Test connection</button>
    <div class="ag-grid">
      <label>History messages<input type="number" min="2" max="40" data-setting="history"></label>
      <label>History character cap<input type="number" min="4000" max="80000" step="1000" data-setting="contextChars"></label>
      <label>Output tokens<input type="number" min="512" max="16384" step="512" data-setting="maxTokens"></label>
      <label>Timeout (seconds)<input type="number" min="10" max="300" data-setting="timeout"></label>
      <label>Min retained length (0.90 = 90%)<input type="number" min="0.7" max="1" step=".05" data-setting="minLength"></label>
      <label>Max length ratio<input type="number" min="1" max="1.6" step=".05" data-setting="maxLength"></label>
    </div><small id="ag-tokensNote"></small>
    <label>Extra editorial preferences<textarea rows="3" data-setting="extra" placeholder="Optional; preserve this character’s established relationship…"></textarea></label>
    </details>
    <small>At most one extra model request per review. Fast mode may skip the request entirely. Recent chat and character details go to the chosen model. No API keys stored here.</small>
    <div class="ag-actions">
      <button type="button" class="menu_button" id="ag-scan">Scan latest reply</button>
      <button type="button" class="menu_button" id="ag-cancel">Cancel</button>
      <button type="button" class="menu_button" id="ag-undo">Undo last edit</button>
    </div>
    <div class="ag-status" id="ag-status" role="status" aria-live="polite"></div>
    <div id="ag-report"></div>
    <div class="ag-actions"><button type="button" class="menu_button" id="ag-apply">Apply edits</button><button type="button" class="menu_button" id="ag-discard">Discard</button></div>
    <button type="button" class="menu_button" id="ag-reset">Reset settings</button>
  </div></details>`;
  target.append(root);
  root.addEventListener('change',ev=>{
    const el=ev.target,k=el.dataset.setting;if(!k)return;
    const next=cfg();next[k]=el.type==='checkbox'?el.checked:el.type==='number'?Number(el.value):el.value;
    if(busy)cancel('Settings changed.');else autoQueue?.cancel();preview=null;save(next);reflect();
  });
  field('scan').onclick=()=>void scan(latestIndex());
  field('test').onclick=()=>void testConnection();
  field('cancel').onclick=()=>cancel();
  field('apply').onclick=()=>void applyPreview();
  field('discard').onclick=()=>{preview=null;status('Discarded. Original preserved.');updateActions();};
  field('undo').onclick=async()=>{
    if(!undo||busy)return;
    const u=undo;busy=true;updateActions();
    try{if(!u.snap)throw Error('Original message unavailable.');await commit(ctx(),u.snap,u.text);reviewed.set(u.snap.message,{text:u.text,swipe:u.snap.swipe});badges.restore(u.snap,u.priorBadge);renderBadge(u.snap.index);undo=null;status('Original reply restored.');notify('info','Original reply restored.');clearReport();}
    catch(e){status(e.message);undo=null;}finally{busy=false;updateActions();}
  };
  field('reset').onclick=()=>{cancel('Defaults restored.');save({...DEFAULTS});reflect();};
  syncInjection();reflect();status(lastStatus);setupEvents();
}
function boot(){if(!globalThis.SillyTavern?.getContext)return;const c=ctx();const e=c.event_types??c.eventTypes;if(e?.APP_READY)c.eventSource.on(e.APP_READY,mount);mount();}
if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
}
export function onDisable(){cancel('Disabled.');try{ctx().setExtensionPrompt?.(KEY,'',1,0,false,0)}catch{}for(const [src,type,fn]of listeners)src.removeListener?.(type,fn);listeners=[];root?.remove();root=null;initialized=false;toast?.dismiss();if(typeof document!=='undefined')document.querySelectorAll('.ag-message-badge').forEach(el=>el.remove());}
export function onEnable(){mount();}
