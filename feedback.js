// Local UI feedback only. No story text is added to prompts or stored in chat.
export function correctionLabel(count, ratio) {
  const n=Math.max(1,Math.trunc(count));
  return n+' paragraph'+(n===1?'':'s')+' corrected · '+Math.round(ratio*100)+'% length retained';
}
export function createBadgeTracker(){
  const records=new WeakMap();
  const key=snap=>snap.swipe??0;
  return {
    record(snap,result){
      if(!snap?.message||!result?.edits?.length)return null;
      let map=records.get(snap.message);
      if(!map){map=new Map();records.set(snap.message,map);}
      const previous=map.get(key(snap))??null;
      map.set(key(snap),{text:result.text,count:result.edits.length,ratio:result.ratio});
      return previous;
    },
    get(snap){
      if(!snap?.message)return null;
      const entry=records.get(snap.message)?.get(key(snap));
      return entry?.text===snap.text?entry:null;
    },
    restore(snap,entry=null){
      if(!snap?.message)return;
      let map=records.get(snap.message);
      if(!map&&entry){map=new Map();records.set(snap.message,map);}
      if(entry)map?.set(key(snap),entry);else map?.delete(key(snap));
    }
  };
}
export function feedbackAllowed(s,kind){
  if(!s.enabled)return false;
  if(kind==='clean')return s.notifyClean;
  if(kind==='error')return s.notifyErrors;
  return s.notifyCorrections;
}
export function createToastController(doc, {setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let el=null,timer=null;
  function dismiss(){
    if(timer!==null)clearTimer(timer);
    timer=null;el?.remove();el=null;
  }
  function show(kind,message){
    dismiss();
    if(!doc?.body)return;
    el=doc.createElement('div');
    el.className='ag-toast ag-toast--'+(['success','clean','error','info'].includes(kind)?kind:'info');
    el.setAttribute('role',kind==='error'?'alert':'status');
    el.setAttribute('aria-live',kind==='error'?'assertive':'polite');
    const title=doc.createElement('strong');title.textContent='ST Anti-Glaze';
    const body=doc.createElement('span');body.textContent=String(message);
    el.append(title,body);doc.body.append(el);
    timer=setTimer(dismiss,kind==='error'?6500:4000);
  }
  return {show,dismiss};
}
