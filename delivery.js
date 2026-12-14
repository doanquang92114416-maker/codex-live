'use strict';
// A user gesture creates one immutable submission. Transport failures never
// manufacture another request ID, even if the original submission was a new task.
function showReceipt(d){
  const note=$('receipt-note'),attempt=d.attempt;
  const locked=!!(d.sending||d.restoring||attempt);
  input.readOnly=locked;
  composer.classList.toggle('submitting',!!d.sending);
  for(const el of composer.querySelectorAll('.draft-photo .remove-photo,[data-do=removePhoto]'))el.disabled=locked;
  if(locked)for(const id of ['attach','model-choice','fast','persistent','delivery'])$(id).disabled=true;
  note.hidden=!!d.sending||!(attempt||d.restoring||d.missing);
  if(note.hidden)return;
  const label=d.restoring?'正在恢复草稿…':d.missing?'照片未能恢复，请重新选择。':d.checking?'正在核对发送结果…':
    ({missing:'电脑尚无回执，点发送可安全重试。',pending:'已到电脑，等待 Codex 确认…',
      uncertain:'电脑未确认结果，请先查看任务。',offline:'连接中断，恢复后将自动核对。'})[attempt?.state]||'等待核对上次发送结果…';
  note.querySelector('span').textContent=label;
  const [verify,edit]=note.querySelectorAll('button');
  verify.hidden=!attempt;verify.disabled=!!d.checking||d.restoring;
  edit.hidden=!!d.restoring||attempt?.state==='pending';
  edit.textContent=d.missing?'知道了':'编辑';
  $('send').setAttribute('aria-label',attempt?.state==='missing'?'重试原消息':'发送');
}
function delivered(d,attempt,result){
  if(d.attempt!==attempt||drafts.get(d.key)!==d)return;
  const here=activeKey===d.key;
  if(pending?.requestId===attempt.requestId){
    pending.id=result.id;pending.status=result.delivery==='queued'?'已排队，等待执行':'已送达';
  }
  d.files.forEach(releasePhoto);
  d.text='';d.files=[];d.missing=false;d.attempt=null;d.sending=false;
  if(attempt.mode==='new'||attempt.mode==='continue'){d.settings={};d.beforePersistent=null;}
  notebook.write(d,true);
  if(here){input.value='';paintAttachments();fitInput();}
  if(result.delivery==='queued')toast('已加入 Codex 队列');
  else if(result.delivery==='steered')toast('已追加到当前任务');
  else if(attempt.recovered)toast('已核对回执，消息已送达');
  if(attempt.mode==='new'&&here){
    scope='';$('scope').value='';filter='all';search=$('search').value='';
    notebook.view(result.id);
    switchTask(result.id);
  }else if(here)sync(true);
}
async function checkReceipt(d,force=false){
  const a=d?.attempt;
  if(!a||d.sending||d.checking||d.restoring||d!==writing||document.hidden||disconnected)return;
  if(!force&&Date.now()<(d.nextCheck||0))return;
  clearTimeout(d.timer);
  d.checking=true;showReceipt(d);
  const control=new AbortController(),timeout=setTimeout(()=>control.abort(),6000);
  try{
    const r=await fetch('/api/receipt?id='+encodeURIComponent(a.requestId),{cache:'no-store',signal:control.signal});
    if(r.status===401)return login('配对已失效，请重新连接');
    if(!r.ok)throw Error();
    const response=await r.json();
    if(d.attempt!==a||drafts.get(d.key)!==d)return;
    a.recovered=true;
    if(response.state==='delivered'&&response.result?.id){delivered(d,a,response.result);return;}
    a.state=response.state||'uncertain';
    if(Date.now()-a.at>6*86400000&&a.state==='missing')a.state='uncertain';
  }catch{a.state='offline';}
  finally{
    clearTimeout(timeout);d.checking=false;
    if(d.attempt===a){
      notebook.write(d);
      const again=['pending','offline'].includes(a.state);
      const delay=a.state==='offline'?4500:1300;
      d.nextCheck=Date.now()+(again?delay:30000);
      if(again)d.timer=setTimeout(()=>checkReceipt(d,true),delay);
    }
    if(writing===d&&!switching&&!composer.hidden)updateComposer();
  }
}
function editReceipt(d){
  if(writing!==d)return;
  clearTimeout(d.timer);
  d.attempt=null;d.missing=false;d.nextCheck=0;
  notebook.write(d,true);updateComposer();input.focus();
}
Object.assign(actions,{
  checkReceipt(){checkReceipt(writing,true);},
  detachReceipt(){
    if(!writing?.attempt)return editReceipt(writing);
    dialog('另作新消息？','<p>上次发送可能已经执行。请先查看任务记录。继续编辑会取消本机的回执跟踪，下一次发送将作为新消息。</p>'+
      '<button class="primary" data-do="confirmEditReceipt">我已核对，继续编辑</button>');
    $('dialog').dataset.receipt=writing.attempt.requestId;
  },
  confirmEditReceipt(){
    $('dialog').close();
    if(writing?.attempt?.requestId===$('dialog').dataset.receipt)editReceipt(writing);
  }
});
async function sendDraft(e){
  e.preventDefault();
  if(sending||$('send').disabled||!writing||writing.checking)return;
  const task=selected(),d=writing,text=input.value.trim();
  const id=composingNew?'':data.id;
  const mode=composingNew?'new':task.state==='running'?(queued||!task.steerable?'queue':'append'):'continue';
  const starting=mode==='new'||mode==='continue';
  const attempt=d.attempt||{id,space:composingNew?spaceChoice:task.space,mode,requestId:requestKey(),
    settings:starting?{...d.settings}:{},at:Date.now()};
  d.attempt=attempt;d.text=text;d.sending=sending=true;
  const payload={id:attempt.id,space:attempt.space,mode:attempt.mode,text,requestId:attempt.requestId,...attempt.settings};
  notebook.write(d);
  input.value='';
  pending={id,text,requestId:attempt.requestId,count:d.files.length,status:'正在发送…',after:composingNew?0:data.items.length};
  fitInput();updateComposer();bottom();
  if(narrow.matches)input.blur();
  let reconcile=false;
  try{
    if(d.saving)await d.saving;
    if(drafts.get(d.key)!==d)return;
    const r=await submitMessage(payload,d.files);
    if(r.status===401)return login('配对已失效，请重新连接');
    const result=await r.json();
    if(!r.ok){
      if(r.status>=400&&r.status<500&&r.status!==408)d.attempt=null;
      throw Error(result.message||'未能发送，请再试一次。');
    }
    if(!result.id)throw Error('正在核对回执。');
    delivered(d,attempt,result);
  }catch(err){
    pending=null;
    if(drafts.get(d.key)===d){
      reconcile=!!d.attempt;
      notebook.write(d);
      if(writing===d){input.value=d.text;paintAttachments();fitInput();}
      toast(err instanceof TypeError?'正在向电脑核对发送结果。':err.message);
    }
  }finally{
    d.sending=sending=false;
    if(!switching&&!$('shell').hidden)updateComposer();
    if(reconcile)checkReceipt(d,true);
  }
}
addEventListener('online',()=>{if(writing?.attempt)checkReceipt(writing,true);});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&writing?.attempt)checkReceipt(writing,true);
});
