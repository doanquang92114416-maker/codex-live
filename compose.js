'use strict';
const input=$('prompt'), composer=$('composer');
const drafts=new Map(), fragments=new Map();
let sending=false, queued=false, loadingHistory=false;
let source=null, listening='', activeKey='', spaceSignature='', pending=null;
let paint=0, resizeFrame=0, pendingBottom=false;
let writing=null;
const effortNames={none:'无',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高',ultra:'超高',persistent:'持续'};
const currentSettings=()=>{
  const chosen=writing?.settings||{};
  const thread=composingNew?null:selected();
  const models=data.models||[],defaults=data.defaults||{};
  const base=thread?.model||defaults.model;
  const model=models.find(m=>m.id===(chosen.model||base))||models.find(m=>m.id===defaults.model)||models.find(m=>m.primary)||models[0];
  const requested=chosen.effort||(base===model?.id&&(thread?.effort||(!thread&&defaults.effort)));
  const effort=model?.efforts.includes(requested)?requested:model?.defaultEffort||'';
  const fast=!!model?.fastTier&&(chosen.speed?chosen.speed==='fast':thread?.fast??defaults.fast??false);
  return {model,effort,fast};
};
function displaySettings(running){
  const {model,effort,fast}=currentSettings();
  const persistent=effort==='persistent';
  const support=(data.models||[]).find(m=>m.efforts.includes('persistent'));
  $('model-choice').hidden=!model;
  $('model-choice').disabled=sending;
  $('model-label').textContent=model?.name||'默认模型';
  $('effort-label').textContent=effortNames[effort]||effort;
  $('model-choice').classList.toggle('long-task',persistent);
  $('model-choice').title=[model?.name,effortNames[effort]||effort,fast?'Fast':'标准'].filter(Boolean).join(' · ');
  $('fast').hidden=!model;
  $('fast').disabled=sending||!model?.fastTier;
  $('fast').setAttribute('aria-pressed',String(fast));
  $('fast').title=model?.fastTier?'Fast · 加快响应，可能增加额度消耗':'此模型不支持 Fast';
  $('persistent').hidden=!support;
  $('persistent').disabled=sending;
  $('persistent').setAttribute('aria-pressed',String(persistent));
  $('persistent').title=persistent?'关闭持续模式':'持续模式 · '+(model?.efforts.includes('persistent')?model.name:support?.name);
  const editing=Object.keys(writing.settings).length>0;
  const activeModel=running?data.models?.find(m=>m.id===selected()?.model):model;
  const imageError=writing.files.length&&activeModel?.images===false;
  const hint=imageError?'当前模型不支持图片，请切换模型或移除图片。':
    running&&editing?'设置用于下一轮新消息。当前追加和排队沿用原设置。':'';
  $('choice-hint').textContent=hint;
  $('choice-hint').hidden=!hint;
  $('attach').disabled=sending;
}
function applyChoice(settings){
  writing.settings=settings;
  updateComposer();
}
function releasePhoto(file){
  file.removed=true;
  if(file.url)URL.revokeObjectURL(file.url);
}
function paintAttachments(){
  const strip=$('draft-images');
  strip.hidden=!writing?.files.length;
  strip.replaceChildren();
  for(const [i,file] of (writing?.files||[]).entries()){
    const item=document.createElement('div');
    item.className='draft-photo';
    const title='第 '+(i+1)+' 张图片';
    item.innerHTML='<button type="button" data-do="draftPhoto" aria-label="预览'+title+'"'+(file.ready?'':' disabled')+'>'+
      (file.ready?'<img alt="'+title+'">':'<span class="spinner"></span>')+'</button>'+
      '<button type="button" data-do="removePhoto" aria-label="移除'+title+'">'+icon('close')+'</button>';
    item.dataset.index=i;
    if(file.ready){
      const picture=item.querySelector('img');
      picture.src=picture.dataset.src=file.url;
    }
    strip.append(item);
  }
}
const fallbackLimits={count:8,each:12*1024*1024,total:24*1024*1024,edge:3072};
async function preparePhoto(photo,limits){
  const picture=new Image();
  picture.decoding='async';
  await new Promise((resolve,reject)=>{
    picture.onload=resolve;
    picture.onerror=()=>reject(new Error('无法打开图片，请从相册选择 JPG 或 PNG。'));
    picture.src=photo.url;
  });
  if(photo.removed)return;
  const longest=Math.max(picture.naturalWidth,picture.naturalHeight);
  if(!longest)throw new Error('无法读取图片尺寸。');
  if(longest>limits.edge||photo.file.size>limits.each||!/^image\/(png|jpeg|webp|gif)$/i.test(photo.file.type)){
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,limits.edge/longest);
    canvas.width=Math.max(1,Math.round(picture.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(picture.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('内存不足，请分次发送图片。');
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(picture,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.93));
    canvas.width=canvas.height=1;
    if(photo.removed)return;
    if(!blob||blob.size>limits.each)throw new Error('图片过大，请选择小一些的照片。');
    URL.revokeObjectURL(photo.url);
    photo.file=blob;
    photo.url=URL.createObjectURL(blob);
  }
  photo.ready=true;
}
async function addPhotos(files){
  if(sending||!writing||composer.hidden)return;
  const draft=writing,limits=data.uploadLimits||fallbackLimits;
  const free=limits.count-draft.files.length;
  if(files.length>free)toast('每条消息最多添加 '+limits.count+' 张图片。');
  const batch=[];
  for(const file of files.slice(0,Math.max(0,free))){
    if(!file.size||file.size>64*1024*1024||/^image\/svg/i.test(file.type)||
       (!/^image\//i.test(file.type)&&!/\.(heic|heif|jpe?g|png|webp|avif|gif)$/i.test(file.name))){
      toast('请添加有效的照片或截图。');continue;
    }
    batch.push({file,url:URL.createObjectURL(file),ready:false});
  }
  draft.files.push(...batch);
  paintAttachments();updateComposer();
  // Process large iPhone photos in sequence to avoid decoding a whole library selection at once.
  for(const photo of batch){
    if(photo.removed)continue;
    try{
      await preparePhoto(photo,limits);
      if(draft.files.filter(f=>f.ready).reduce((n,p)=>n+p.file.size,0)>limits.total)
        throw new Error('图片合计超过 24 MB，请分次发送。');
    }catch(e){
      if(!photo.removed&&draft===writing)toast(e.message);
      releasePhoto(photo);
      draft.files=draft.files.filter(item=>item!==photo);
    }
    if(draft===writing){
      paintAttachments();updateComposer();
      $('draft-images').scrollLeft=$('draft-images').scrollWidth;
    }
  }
}
for(const id of ['photo-files','photo-camera'])$(id).addEventListener('change',e=>{
  const files=[...e.target.files];e.target.value='';addPhotos(files);
});
input.addEventListener('paste',e=>{
  const photos=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));
  if(!photos.length)return;
  e.preventDefault();
  const text=e.clipboardData.getData('text/plain');
  if(text&&input.value.length+text.length<=input.maxLength){
    input.setRangeText(text,input.selectionStart,input.selectionEnd,'end');
    input.dispatchEvent(new Event('input'));
  }
  addPhotos(photos);
});
composer.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});
composer.addEventListener('drop',e=>{
  if(!e.dataTransfer.files.length)return;
  e.preventDefault();addPhotos([...e.dataTransfer.files]);
});
function requestKey(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  return Array.from(bytes,(b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
}
function fitInput(){
  input.style.height='auto';
  const available=window.visualViewport?.height||innerHeight;
  const h=Math.max(34,Math.min(input.scrollHeight,available*.24,160));
  input.style.height=h+'px';
  input.style.overflowY=input.scrollHeight>h?'auto':'hidden';
}
function sendState(){
  const files=writing?.files||[];
  const model=!composingNew&&selected()?.state==='running'?data.models?.find(m=>m.id===selected().model):currentSettings().model;
  $('send').disabled=disconnected||switching||sending||(!input.value.trim()&&!files.length)||
    files.some(f=>!f.ready)||!!(files.length&&model?.images===false)||!!data.unavailable||
    (composingNew?!data.spaces.some(s=>s.id===spaceChoice&&s.exists):!selected()||!!selected().archived);
}
function useDraft(key){
  if(activeKey===key)return;
  if(writing)writing.text=input.value;
  activeKey=key;
  if(!drafts.has(key))drafts.set(key,{files:[],text:'',settings:{}});
  writing=drafts.get(key);
  input.value=writing.text;
  paintAttachments();
  queued=false;fitInput();
}
input.addEventListener('input',()=>{
  if(writing)writing.text=input.value;
  sendState();
  cancelAnimationFrame(resizeFrame);
  const stick=pinned&&prefs.follow;
  resizeFrame=requestAnimationFrame(()=>{fitInput();if(stick)bottom();});
});
input.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||e.isComposing||e.keyCode===229||e.shiftKey)return;
  if(narrow.matches&&!e.ctrlKey&&!e.metaKey)return;
  e.preventDefault();
  if(!$('send').disabled)composer.requestSubmit();
});

function paintFragments(){
  paint=0;
  const root=$('live-output');
  for(const [id,f] of fragments){
    if(!f.node){
      const block=document.createElement('div');
      block.className='fragment '+f.kind;
      const tag=document.createElement('b');
      tag.textContent=f.kind==='summary'?'思考摘要':'Codex';
      const body=document.createElement('span');
      f.node=document.createTextNode('');
      body.append(f.node);block.append(tag,body);root.append(block);
    }
    if(f.chunk){f.node.appendData(f.chunk);f.chunk='';}
  }
  root.hidden=!fragments.size||composingNew;
  $('shell').classList.toggle('streaming',!root.hidden);
  if(!root.hidden&&pinned&&prefs.follow)bottom();
}
function frame(){
  if(!paint)paint=requestAnimationFrame(paintFragments);
}
function clearFragments(){
  fragments.clear();$('live-output').replaceChildren();$('live-output').hidden=true;
  $('shell').classList.remove('streaming');
}
function listenTo(id){
  if(!data.live||!id||composingNew||document.hidden)id='';
  if(listening===id)return;
  source?.close();source=null;
  listening=id;clearFragments();
  if(!id)return;
  const stream=source=new EventSource('/api/stream?id='+encodeURIComponent(id));
  stream.onmessage=e=>{
    if(source!==stream)return;
    const event=JSON.parse(e.data);
    if(event.reset){
      clearFragments();
      for(const f of event.reset)fragments.set(f.id,{kind:f.kind,chunk:f.text});
    }else if(event.finished){
      const f=fragments.get(event.finished);
      if(f) f.finished=true;
    }else if(event.id&&typeof event.delta==='string'){
      const f=fragments.get(event.id)||{kind:event.kind,chunk:''};
      f.chunk+=event.delta;
      fragments.set(event.id,f);
    }
    for(const [key,f] of fragments)if(data.items.some(i=>i.id===key)){
      f.node?.parentElement?.parentElement?.remove();fragments.delete(key);
    }
    frame();
  };
}
function updateSpaces(){
  const hash=JSON.stringify(data.spaces);
  if(spaceSignature===hash)return;
  spaceSignature=hash;
  const spaces=data.spaces;
  const build=s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>';
  $('scope').innerHTML='<option value="">全部工作区</option>'+spaces.map(build).join('');
  if(!spaces.some(s=>s.id===scope))scope='';
  $('scope').value=scope;
  $('destination').innerHTML=spaces.filter(s=>s.exists).map(build).join('');
  if(!spaces.some(s=>s.exists&&s.id===spaceChoice))spaceChoice=$('destination').value;
}
function updateComposer(){
  updateSpaces();
  const t=selected();
  const draft=composingNew;
  const running=!draft&&t?.state==='running';
  const steerable=running&&t.steerable;
  const target=draft?spaceChoice:t?.space;
  const space=spaceName(target);
  $('footer').hidden=!data.live&&!t;
  $('shell').classList.toggle('draft',draft);
  $('welcome').hidden=!draft;
  $('star').hidden=draft;
  $('stream').hidden=draft;
  $('new').hidden=!data.live||draft;
  document.querySelector('.create').hidden=!data.live;
  $('scope').parentElement.hidden=!data.live;
  document.querySelector('.status-bar').hidden=draft||!t;
  if(draft){
    $('title').textContent='新建任务';
    $('workspace').textContent=space;
    $('destination-name').textContent=space||'选择工作区';
    $('destination').value=spaceChoice;
    $('jump').hidden=true;
  }
  const notice=data.unavailable?'正在恢复与 Codex 的连接…':draft?'':t?.archived?'已归档 · 仅可查看':data.warning;
  $('notice').textContent=notice||'';
  $('notice').hidden=!notice;
  composer.hidden=!data.live||(!draft&&(!t||t.archived));
  $('delivery').hidden=composer.hidden||!running;
  $('interrupt').hidden=composer.hidden||!steerable;
  if(!composer.hidden){
    useDraft(draft?'new:'+spaceChoice:data.id);
    $('target-name').textContent=space;
    $('where').title=draft?'切换工作区':'查看此工作区的任务';
    displaySettings(running);
    $('delivery').disabled=!steerable;
    $('delivery').textContent=steerable&&!queued?'即时追加⌄':steerable?'排队⌄':'排队追加';
    input.placeholder=writing.files.length?'添加说明，也可以直接发送图片':draft?'描述你想完成的任务…':running?steerable&&!queued?'追加指令…':'添加下一条指令…':'继续对话…';
    sendState();
  }
  if(switching)return;
  listenTo(draft?'':data.id);
  for(const [key,f] of fragments){
    if(data.items.some(i=>i.id===key)||f.finished&&t?.state!=='running'){
      f.node?.parentElement?.parentElement?.remove();fragments.delete(key);frame();
    }
  }
  if(pending?.id===data.id&&data.items.some((m,i)=>m.kind==='user'&&(m.clientId===pending.requestId||
    i>=pending.after&&(pending.text?m.text.trim()===pending.text:m.images?.length===pending.count))))pending=null;
  const visible=pending&&pending.id===(draft?'':data.id);
  $('pending-message').hidden=!visible;
  if(visible)$('pending-message').textContent=[pending.text,pending.count?pending.count+' 张图片':'',pending.status].filter(Boolean).join('\n');
  if(pendingBottom||pinned&&prefs.follow&&!loadingHistory){
    pendingBottom=false;
    if(!draft)bottom();
  }
}
function switchTask(id){
  if(!id)return;
  if(data.id===id&&!composingNew){bottom();return;}
  listenTo('');
  composingNew=false;
  data.id=id;
  switching=true;
  previous=focusTask='';
  loadMore=false;newItems=0;
  $('stream').replaceChildren();$('stream').hidden=false;
  $('welcome').hidden=true;
  $('shell').classList.remove('draft');
  $('title').textContent=selected()?.title||'正在加载…';
  $('workspace').textContent=spaceName(selected()?.space);
  $('notice').hidden=true;
  $('pending-message').hidden=true;
  composer.hidden=true;
  $('jump').hidden=true;
  drawList();
  sync(true);
}
function clearSession(){
  listenTo('');
  for(const draft of drafts.values())draft.files.forEach(releasePhoto);
  drafts.clear();input.value='';activeKey='';pending=null;writing=null;
  paintAttachments();
  composingNew=false;scope='';spaceSignature='';spaceChoice='';
  $('scope').replaceChildren();$('destination').replaceChildren();
  $('pending-message').replaceChildren();$('notice').replaceChildren();
}
$('scope').addEventListener('change',e=>{scope=e.target.value;setFilter('all');});
$('destination').addEventListener('change',e=>{spaceChoice=e.target.value;updateComposer();});
Object.assign(actions,{
  attach(){
    if(sending||!writing)return;
    dialog('添加图片','<div class="attach-actions">'+
      '<button class="row" data-do="chooseImages">'+icon('images')+'从相册或文件选择'+icon('right')+'</button>'+
      '<button class="row" data-do="takePhoto">'+icon('camera')+'拍照'+icon('right')+'</button>'+
      '<p class="hint">也可粘贴截图。每条最多 8 张，合计不超过 24 MB。长边超过 3072 像素的图片会缩小后发送。</p></div>'+
      '<button class="row row-link pick-workspace" data-do="pickWorkspace">'+icon('folder')+'<span>'+esc($('target-name').textContent)+'</span>'+icon('right')+'</button>');
  },
  chooseImages(){ $('dialog').close();$('photo-files').click(); },
  takePhoto(){ $('dialog').close();$('photo-camera').click(); },
  pickWorkspace(){ $('dialog').close();actions.where(); },
  removePhoto(b){
    if(!writing)return;
    const [removed]=writing.files.splice(Number(b.closest('.draft-photo').dataset.index),1);
    if(removed)releasePhoto(removed);
    paintAttachments();updateComposer();
  },
  draftPhoto(b){
    album=[...$('draft-images').querySelectorAll('img')];
    showPhoto(album.indexOf(b.querySelector('img')));
  },
  fast(){
    const {model,fast}=currentSettings();
    if(!model?.fastTier)return;
    applyChoice({...writing.settings,speed:fast?'standard':'fast'});
    toast(fast?'已选标准速度':'已选 Fast，可能增加额度消耗');
  },
  persistent(){
    const {model,effort}=currentSettings();
    const target=model?.efforts.includes('persistent')?model:data.models.find(m=>m.efforts.includes('persistent'));
    if(!target)return;
    const settings={...writing.settings};
    if(effort==='persistent'){
      const prior=writing.beforePersistent;
      settings.model=prior?.model||model.id;
      settings.effort=prior?.effort||model.defaultEffort;
      writing.beforePersistent=null;
      applyChoice(settings);
      toast('已关闭持续模式');
    }else{
      writing.beforePersistent={model:model.id,effort};
      if(!target.fastTier)settings.speed='standard';
      applyChoice({...settings,model:target.id,effort:'persistent'});
      toast('已选 '+target.name+' · 持续');
    }
  },
  models(){
    const pick=currentSettings();
    if(!pick.model)return;
    const options=data.models.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');
    const field=(title,id,choices='')=>'<label class="row model-row">'+title+
      '<span class="select-value"><span id="'+id+'-label" aria-hidden="true"></span>'+icon('right')+
      '<select id="'+id+'" aria-label="'+title+'">'+choices+'</select></span></label>';
    dialog('模型与推理强度','<div class="model-sheet">'+field('模型','models',options)+field('推理强度','efforts')+
      field('速度','speed','<option value="standard">标准</option><option value="fast">Fast</option>')+
      '<p id="mode-note"></p><div class="choice-buttons"><button data-do="resetModel">沿用'+(composingNew?'电脑':'会话')+'设置</button>'+
      '<button class="primary" data-do="pickModel">确定</button></div></div>');
    const notes=()=>{
      for(const key of ['models','efforts','speed'])$(key+'-label').textContent=$(key).selectedOptions[0]?.textContent||'默认';
      const m=data.models.find(m=>m.id===$('models').value);
      const lines=[];
      if($('efforts').value==='persistent')lines.push('持续模式会为复杂任务留出更长的执行时间。');
      if($('speed').value==='fast')lines.push('Fast 可加快响应，可能增加额度消耗。');
      if(!m.images)lines.push('此模型不接收图片。');
      if(!composingNew&&selected()?.state==='running')lines.push('更改用于下一轮新消息，追加和排队沿用当前设置。');
      $('mode-note').textContent=lines.join('')||'可选档位来自这台电脑上的 Codex。';
    };
    const fill=()=>{
      const m=data.models.find(m=>m.id===$('models').value);
      const previous=$('efforts').value||pick.effort;
      $('efforts').disabled=!m.efforts.length;
      $('efforts').innerHTML=m.efforts.length?m.efforts.map(v=>'<option value="'+esc(v)+'">'+esc(effortNames[v]||v)+'</option>').join(''):'<option value="">默认</option>';
      $('efforts').value=m.efforts.includes(previous)?previous:m.defaultEffort||m.efforts[0]||'';
      $('speed').options[1].disabled=!m.fastTier;
      if(!m.fastTier)$('speed').value='standard';
      notes();
    };
    $('models').value=pick.model.id;$('speed').value=pick.fast?'fast':'standard';
    fill();
    $('models').addEventListener('change',fill);
    $('efforts').addEventListener('change',notes);
    $('speed').addEventListener('change',notes);
  },
  resetModel(){
    writing.beforePersistent=null;
    $('dialog').close();applyChoice({});
  },
  pickModel(){
    writing.beforePersistent=null;
    const choice={model:$('models').value,effort:$('efforts').value,speed:$('speed').value};
    $('dialog').close();applyChoice(choice);
  },
  moreTasks(){shown+=60;drawList();},
  create(){
    if(!data.live||switching)return;
    if(narrow.matches)closeNav();
    const s=data.spaces.find(s=>s.exists&&s.id===(scope||selected()?.space))||data.spaces.find(s=>s.exists);
    if(!s)return toast('没有可用工作区，请先在电脑上打开项目。');
    spaceChoice=s.id;composingNew=true;listenTo('');
    drawList();updateComposer();scrollBox.scrollTop=0;
    if(!narrow.matches)input.focus();
  },
  where(){
    if(composingNew){
      try{$('destination').showPicker();}catch{$('destination').focus();$('destination').click();}
    }else{
      scope=selected()?.space||'';$('scope').value=scope;
      search=$('search').value='';setFilter('all');openNav();
    }
  },
  delivery(){queued=!queued;updateComposer();input.focus();},
  interrupt(){
    dialog('停止本轮？','<p>这会停止当前回复，已完成的操作和对话记录会保留。</p><button data-do="cancelTurn" class="primary">停止本轮</button>');
    $('dialog').dataset.target=data.id;
  },
  async cancelTurn(){
    const id=$('dialog').dataset.target;
    $('dialog').close();
    try{const r=await post('interrupt',{id});if(!r.ok)throw Error();toast('已请求停止');}catch{toast('本轮已结束或无法停止');}
  }
});
function submitMessage(payload,files){
  if(!files.length)return post('send',payload);
  const form=new FormData();
  form.append('message',JSON.stringify(payload));
  files.forEach(({file},i)=>form.append('images',file,'photo-'+(i+1)));
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api/send');
    xhr.timeout=120000;
    xhr.upload.onprogress=event=>{
      if(!event.lengthComputable||pending?.requestId!==payload.requestId)return;
      const percent=Math.round(event.loaded/event.total*100);
      pending.status=percent<100?'上传中 '+percent+'%':'正在提交给 Codex…';
      if(!$('pending-message').hidden)$('pending-message').textContent=[pending.text,files.length+' 张图片',pending.status].filter(Boolean).join('\n');
    };
    xhr.onerror=xhr.onabort=xhr.ontimeout=()=>reject(new TypeError('upload not confirmed'));
    xhr.onload=()=>resolve({status:xhr.status,ok:xhr.status>=200&&xhr.status<300,json:async()=>JSON.parse(xhr.responseText)});
    xhr.send(form);
  });
}
composer.addEventListener('submit',async e=>{
  e.preventDefault();
  const text=input.value.trim();
  if(!writing||(!text&&!writing.files.length)||$('send').disabled||sending)return;
  const task=selected();
  const id=composingNew?'':data.id;
  const space=composingNew?spaceChoice:task.space;
  const mode=composingNew?'new':task.state==='running'?(queued||!task.steerable?'queue':'append'):'continue';
  const key=activeKey,requestId=requestKey(),draft=writing,files=draft.files;
  const starting=mode==='new'||mode==='continue';
  const payload={id,space,mode,text,requestId,...(starting?draft.settings:{})};
  sending=true;input.value=draft.text='';draft.files=[];paintAttachments();
  pending={id,text,requestId,count:files.length,status:'正在发送…',after:composingNew?0:data.items.length};
  fitInput();updateComposer();bottom();
  if(narrow.matches)input.blur();
  try{
    const r=await submitMessage(payload,files);
    if(r.status===401){login('配对已失效，请重新连接');return;}
    const result=await r.json();
    if(!r.ok)throw new Error(result.message||'未能发送，请再试一次。');
    if(pending){pending.id=result.id;pending.status=result.delivery==='queued'?'已排队，等待执行':'已送达';}
    if(starting){draft.settings={};draft.beforePersistent=null;}
    if(result.delivery==='queued')toast('已加入 Codex 队列');
    if(result.delivery==='steered')toast('已追加到当前任务');
    if(mode==='new'&&key===activeKey){
      if(draft.text){
        drafts.set(result.id,{...draft});draft.text='';
      }
      scope='';$('scope').value='';filter='all';search=$('search').value='';
      switchTask(result.id);
    }else if(key===activeKey)sync(true);
  }catch(err){
    pending=null;
    if(drafts.get(key)===draft){
      draft.text=[text,draft.text].filter(Boolean).join('\n');
      draft.files=files;
      if(activeKey===key){input.value=draft.text;paintAttachments();fitInput();}
    }
    toast(err instanceof TypeError?'发送未确认，请检查连接和任务记录。':err.message);
  }finally{
    if(drafts.get(key)!==draft||draft.files!==files)files.forEach(releasePhoto);
    sending=false;sendState();if(!switching&&!$('shell').hidden)updateComposer();
  }
});

function viewport(){
  $('shell').classList.toggle('short-view',narrow.matches&&(window.visualViewport?.height||innerHeight)<450);
  if(!composer.hidden)fitInput();
  if(!window.visualViewport||!narrow.matches||visualViewport.scale!==1){
    document.body.style.removeProperty('--view-height');document.body.style.removeProperty('--view-top');return;
  }
  document.body.style.setProperty('--view-height',visualViewport.height+'px');
  document.body.style.setProperty('--view-top',visualViewport.offsetTop+'px');
  if(pinned&&prefs.follow&&!composingNew)bottom();
}
window.visualViewport?.addEventListener('resize',viewport);
window.visualViewport?.addEventListener('scroll',viewport);
document.addEventListener('visibilitychange',()=>{if(document.hidden)listenTo('');});
viewport();
if(pairCode){pair(pairCode);pairCode=null;}else sync(true);
