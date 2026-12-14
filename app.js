'use strict';
const $ = id => document.getElementById(id);
const narrow = matchMedia('(max-width: 800px), (orientation: landscape) and (max-height: 500px)');
const icons = {
  bolt:'M13.5 2 4 14h7l-1 8L20 9h-7l.5-7Z',
  infinity:'M12 12C9 8 7.8 6.8 5.6 6.8a5.2 5.2 0 0 0 0 10.4c2.2 0 3.4-1.2 6.4-5.2s4.2-5.2 6.4-5.2a5.2 5.2 0 0 1 0 10.4C16.2 17.2 15 16 12 12Z',
  camera:'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  edit:'M13 4H6a3 3 0 00-3 3v11a3 3 0 003 3h11a3 3 0 003-3v-7M17 4l3 3M10 14l1-4 7-7a2.12 2.12 0 013 3l-7 7-4 1Z',
  up:'M12 20V4M5 11l7-7 7 7',
  menu:'M3 6h18M3 12h12M3 18h18',
  panel:'M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2M9 4v16',
  search:'M17 10a7 7 0 11-14 0 7 7 0 0114 0Zm-2 5 6 6',
  folder:'M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2ZM3 10h18',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  activity:'M2 12h5l3-9 4 18 3-9h5',
  star:'m12 2.8 2.9 5.95 6.6.95-4.8 4.65 1.14 6.55L12 17.8l-5.84 3.1 1.14-6.55-4.8-4.65 6.6-.95Z',
  right:'m9 6 6 6-6 6', down:'M12 4v16M5 13l7 7 7-7', arrow:'M5 12h14M13 6l6 6-6 6',
  settings:'M10 3h4l.7 2.2 2 .9 2.2-.9 2 3.5-1.7 1.6v3.4l1.7 1.6-2 3.5-2.2-.9-2 .9L14 21h-4l-.7-2.2-2-.9-2.2.9-2-3.5 1.7-1.6v-3.4L3.1 8.7l2-3.5 2.2.9 2-.9ZM15.3 12a3.3 3.3 0 11-6.6 0 3.3 3.3 0 016.6 0Z',
  desktop:'M5 4h14a2 2 0 012 2v10H3V6a2 2 0 012-2ZM12 16v4m-5 0h10',
  phone:'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2Zm3 17h2',
  more:'M5 12h.02M12 12h.02M19 12h.02',
  close:'M6 6l12 12M18 6 6 18', plus:'M12 5v14M5 12h14',
  check:'m5 12 4 4L19 6', done:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM8 12l3 3 5-6',
  stopped:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM9 9h6v6H9Z',
  command:'M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1ZM7 9l3 3-3 3m6 0h4',
  files:'M6 3h9l5 5v13H4V5a2 2 0 012-2ZM14 3v6h6m-12 4h8m-8 4h6',
  image:'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2ZM3 18l5-5 3 3 5-6 5 6M10 8a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0Z',
  images:'M4 8h10a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2v-9a2 2 0 012-2ZM2 18l4-4 3 3 3-3 4 4M7 5l.4-1.5a2 2 0 012.4-1.4l10 2.6a2 2 0 011.4 2.4l-2.4 9.3M11 12h.1',
  web:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM3 12h18M12 3q-8 9 0 18 8-9 0-18Z',
  tool:'M4 5h6v6H4zm11 0h5v6h-5zm-11 10h6v5H4zm11 0h5v5h-5z',
  summary:'M9 17c0-3-4-4-4-8a7 7 0 0114 0c0 4-4 5-4 8Zm1 4h4m-2-4v-6m-2-2 2 2 2-2',
  copy:'M10 9h9a2 2 0 012 2v9a1 1 0 01-1 1H10a1 1 0 01-1-1V10a1 1 0 011-1ZM5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1',
  share:'M12 15V2M7 7l5-5 5 5M7 10H4v11h16V10h-3',
  lock:'M6 10h12a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2v-7a2 2 0 012-2Zm2 0V7a4 4 0 018 0v3m-4 4v3',
  clock:'M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM12 7v5l3 2',
  refresh:'M20 10a8 8 0 00-15-2L3 11m0-6v6h6m-5 3a8 8 0 0015 2l2-3m0 6v-6h-6'
};
function icon(name, cls='') {
  return '<svg class="icon '+cls+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='more'?3.4:1.8)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(icons[name]||icons.activity)+'"/></svg>';
}
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
const esc = str=>String(str??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const md = window.markdownit({html:false,linkify:false,breaks:true});
const localPhoto=src=>/^\/api\/media\/(?:[a-zA-Z0-9_-]{43}|missing)$/.test(src);
function photo(src,alt){
  const name=esc(alt||'图片');
  if(/^https?:\/\//i.test(src))return '<a class="external-photo" href="'+esc(src)+'" target="_blank" rel="noopener noreferrer">'+icon('image')+name+' ↗</a>';
  if(!localPhoto(src)||src.endsWith('/missing'))return '<span class="missing-photo">'+icon('image')+'原图不可用，请在电脑端查看</span>';
  return '<button type="button" class="photo" data-do="openPhoto" aria-label="查看大图 · '+name+'">'+
    '<img data-src="'+esc(src)+'" alt="'+name+'" loading="lazy" decoding="async">'+
    '<span class="photo-error">'+icon('refresh')+'图片不可用，轻点重试</span></button>';
}
function gallery(images){
  if(!images?.length)return '';
  return '<div class="gallery" role="group" aria-label="图像预览">'+images.map(p=>photo(p.src,p.alt)).join('')+'</div>';
}
const thumbUrl=img=>img.dataset.src+'?thumb=1';
md.validateLink = href=>/^https?:\/\//i.test(href)||localPhoto(href);
md.renderer.rules.image=(tokens,i)=>photo(tokens[i].attrGet('src')||'',tokens[i].content);
md.renderer.rules.link_open = (tokens,i,options,env,self)=>{
  tokens[i].attrSet('target','_blank');
  tokens[i].attrSet('rel','noopener noreferrer');
  return self.renderToken(tokens,i,options);
};
md.renderer.rules.fence = (tokens,i)=>'<div class="code"><div>'+esc(tokens[i].info.split(/\s/)[0]||'代码')+
  '<button data-do="copyCode" aria-label="复制代码">'+icon('copy')+'复制</button></div><pre><code>'+esc(tokens[i].content)+'</code></pre></div>';
md.renderer.rules.table_open = ()=>'<div class="table"><table>';
md.renderer.rules.table_close = ()=>'</table></div>';
const rendered=new Map();
function renderText(text) {
  if(rendered.has(text))return rendered.get(text);
  // Local file links are not navigable on the phone. Keep their descriptive names.
  const html='<div class="md">'+md.render(text.replace(/(!?)\[([^\]]+)\]\((?:\/|[A-Z]:[\\/]|file:)[^)\n]*\)/gi,
    (all,image,label)=>image?all:label))+'</div>';
  if(rendered.size>=160)rendered.delete(rendered.keys().next().value);
  if(text.length<40000)rendered.set(text,html);
  return html;
}
function saved(key,def) { try { return JSON.parse(localStorage.getItem('live-'+key))??def; } catch { return def; } }
function save(key,val) { try { localStorage.setItem('live-'+key,JSON.stringify(val)); } catch {} }
const prefs = {theme:'auto',size:'normal',times:true,expand:true,details:true,follow:true,keepDrafts:true,...saved('prefs',{})};
const favorites = new Set(saved('stars',[]));
const data = {id:'', list:[], spaces:[], items:[], offset:0, local:false, workspace:'',revision:''};
let scope='',shown=60,composingNew=false,spaceChoice='', switching=false;
const spaceName=id=>data.spaces.find(s=>s.id===id)?.name||data.workspace;
const scrollBox = $('scroll');
const selected = ()=>data.list.find(t=>t.id===data.id);
const pad = n=>String(n).padStart(2,'0');
const time = at=>{const d=new Date(at);return pad(d.getHours())+':'+pad(d.getMinutes());};
const exactTime=at=>time(at)+':'+pad(new Date(at).getSeconds());
const took=ms=>ms>0?(ms<1000?Math.round(ms)+' ms':ms<60000?(ms/1000).toFixed(1)+' s':duration(ms)):'';
const duration = ms=>{
  const s=Math.max(0,Math.floor(ms/1000));
  return (s>=3600?Math.floor(s/3600)+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60);
};
const states = {running:'运行中',done:'已完成',stopped:'已中断',error:'运行失败',idle:'等待中'};
let filter='all', search='', delayId, controller, reconnects=0, previous='', focusTask='', pinned=true;
let newItems=0, disconnected=false, timeDelta=0, toastTimer, lastPaired, network=0;
let pairCode = new URLSearchParams(location.hash.slice(1)).get('pair');
const requestedTask=new URLSearchParams(location.hash.slice(1)).get('task');
if(requestedTask&&/^[\w-]{1,100}$/.test(requestedTask))data.id=requestedTask;
let pairOnStart = location.hash==='#connect', loadMore=false, stopped=false;
if (location.hash) history.replaceState({},'',location.pathname);
function toast(msg) {
  const parent=$('dialog').open?$('dialog'):document.body;
  if ($('toast').parentNode!==parent) parent.append($('toast'));
  $('toast').textContent=msg;
  $('toast').hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('toast').hidden=true,2400);
}
if(window.ResizeObserver){
  new ResizeObserver(()=>{
    document.body.style.setProperty('--footer-size',$('footer').offsetHeight+'px');
  }).observe($('footer'));
}
function preferences() {
  const root=document.documentElement;
  root.dataset.theme=prefs.theme==='auto'?(narrow.matches||matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):prefs.theme;
  root.dataset.size=prefs.size;
  root.classList.toggle('no-times',!prefs.times);
  document.querySelector('meta[name="theme-color"]').content=root.dataset.theme==='dark'?'#18191d':'#ffffff';
  $('follow').setAttribute('aria-checked',String(prefs.follow));
  save('prefs',prefs);
}
preferences();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',preferences);
function day(at) {
  const d=new Date(at), today=new Date();
  if(d.toDateString()===today.toDateString()) return '今天';
  today.setDate(today.getDate()-1);
  if(d.toDateString()===today.toDateString()) return '昨天';
  return (today.getFullYear()===d.getFullYear()?'':d.getFullYear()+' 年 ')+(d.getMonth()+1)+' 月 '+d.getDate()+' 日';
}
function isMatch(t,mode) {
  if(scope&&t.space!==scope)return false;
  if(mode==='archive')return !!t.archived;
  if(t.archived)return false;
  return mode==='all' || (mode==='running'?t.state==='running':favorites.has(t.id));
}
function drawList() {
  for (const b of $('filters').children) {
    b.classList.toggle('selected',b.dataset.filter===filter);
    b.lastElementChild.textContent=data.list.filter(t=>isMatch(t,b.dataset.filter)).length;
  }
  const byDay=new Map();
  const matches=data.list.filter(t=>isMatch(t,filter)&&(!search||(t.title+' '+spaceName(t.space)).toLowerCase().includes(search)));
  for(const t of matches.slice(0,shown)) {
    const d=day(t.at);
    if(!byDay.has(d)) byDay.set(d,[]);
    byDay.get(d).push(t);
  }
  let html='';
  for(const [d,group] of byDay) {
    html+='<h3>'+esc(d)+'</h3>';
    for(const t of group) {
      html+='<button data-task="'+esc(t.id)+'" class="task '+t.state+(!composingNew&&t.id===data.id?' active':'')+'" title="'+esc(t.title)+'">'+
        '<span class="badge" aria-label="'+states[t.state]+'">'+(t.state==='running'?'<span class="spinner"></span>':icon(t.state))+'</span>'+
        '<span>'+esc(t.title)+'<small>'+esc(spaceName(t.space))+'</small></span><time>'+time(t.at)+'</time></button>';
    }
  }
  if(matches.length>shown)html+='<button class="load" data-do="moreTasks">加载更多任务</button>';
  if(html!==drawList.last){
    $('tasks').innerHTML=html||'<p class="no-match">'+(search?'未找到匹配的任务':filter==='stars'?'点击任务标题旁的星标收藏':filter==='running'?'暂无运行中的任务':'暂无任务')+'</p>';
    drawList.last=html;
  }
  $('star').classList.toggle('starred',favorites.has(data.id));
  $('star').setAttribute('aria-pressed',String(favorites.has(data.id)));
}
function toolGroup(rows,key) {
  const kinds={command:'条命令',files:'次文件变更',tool:'次工具调用',web:'次网页检索',image:'次图片查看'};
  const first=rows[0];
  if(first.kind==='image'&&first.images?.length){
    const pictures=rows.flatMap(r=>r.images);
    const verb=first.text==='生成图片'?'已生成':'已查看';
    return '<details class="tools image-set" data-key="'+key+'" open><summary>'+icon('images')+
      '<span class="op-label">'+verb+' '+pictures.length+' 张图像</span>'+icon('right','chev')+'</summary>'+
      gallery(pictures)+'</details>';
  }
  let title=rows.length===1 ? first.text : rows.length+' '+kinds[first.kind];
  if (first.kind==='files'||first.kind==='image') {
    const names=[...new Set(rows.flatMap(r=>r.files||[]).map(s=>s.split(/\s{3}\+/)[0].split(/[/\\]| {2}/).at(-1)))];
    const noun=first.kind==='image'?'张图片':'个文件';
    if(names.length) title=(first.kind==='image'?'查看':'变更')+' '+(names.length>1?names.length+' '+noun+' · ':'')+names.slice(0,2).join('、')+(names.length>2?' 等':'');
  }
  const count = rows.filter(r=>r.status==='error').length;
  const note = rows.some(r=>r.status==='running')?'<span class="spinner"></span>':count ? '<span class="warn">'+count+' 次未成功</span>' : '';
  let details='';
  for(const r of rows) {
    const extra = r.files || r.sources || r.steps || [];
    const note=r.status==='running'?'执行中':Number.isInteger(r.code)?'退出码 '+r.code:r.status==='error'?'未成功':'';
    details+='<div class="op"><div><time class="stamp">'+exactTime(r.at)+'</time><span>'+esc(r.text)+'</span><small'+(r.status==='error'?' class="warn"':'')+'>'+
      [note,took(r.took)].filter(Boolean).join(' · ')+'</small></div>'+
      extra.map(f=>'<code>'+esc(f)+'</code>').join('')+'</div>';
  }
  const open=data.live&&prefs.details;
  return '<details class="tools" data-key="'+key+'"'+(open?' open':'')+'><summary>'+icon(first.kind)+'<span class="op-label">'+esc(title)+'</span>'+note+icon('right','chev')+'</summary>'+
    '<div class="ops">'+details+'</div></details>';
}
// Cap the DOM independently of the history fetched for review. Adjacent windows
// overlap so a visible message can remain at the same point while scrolling.
const historyWindow={lo:0,hi:0,first:'',task:'',size:130,step:64};
function streamBlocks(lo=0,hi=data.items.length) {
  const blocks=[];
  let flow=null,date='',lastKind='';
  const items=data.items;
  const add=(key,html)=>(flow||blocks).push({key,html});
  if(lo||data.offset)add('older','<button class="load" data-do="older">查看更早的记录</button>');
  for(let i=lo;i<hi;i++) {
    const r=items[i], key='item-'+esc(r.id||data.offset+i);
    const at='<time class="stamp">'+time(r.at)+'</time>';
    if(day(r.at)!==date) {
      flow=null;date=day(r.at);
      add('date-'+key,'<div class="date'+(date==='今天'?' today':'')+'"><span>'+esc(date)+'</span></div>');
    }
    if(r.kind==='thinking'){
      let elapsed=r.took;
      while(i+1<hi&&items[i+1]?.kind==='thinking')elapsed+=items[++i].took;
      if(elapsed>=1000&&prefs.details){
        add(key,'<div class="thinking-time">'+icon('clock')+'思考用时 '+took(elapsed)+'</div>');
      }
      continue;
    }
    if(r.kind==='user') {
      flow=null;
      const body=r.images?.length&&r.text==='图片'?'':esc(r.text.trim());
      add(key,'<div class="question"><div>'+gallery(r.images)+(body?'<span>'+body+'</span>':'')+'</div>'+at+'</div>');
    } else if(r.kind==='end') {
      flow=null;
      if (r.text!=='done' || i!==items.length-1)
        add(key,'<div class="turn-end">'+icon(r.text==='done'?'done':'stopped')+states[r.text]+(r.elapsed>0?' · '+duration(r.elapsed):'')+'</div>');
    } else {
      if(!flow) {
        flow=[];
        blocks.push({key:'turn-'+key,flow,html:'<section class="turn"><div class="agent"><img src="/logo.svg" width="26" height="26" alt=""><strong>Codex</strong>'+at+'</div><div class="flow"></div></section>'});
      }
      if(r.kind==='answer' || r.kind==='progress') {
        add(key,'<div class="message '+r.kind+'">'+renderText(r.text)+(r.kind==='answer'?'<button class="copy" data-copy="'+i+'" title="复制回复" aria-label="复制回复">'+icon('copy')+'</button>':'')+'</div>');
      } else if(r.kind==='summary') {
        add(key,'<details class="thought" data-key="'+key+'" '+(prefs.expand?'open':'')+'><summary>'+icon('summary')+'思考摘要'+icon('right','chev')+
          '<time class="stamp">'+exactTime(r.at)+(r.took?' · '+took(r.took):'')+'</time></summary>'+renderText(r.text)+'</details>');
      } else {
        const rows=[r];
        while(i+1<hi&&items[i+1]?.kind===r.kind&&day(items[i+1].at)===date){
          const next=items[i+1];
          if(r.images?.length||next.images?.length){
            if(r.kind!=='image'||r.text!==next.text||!r.images?.length||!next.images?.length)break;
          }
          rows.push(items[++i]);
        }
        add(key,toolGroup(rows,key));
        if(r.kind!=='image'&&r.images?.length)add('photos-'+key,gallery(r.images));
      }
    }
    lastKind=r.kind;
  }
  if(hi<items.length){
    flow=null;
    add('newer','<button class="load" data-do="newer">继续向下阅读</button>');
  }else if(selected()?.state==='running' && lastKind!=='answer') {
    add('working','<div class="working"><span></span><span></span><span></span>正在处理</div>');
  }
  if(!blocks.length)add('empty','<div class="empty">'+icon('activity')+'<h2>等待新任务</h2><p>在电脑的这个工作区开始 Codex 任务，进度会自动显示在这里。</p></div>');
  return blocks;
}
// Keep old message nodes intact while Codex appends text or updates a single operation.
const blockInfo=new WeakMap();
const blockTemplate=document.createElement('template');
function mountImages(node,old){
  const existing=new Map();
  if(old)for(const image of old.querySelectorAll('.photo img')){
    const src=image.dataset.src;
    if(!existing.has(src))existing.set(src,[]);
    existing.get(src).push(image);
  }
  for(const img of node.querySelectorAll('img[data-src]')){
    const reuse=existing.get(img.dataset.src)?.shift();
    if(reuse){
      reuse.alt=img.alt;
      if(reuse.closest('.failed'))img.parentElement.classList.add('failed');
      img.replaceWith(reuse);
    }else img.src=thumbUrl(img);
  }
}
// Appending a viewed picture must not reset an iPhone's horizontal scroll or reload earlier images.
function extendStrip(prior,next){
  if(!prior?.classList.contains('image-set')||!next.classList.contains('image-set'))return false;
  const row=prior.querySelector('.gallery'),incoming=next.querySelector('.gallery');
  const count=row.children.length;
  if(incoming.children.length<=count)return false;
  for(let i=0;i<count;i++){
    const previous=row.children[i].querySelector('img'),current=incoming.children[i].querySelector('img');
    if(previous?.dataset.src!==current?.dataset.src||previous?.alt!==current?.alt)return false;
  }
  prior.querySelector('.op-label').textContent=next.querySelector('.op-label').textContent;
  for(const photo of [...incoming.children].slice(count)){
    row.append(photo);
    mountImages(photo);
  }
  return true;
}
function updateBlocks(parent,blocks,force){
  const old=new Map();
  for(const node of parent.children)old.set(blockInfo.get(node)?.key,node);
  let cursor=parent.firstElementChild;
  for(const {key,html,flow} of blocks){
    const prior=old.get(key);
    old.delete(key);
    let node=prior,stripLeft=0;
    if(!prior||blockInfo.get(prior).html!==html){
      blockTemplate.innerHTML=html;
      node=blockTemplate.content.firstElementChild;
      if(extendStrip(prior,node))node=prior;
      else{
        if(prior){
          if(!force&&node.tagName==='DETAILS'&&prior.tagName==='DETAILS')node.open=prior.open;
          stripLeft=prior.querySelector('.gallery')?.scrollLeft||0;
          if(cursor===prior)cursor=prior.nextElementSibling;
          prior.remove();
        }
        if(html.includes('data-src='))mountImages(node,prior);
      }
      blockInfo.set(node,{key,html});
    }
    if(node===cursor)cursor=cursor.nextElementSibling;
    else parent.insertBefore(node,cursor);
    if(stripLeft)node.querySelector('.gallery')?.scrollTo(stripLeft,0);
    if(flow)updateBlocks(node.lastElementChild,flow,force);
  }
  for(const node of old.values())node.remove();
}
function latest(){
  if(!composingNew&&historyWindow.task===data.id&&historyWindow.hi<data.items.length){
    pinned=true;drawStream(false,'latest');
  }
  bottom();
}
function bottom() {
  scrollBox.scrollTop=scrollBox.scrollHeight;
  pinned=true;
  newItems=0;
  $('jump').hidden=true;
}
function jumpLabel() {
  $('jump').hidden=historyWindow.hi>=data.items.length&&scrollBox.scrollHeight-scrollBox.scrollTop-scrollBox.clientHeight<75 && !newItems;
  $('jump').lastElementChild.textContent=newItems?newItems+' 条新记录':'回到最新';
}
let priorTop=0,historyFrame=0;
scrollBox.addEventListener('scroll',()=>{
  const gap=scrollBox.scrollHeight-scrollBox.scrollTop-scrollBox.clientHeight;
  pinned=gap<45&&historyWindow.hi>=data.items.length;
  if (pinned) newItems=0;
  jumpLabel();
  const top=scrollBox.scrollTop;
  const shift=top<priorTop&&top<140&&historyWindow.lo?'earlier':
    top>priorTop&&gap<140&&historyWindow.hi<data.items.length?'later':'';
  priorTop=top;
  if(shift&&!historyFrame&&!switching&&!composingNew){
    const id=data.id;
    historyFrame=requestAnimationFrame(()=>{
      historyFrame=0;
      if(!composingNew&&id===data.id&&!switching)drawStream(false,shift);
    });
  }
},{passive:true});
function readingAnchor(){
  const top=scrollBox.getBoundingClientRect().top;
  for(const node of $('stream').querySelectorAll('.question,.flow>*,.turn-end')){
    const rect=node.getBoundingClientRect();
    if(rect.bottom>top+10&&blockInfo.has(node))return {key:blockInfo.get(node).key,y:rect.top};
  }
}
function restoreAnchor(a){
  if(!a)return false;
  for(const node of $('stream').querySelectorAll('.question,.flow>*,.turn-end')){
    if(blockInfo.get(node)?.key!==a.key)continue;
    scrollBox.scrollTop+=node.getBoundingClientRect().top-a.y;
    return true;
  }
  return false;
}
const readPlaces=new Map();
function rememberReading(){
  if(!focusTask||focusTask!==data.id||switching||composingNew||!data.draftScope)return;
  const anchor=pinned?null:readingAnchor();
  if(anchor){
    readPlaces.set(data.id,{...anchor,id:data.id,scope:data.draftScope,
      last:data.items.at(-1)?.id,first:data.items[historyWindow.lo]?.id,at:Date.now()});
    if(readPlaces.size>32)readPlaces.delete(readPlaces.keys().next().value);
  }else readPlaces.delete(data.id);
  try{
    if(anchor)sessionStorage.setItem('live-position',JSON.stringify(readPlaces.get(data.id)));
    else sessionStorage.removeItem('live-position');
  }catch{}
}
function savedReading(){
  if(!data.draftScope||requestedTask===data.id)return;
  let saved=readPlaces.get(data.id);
  try{saved||=JSON.parse(sessionStorage.getItem('live-position'));}catch{}
  if(saved?.scope===data.draftScope&&saved.id===data.id&&Date.now()-saved.at<86400000)return saved;
}
addEventListener('pagehide',rememberReading);
function drawStream(force=false,shift='') {
  const task=selected();
  const changed=focusTask!==data.id;
  const sig=[data.id,task?.version,data.offset].join(':');
  if (!shift&&!force && !changed && sig===previous) return;
  const oldHeight=scrollBox.scrollHeight, oldTop=scrollBox.scrollTop;
  const loadingOlder=!changed && (loadingHistory||data.offset<Number(previous.split(':')[2]));
  const place=changed&&savedReading();
  const first=place?data.items.findIndex(i=>i.id===place.first):-1;
  const restoring=first>=0;
  const track=!restoring&&(changed||shift==='latest'||(!shift&&pinned&&prefs.follow&&!loadingOlder));
  const w=historyWindow,total=data.items.length;
  const anchor=restoring?place:!track&&(loadingOlder||shift||w.first!==data.items[w.lo]?.id)?readingAnchor():null;
  if(changed||w.task!==data.id||shift==='latest'){
    w.lo=restoring?first:Math.max(0,total-w.size);w.task=data.id;
    if(restoring){
      pinned=false;
      const prior=data.items.findIndex(i=>i.id===place.last);
      if(prior>=0)newItems=Math.max(0,total-prior-1);
    }
  }else{
    if(w.first&&w.first!==data.items[w.lo]?.id){
      const start=data.items.findIndex(r=>r.id===w.first);
      w.lo=start<0?Math.max(0,total-w.size):start;
    }
    if(shift==='earlier'||loadingHistory===true)w.lo=Math.max(0,w.lo-w.step);
    else if(shift==='later')w.lo=Math.max(0,Math.min(total-w.size,w.lo+w.step));
    else if(track&&total-w.lo>w.size+20)w.lo=Math.max(0,total-w.size);
  }
  w.hi=Math.min(total,w.lo+w.size+20);
  w.first=data.items[w.lo]?.id;
  $('shell').classList.toggle('history-window',w.hi<total);
  if(changed)$('stream').replaceChildren();
  updateBlocks($('stream'),streamBlocks(w.lo,w.hi),force);
  previous=sig;
  focusTask=data.id;
  if (track) bottom();
  else {
    if(!restoreAnchor(anchor))scrollBox.scrollTop=restoring||shift==='later'?0:oldTop+(loadingOlder||shift==='earlier'?scrollBox.scrollHeight-oldHeight:0);
    jumpLabel();
  }
  priorTop=scrollBox.scrollTop;
}
function clock() {
  const t=selected();
  if(!t?.start) { $('elapsed').textContent=''; return; }
  const stop=t.end || (disconnected?data.now:Date.now()+timeDelta);
  $('elapsed').textContent=duration(stop-t.start);
}
setInterval(clock,1000);
function render() {
  $('loading').hidden=$('login').hidden=true;
  $('shell').hidden=false;
  const t=selected();
  $('shell').dataset.state=t?.state||'idle';
  $('workspace').textContent=data.workspace;
  $('title').textContent=t?.title||'任务详情';
  document.title=t?t.title+' · Codex Live':'Codex Live';
  $('device-name').textContent=data.local?'电脑端':'手机端';
  $('invite').textContent=data.local?'连接手机':'添加到主屏幕';
  $('invite-note').textContent=data.local?'扫码同步与发送消息':'从桌面快速打开';
  $('star').disabled=!t;
  $('footer').hidden=!t;
  $('state').textContent=states[t?.state]||'';
  $('model').textContent=t?.model||'Codex';
  drawList();
  if(!composingNew)drawStream();
  updateComposer();
  clock();
  if (pairOnStart && data.local) {pairOnStart=false;showPairing();}
}

function online(ok) {
  disconnected=!ok;
  $('offline').hidden=ok;
  $('connection').textContent=ok?'实时同步':'已断开';
  $('shell').classList.toggle('disconnected',!ok);
  sendState();
  if(!ok && !$('loading').hidden) {
    $('loading').innerHTML='未能连接电脑，正在重试…<button class="text-button" data-do="retry">立即重试</button>';
  }
}
function post(path,body={}) {
  return fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
}
function login(message='') {
  clearTimeout(delayId);
  controller?.abort();
  $('dialog').close();
  $('viewer').close();
  $('shell').hidden=$('loading').hidden=true;
  $('login').hidden=false;
  $('pin-error').textContent=message;
  $('pin').value='';
  $('stream').replaceChildren();
  $('tasks').replaceChildren();
  clearSession();rendered.clear();
  if(data.draftScope)notebook.reset();
  readPlaces.clear();
  try{sessionStorage.removeItem('live-position');}catch{}
  data.draftScope='';data.id=requestedTask||'';
  data.items=[];data.list=[];data.spaces=[];previous=focusTask=data.revision='';
  data.catalog=null;drawList.last=null;
  document.title='Codex Live';
  if(narrow.matches) closeNav();
}
async function pair(code) {
  $('pair-form').querySelector('button').disabled=true;
  try {
    const r=await post('pair',{code});
    if(!r.ok) return login(r.status===429?'操作频繁，请稍后一分钟再试':'配对码无效，请查看电脑上的新配对码');
    $('pin-error').textContent='';
    await sync(true);
  } catch { login('无法连接电脑，请检查网络后重试'); }
  finally { $('pair-form').querySelector('button').disabled=false; }
}
$('pair-form').addEventListener('submit',e=>{e.preventDefault();pair($('pin').value);});
$('pin').addEventListener('input',e=>e.target.value=e.target.value.replace(/\D/g,'').slice(0,6));
async function sync(immediate=false) {
  clearTimeout(delayId);
  controller?.abort();
  const run=controller=new AbortController();
  const timer=setTimeout(()=>run.abort(),35000);
  let delay=10;
  try {
    const returnKey=!data.revision&&notebook.last();
    const q=new URLSearchParams({id:data.id||(returnKey&&!returnKey.startsWith('new:')?returnKey:''),wait:immediate?'':data.revision});
    if(data.catalog){
      q.set('catalog',data.catalog);
      q.set('asof',data.now);
      if(loadMore)q.set('older',loadMore==='review'?'review':'1');
      else if(focusTask===data.id && data.items.at(-1)?.id && !composingNew){
        q.set('generation',data.generation);
        q.set('since',data.items.length);
        q.set('anchor',data.items.at(-1).id);
      }
    }
    if (focusTask && focusTask===data.id) q.set('from',loadMore?Math.max(0,data.offset-120):data.offset);
    const r=await fetch('/api/sync?'+q,{cache:'no-store',signal:run.signal});
    if (controller!==run) return;
    if (r.status===401) return login(data.revision?'配对已失效，请重新连接':'');
    if (!r.ok) throw new Error('offline');
    reconnects=0;
    online(true);
    if (r.status!==204) {
      const next = await r.json();
      if (controller!==run) return;
      const before=selected();
      if(next.updates){
        const updated=new Map(next.updates.map(t=>[t.id,t]));
        next.list=data.list.map(t=>updated.get(t.id)||t).sort((a,b)=>Number(b.state==='running')-Number(a.state==='running')||b.at-a.at);
      }
      if(next.append)next.items=data.items.concat(next.items);
      if (before && next.id===focusTask && (!prefs.follow || !pinned)) {
        newItems+=Math.max(0,(next.list.find(t=>t.id===before.id)?.count||0)-before.count);
      }
      const first=!data.draftScope;
      Object.assign(data,next);
      if(next.draftScope){
        notebook.bind(next.draftScope);
        const last=first&&notebook.last();
        if(!requestedTask&&last&&last.startsWith('new:')&&notebook.read(last)&&data.spaces.some(s=>s.exists&&'new:'+s.id===last)){
          composingNew=true;spaceChoice=last.slice(4);
        }
      }
      loadingHistory=loadMore;loadMore=false;switching=false;
      timeDelta=data.now-Date.now();
      render();
      if(data.live)onAlerts(first);
      if(!sending&&writing?.attempt&&!writing.restoring)checkReceipt(writing);
      loadingHistory=false;
    }
  } catch {
    if (controller!==run || document.hidden) return;
    online(false);
    delay=Math.min(6000,700*2**reconnects++);
  } finally { clearTimeout(timer); }
  if (controller===run && !document.hidden) delayId=setTimeout(()=>sync(),delay);
}
function resume() {
  if (stopped || !$('login').hidden || document.hidden) return;
  sync(true);
}
addEventListener('online',resume);
addEventListener('offline',()=>online(false));
addEventListener('pageshow',e=>{if(e.persisted)resume();});
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) { rememberReading();clearTimeout(delayId);controller?.abort(); }
  else resume();
});
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const el=document.createElement('textarea');
    el.className='clip';el.value=text;($('dialog').open?$('dialog'):document.body).append(el);
    el.focus();el.select();el.setSelectionRange(0,text.length);
    const ok=document.execCommand('copy'); el.remove();
    if (!ok) return toast('请长按文字复制');
  }
  toast('已复制');
}
function dialog(title,html) {
  $('dialog-title').textContent=title;
  $('dialog-body').innerHTML=html;
  if(!$('dialog').open) $('dialog').showModal();
}
function install() {
  dialog('添加到主屏幕','<div class="install"><img src="/logo.svg" alt="" width="62" height="62"><b>Codex Live</b></div>'+
    '<ol><li>在 iPhone 上用 Safari 打开当前页面。</li><li>轻点分享按钮 '+icon('share')+'，选择「添加到主屏幕」。</li><li>若看到「作为网页 App 打开」，保持开启，然后轻点「添加」。</li></ol>'+
    '<p>首次从主屏幕打开时，如果提示配对，请输入电脑端「连接手机」中的 6 位码。</p>');
}
function pairingDialog() {
  const {pin,links,paired}=lastPaired;
  if(!links.length) return dialog('连接手机','<p>未找到局域网地址。请连接 Wi-Fi 或网线后重启服务。</p>');
  if(!links[network])network=0;
  const link=links[network] || links[0];
  dialog('连接手机','<div class="pairing">'+
    (links.length>1?'<div class="segments">'+links.map((n,i)=>'<button data-net="'+i+'" class="'+(link===n?'on':'')+'">'+esc(n.name)+'</button>').join('')+'</div>':'')+
    '<p>'+(link.secure?'信任本机证书后，用 Safari 扫码配对':link.name==='Tailscale'?'手机连接同一 Tailscale 网络后扫码':'请用连接到可信网络的手机扫码')+'</p>'+
    '<img class="qr" width="205" height="205" src="'+link.qr+'" alt="手机配对二维码">'+
    '<button data-do="copyUrl" class="text-button">'+esc(link.href)+icon('copy')+'</button>'+
    '<div class="pin-row">手动配对码 <strong>'+pin.slice(0,3)+' '+pin.slice(3)+'</strong></div>'+
    '<p class="hint">配对码每 5 分钟刷新，已配对设备可以查看和发起任务。'+(link.secure?'添加到主屏幕后可开启锁屏提醒。':'仅限可信网络，当前地址使用 HTTP 明文传输。')+'</p>'+
    (lastPaired.https?.available?'<button class="row row-link" data-do="tlsGuide">'+(link.secure?'查看证书与安装步骤':'配置 HTTPS 和锁屏通知')+icon('right')+'</button>':'')+
    (paired?'<button class="row row-link" data-do="devices">管理配对设备 · '+paired+icon('right')+'</button>':'')+
    '<div class="pair-foot"><button data-do="install">'+icon('share')+'主屏幕指南</button><button data-do="reset">'+icon('refresh')+'重置配对'+(paired?' ('+paired+')':'')+'</button></div></div>');
}
async function showPairing(preferSecure=false) {
  if(!data.local) return install();
  try {
    const r=await fetch('/api/pairing',{cache:'no-store'});
    if(!r.ok) throw new Error();
    lastPaired=await r.json();
    if(preferSecure===true)network=Math.max(0,lastPaired.links.findIndex(l=>l.secure));
    pairingDialog();
    clearTimeout(showPairing.timer);
    showPairing.timer=setTimeout(()=>{if($('dialog').open&&document.querySelector('.qr'))showPairing();},lastPaired.ttl||300000);
  } catch { toast('获取配对信息失败，请检查电脑连接'); }
}
function setting(title,name,options) {
  return '<div class="row"><span>'+title+'</span><div class="segments">'+Object.entries(options).map(([value,label])=>
    '<button data-setting="'+name+'" data-value="'+value+'" class="'+(prefs[name]===value?'on':'')+'">'+label+'</button>').join('')+'</div></div>';
}
function toggle(title,key) {
  return '<div class="row"><span>'+title+'</span><button class="toggle" aria-label="'+title+'" role="switch" aria-checked="'+prefs[key]+'" data-toggle="'+key+'"><span class="switch"></span></button></div>';
}
function settings() {
  dialog('阅读设置',(data.live&&!composingNew&&selected()?'<button class="row row-link" data-do="review"><span>任务回顾 · 摘要与图片</span>'+icon('right')+'</button>':'')+
    setting('外观','theme',{auto:'自动',light:'浅色',dark:'深色'})+setting('正文大小','size',{small:'小',normal:'标准',large:'大'})+
    toggle('显示消息时间','times')+toggle('默认展开思考摘要','expand')+toggle('默认展开执行详情','details')+
    toggle('在此设备上保留草稿 7 天','keepDrafts')+
    (data.live?'<button class="row row-link" data-do="notifications"><span>通知与活动</span><b>'+(data.pushActive?'已开启':'')+icon('right')+'</b></button>':'')+
    '<button class="row row-link" data-do="pair">'+(data.local?'连接手机':'添加到主屏幕')+icon('right')+'</button>'+
    '<button class="row row-link" data-do="sync">同步状态'+icon('right')+'</button>'+
    (!data.local?'<button class="exit" data-do="logout">断开这台设备</button>':''));
}
function info() {
  dialog('同步状态','<div class="row"><span>工作区</span><b>'+esc(data.workspace)+'</b></div>'+
    '<div class="row"><span>电脑连接</span><b>'+(disconnected?'已断开':'已连接')+'</b></div>'+
    '<div class="row"><span>运行中</span><b>'+data.list.filter(t=>t.state==='running').length+' 个任务</b></div>'+
    '<p>已同步 '+data.spaces.length+' 个工作区。手机发起的对话支持流式输出和追加。电脑端占用的任务可排队，进度会在记录写入后出现。</p>'+
    '<p>请保持电脑和服务运行。手机回到前台会自动获取最新进度。</p><button class="primary" data-do="retry">立即同步</button>'+
    (data.local?'<button class="exit" data-do="stop">停止本机看板服务</button>':''));
}
function openNav() {
  $('shell').classList.remove('collapsed');
  $('shell').classList.add('nav-open');
  if(narrow.matches) document.querySelector('main').inert=true;
}
function closeNav() {
  $('shell').classList.remove('nav-open');
  if(!narrow.matches) $('shell').classList.add('collapsed');
  document.querySelector('main').inert=false;
}
narrow.addEventListener('change',()=>{
  preferences();
  $('shell').classList.remove('nav-open','collapsed');
  document.querySelector('main').inert=false;
});
function setFilter(value) {filter=value;shown=60;drawList();$('tasks').scrollTop=0;}
$('search').addEventListener('input',e=>{search=e.target.value.trim().toLowerCase();setFilter(filter);});
document.addEventListener('keydown',e=>{
  if ($('dialog').open || $('viewer').open || $('shell').hidden) return;
  if ((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k') {
    e.preventDefault();openNav();$('search').focus();
  }
  if (e.key==='Escape' && narrow.matches) closeNav();
});
$('dialog').addEventListener('click',e=>{
  if(e.target===$('dialog')) {
    const r=e.target.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();
  }
});
function review(tab='summary'){
  const summaries=data.items.filter(i=>i.kind==='summary').reverse();
  const photos=new Map();
  for(const item of data.items){
    for(const p of item.images||[])if(localPhoto(p.src)&&!p.src.endsWith('/missing'))photos.set(p.src,p.alt);
    if(item.text?.includes('/api/media/')){
      for(const m of item.text.matchAll(/!\[([^\]\n]*)\]\((\/api\/media\/[a-zA-Z0-9_-]{43})\)/g))photos.set(m[2],m[1]);
    }
  }
  for(const img of $('stream').querySelectorAll('.photo img'))photos.set(img.dataset.src,img.alt);
  const tabs='<div class="segments review-tabs">'+
    '<button class="'+(tab==='summary'?'on':'')+'" data-do="review">思考摘要 '+summaries.length+'</button>'+
    '<button class="'+(tab==='photos'?'on':'')+'" data-do="reviewPhotos">图片 '+photos.size+'</button></div>';
  const paragraphs=summaries.map(i=>'<article><time>'+day(i.at)+' · '+exactTime(i.at)+(i.took?' · '+took(i.took):'')+'</time>'+
    renderText(i.text)+'</article>').join('');
  const grid='<div class="photo-grid">'+[...photos].reverse().map(([src,alt])=>photo(src,alt)).join('')+'</div>';
  const body=tab==='photos'?photos.size?grid:'<p>已加载的记录中没有可预览的图片。</p>':
    paragraphs||'<p>已加载的记录中没有公开思考摘要。</p>';
  dialog('任务回顾',tabs+(data.offset?'<button class="load" data-do="reviewOlder">载入更早的记录</button>':'')+
    '<div id="review-body" data-tab="'+tab+'">'+body+'</div>');
  for(const img of $('review-body').querySelectorAll('.photo img'))img.src=thumbUrl(img);
  $('dialog').scrollTop=0;
}
async function reviewOlder(b){
  const mode=$('review-body'),id=data.id;
  b.disabled=true;b.textContent='正在读取历史记录…';
  loadMore='review';
  await sync(true);
  if($('dialog').open&&mode.isConnected&&id===data.id){
    review(mode.dataset.tab);
    if(disconnected||data.warning)toast(data.warning||'连接断开，请稍后重试');
  }
}
const viewer=$('viewer'),stage=$('photo-stage');
let album=[],currentPhoto=0;
document.addEventListener('error',e=>{
  if(e.target.matches?.('.photo img'))e.target.parentElement.classList.add('failed');
},true);
document.addEventListener('load',e=>{
  if(e.target.matches?.('.photo img'))e.target.parentElement.classList.remove('failed');
},true);
$('stream').addEventListener('click',e=>{
  if(e.target.closest('.photo'))e.preventDefault();
});
function showPhoto(index){
  if(!album.length)return;
  currentPhoto=(index+album.length)%album.length;
  const original=album[currentPhoto];
  const img=new Image();
  img.alt=original.alt;
  img.decoding='async';
  img.fetchPriority='high';
  img.onload=()=>{if(img.parentElement===stage)stage.classList.remove('loading-photo');};
  img.onerror=()=>{
    if(img.parentElement!==stage)return;
    stage.classList.remove('loading-photo');
    stage.textContent='无法打开原图，请确认电脑上的文件仍可用。';
  };
  stage.classList.remove('zoomed');
  stage.classList.add('loading-photo');
  stage.replaceChildren(img);
  stage.scrollTo(0,0);
  img.src=original.dataset.src;
  $('zoom-photo').textContent='放大';
  $('viewer-count').textContent=(currentPhoto+1)+' / '+album.length;
  viewer.querySelectorAll('.viewer-nav .icon-btn').forEach(b=>b.hidden=album.length===1);
  if(!viewer.open)viewer.showModal();
}
function openPhoto(b){
  const img=b.querySelector('img');
  if(b.classList.contains('failed')){
    b.classList.remove('failed');
    img.src=thumbUrl(img);
    return;
  }
  const group=b.closest('.gallery,.message,#review-body,.thought')||$('stream');
  album=[...group.querySelectorAll('.photo:not(.failed) img')];
  showPhoto(album.indexOf(img));
}
function zoomPhoto(){
  const img=stage.querySelector('img');
  if(!img)return;
  const enlarged=stage.classList.toggle('zoomed');
  $('zoom-photo').textContent=enlarged?'适应屏幕':'放大';
  if(enlarged){
    stage.scrollTop=(stage.scrollHeight-stage.clientHeight)/2;
    stage.scrollLeft=(stage.scrollWidth-stage.clientWidth)/2;
  }
}
let swipeStart=null,ignoreTapUntil=0;
stage.addEventListener('touchstart',e=>{
  swipeStart=e.touches.length===1&&album.length>1&&!stage.classList.contains('zoomed')?
    {x:e.touches[0].clientX,y:e.touches[0].clientY}:null;
},{passive:true});
stage.addEventListener('touchcancel',()=>{swipeStart=null;});
stage.addEventListener('touchend',e=>{
  if(!swipeStart)return;
  const dx=e.changedTouches[0].clientX-swipeStart.x,dy=e.changedTouches[0].clientY-swipeStart.y;
  swipeStart=null;
  if(Math.abs(dx)<42||Math.abs(dx)<1.4*Math.abs(dy))return;
  if(e.cancelable)e.preventDefault();
  ignoreTapUntil=performance.now()+300;
  showPhoto(currentPhoto+(dx<0?1:-1));
},{passive:false});
stage.addEventListener('click',()=>{if(performance.now()>=ignoreTapUntil)zoomPhoto();});
viewer.addEventListener('keydown',e=>{
  if(e.key==='ArrowLeft')showPhoto(currentPhoto-1);
  if(e.key==='ArrowRight')showPhoto(currentPhoto+1);
});
viewer.addEventListener('close',()=>{stage.replaceChildren();album=[];});
const actions={
  review:()=>review(),reviewPhotos:()=>review('photos'),reviewOlder,
  openPhoto,zoomPhoto,closePhoto:()=>viewer.close(),
  prevPhoto:()=>showPhoto(currentPhoto-1),nextPhoto:()=>showPhoto(currentPhoto+1),
  close:()=>$('dialog').close(),closeNav,openNav,install,settings,pair:showPairing,sync:info,
  jump:latest, retry:()=>{$('dialog').close();sync(true);},
  star:()=>{
    if(!data.id)return;
    if(favorites.has(data.id)) favorites.delete(data.id);
    else favorites.add(data.id);
    save('stars',[...favorites]);drawList();
    toast(favorites.has(data.id)?'已收藏任务':'已取消收藏');
  },
  follow:()=>{prefs.follow=!prefs.follow;preferences();if(prefs.follow)latest();},
  copyCode:b=>copy(b.closest('.code').querySelector('code').textContent),
  copyUrl:()=>copy(lastPaired.links[network].href),
  older:()=>{if(historyWindow.lo)return drawStream(false,'earlier');loadMore=true;sync(true);},
  newer:()=>drawStream(false,'later'),
  stop:()=>dialog('停止看板服务','<p>所有查看设备将断开，需要重新运行「启动任务看板.cmd」才能再次连接。电脑端的 Codex 任务会继续运行。</p><button class="primary" data-do="confirmStop">确认停止看板</button>'),
  confirmStop:async()=>{
    try {
      const response=await post('stop');
      if(response.status===409)return toast((await response.json()).message);
      if(!response.ok)throw new Error();
      stopped=true;
      clearTimeout(delayId);
      controller?.abort();controller=null;
      $('dialog').close();
      $('shell').hidden=true;
      $('loading').hidden=false;
      $('loading').textContent='看板已停止。双击「启动任务看板.cmd」可重新启动。';
    }catch{toast('停止服务失败');}
  },
  logout:async()=>{try { await post('logout');releasePush();login(); }catch {toast('未能断开连接');}},
  reset:()=>dialog('重置配对','<p>已配对的设备将断开，二维码和配对码也会更换。</p><button class="primary" data-do="confirmReset">重置并断开设备</button>'),
  confirmReset:async()=>{
    try { if(!(await post('reset')).ok) throw new Error(); await showPairing(); }catch{toast('重置失败');}
  }
};
document.addEventListener('click',e=>{
  const b=e.target.closest('button,[data-do]');
  if(!b) return;
  const d=b.dataset;
  if(d.do && Object.hasOwn(actions,d.do)) actions[d.do](b);
  else if(d.filter) setFilter(d.filter);
  else if(d.task) {
    if(narrow.matches) closeNav();
    switchTask(d.task);
  } else if(d.copy!==undefined) copy(data.items[Number(d.copy)].text);
  else if(d.net!==undefined) {network=Number(d.net);pairingDialog();}
  else if(d.setting || d.toggle) {
    if(d.setting)prefs[d.setting]=d.value;
    if(d.toggle)prefs[d.toggle]=!prefs[d.toggle];
    if(d.toggle==='keepDrafts'){
      if(!prefs.keepDrafts)notebook.forget();
      else{for(const draft of drafts.values())notebook.write(draft,true);notebook.view(activeKey);}
    }
    preferences();
    if(d.toggle==='expand'||d.toggle==='details')drawStream(true);
    if(pinned)bottom();
    settings();
  }
});
