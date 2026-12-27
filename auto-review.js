// Event-order independent scheduler. Only new received replies or render events
// tied to an actual generation become candidates. Old messages are never swept.
import { snapshot } from './core.js';
export function createReviewScheduler({
    getContext, enabled, blocked, review, status=()=>{},
    setTimer=setTimeout, clearTimer=clearTimeout, delay=700, maxWait=60000,
    now=Date.now,
}) {
    let timer=null, pending=null, generation=null;
    const ignored=type=>['quiet','impersonate','system','append'].includes(String(type??'').toLowerCase());
    const eligible=()=>enabled();
    function clear(){if(timer!==null)clearTimer(timer);timer=null;pending=null;generation=null;}
    function identity(a,b){return !!a&&!!b&&a.chat===b.chat&&a.chatId===b.chatId&&a.message===b.message&&a.index===b.index&&a.swipe===b.swipe;}
    function arm(){
        if(timer!==null)clearTimer(timer);
        timer=null;
        if(!pending||!eligible())return;
        timer=setTimer(check,delay);
    }
    function check(){
        timer=null;
        if(!pending||!eligible()){clear();return;}
        const p=pending,c=getContext(),current=snapshot(c,p.snap.index);
        if(!identity(p.snap,current)){clear();return;}
        if(now()-p.created>maxWait){clear();status('Auto-review skipped while Tavern was busy. Scan latest reply if needed.');return;}
        // In older Tavern versions without isGenerating, wait for the known
        // real generation to end. A final received event can arrive after it.
        const waiting=blocked() || (typeof c.isGenerating!=='function'&&generation&&!generation.ended);
        if(waiting){arm();return;}
        if(current.text!==p.snap.text){p.snap=current;arm();return;}
        pending=null;generation=null;
        void review(current.index);
    }
    function start(type,options,dryRun){
        if(dryRun===true||ignored(type))return false;
        clear();
        const c=getContext(),last=c.chat.length-1;
        generation={baseline:snapshot(c,last),chat:c.chat,ended:false};
        return true;
    }
    function receive(id,type,rendered=false){
        if(!eligible()||ignored(type))return;
        if(id===null||id===undefined||id==='')return;
        const i=Number(id),c=getContext();
        if(!Number.isInteger(i)||i<0||i!==c.chat.length-1)return;
        const snap=snapshot(c,i);
        if(!snap)return;
        // A render can happen when loading an existing swipe or editing a chat.
        // Only use it as a fallback if we observed an actual generation,
        // or if a received event already identified this exact message.
        if(rendered&&!identity(pending?.snap,snap)){
            if(!generation||generation.chat!==c.chat)return;
            const b=generation.baseline;
            if(identity(b,snap)&&b.text===snap.text)return;
        }
        if(pending&&identity(pending.snap,snap)){pending.snap=snap;}
        else{
            pending={snap,created:now()};
            status('Auto-review queued…');
        }
        // Crucial: queue on RECEIVED/RENDERED, not exclusively GENERATION_ENDED.
        arm();
    }
    function end(){if(generation)generation.ended=true;if(pending)arm();}
    function swipe(){if(!pending)return;const current=snapshot(getContext(),pending.snap.index);if(!identity(pending.snap,current))clear();}
    return {start,receive,render:(id,type)=>receive(id,type,true),end,cancel:clear,swipe};
}
