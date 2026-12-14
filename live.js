'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {createHash}=require('node:crypto');
const {Codex}=require('./codex');
const {MediaIndex}=require('./media');
const {prepareImages}=require('./uploads');
const {isDeepStrictEqual}=require('node:util');
const {Task,visibleItem,short,normal}=require('./tasks');

const pageSize=80;
const error=(message,status=409)=>Object.assign(new Error(message),{public:true,status});
const keyOf=s=>createHash('sha256').update(s).digest('hex').slice(0,20);
const ended={completed:'done',interrupted:'stopped',failed:'error',inProgress:'running'};
const noPrivileges={sandbox:'workspace-write',approvalPolicy:'on-request'};
const safeFile=p=>typeof p==='string' && path.isAbsolute(p) && /^rollout-.*\.jsonl$/i.test(path.basename(p));
const textInput=text=>[{type:'text',text,text_elements:[]}];
const isFast=tier=>tier==='priority'||tier==='fast';

function modelCatalog(rows,config){
  const models=rows.filter(m=>!m.hidden&&m.model).map(m=>{
    const tiers=m.serviceTiers||[];
    const advertised=tiers.find(t=>isFast(t.id))?.id||
      (!tiers.length&&m.additionalSpeedTiers?.includes('fast')?'priority':'');
    return {
      id:m.model,name:m.displayName||m.model,efforts:(m.supportedReasoningEfforts||[]).map(o=>o.reasoningEffort),
      defaultEffort:m.defaultReasoningEffort,primary:m.isDefault,
      images:!m.inputModalities||m.inputModalities.includes('image'),
      fastTier:config.features?.fast_mode===false?'':advertised
    };
  });
  const m=models.find(m=>m.id===config.model)||models.find(m=>m.primary)||models[0];
  const defaults={model:m?.id||'',effort:m?.efforts.includes(config.model_reasoning_effort)?config.model_reasoning_effort:m?.defaultEffort,
    fast:!!m?.fastTier&&isFast(config.service_tier??rows.find(r=>r.model===m?.id)?.defaultServiceTier)};
  return {models,defaults};
}

function projectItem(item,root,at,media,thread,start) {
  if(!item?.type)return;
  const type=item.type.charAt(0).toUpperCase()+item.type.slice(1);
  const data={type,id:item.id,status:item.status};
  switch(type){
    case 'Reasoning': data.summary_text=item.summary; break;
    case 'AgentMessage': data.phase=item.phase;data.content=item.text;break;
    case 'UserMessage': data.content=item.content;break;
    case 'Plan': data.text=item.text;break;
    case 'CommandExecution': data.command=item.command;data.exit_code=item.exitCode;data.parsed_cmd=item.commandActions;break;
    case 'FileChange':data.changes=Object.fromEntries((item.changes||[]).map(f=>[f.path,{...f.kind,diff:f.diff}]));break;
    case 'McpToolCall':case 'DynamicToolCall':
      data.tool=item.tool;data.result=item.result;data.contentItems=item.contentItems;break;
    case 'CollabAgentToolCall':data.type='DynamicToolCall';data.tool=({spawnAgent:'启动子任务',wait:'等待子任务',sendInput:'发送补充指令',closeAgent:'结束子任务'})[item.tool]||'协作任务';break;
    case 'ContextCompaction':data.type='DynamicToolCall';data.tool='压缩对话上下文';break;
    case 'ImageGeneration':data.savedPath=item.savedPath;data.result=item.result;break;
    case 'ImageView':data.path=item.path;break;
    case 'WebSearch':data.action=item.action;data.results=item.results;data.query=item.query;break;
    default:return;
  }
  const since=start||item.startedAtMs;
  const end=item.completedAtMs||at;
  const elapsed=item.durationMs??(since&&end?Math.max(0,end-since):0);
  const entry=visibleItem(data,{started_at_ms:since||0,completed_at_ms:(since||0)+elapsed},root,media,thread);
  if(!entry?.text?.trim())return;
  return {...entry,id:item.id,at:end||since||Date.now(),
    ...(entry.kind==='user'&&typeof item.clientId==='string'?{clientId:item.clientId}:{})};
}

// An independent app-server reports another writer's current turn as interrupted.
// Consult only public lifecycle markers in the recent tail to disambiguate it.
function lifecycle(t,bytes=98304) {
  if(!t.file)return;
  let fd;
  try{
    fd=fs.openSync(t.file,'r');
    const size=fs.fstatSync(fd).size;
    t.size=size;
    const buf=Buffer.allocUnsafe(Math.min(bytes,size));
    const n=fs.readSync(fd,buf,0,buf.length,size-buf.length);
    const lines=buf.toString('utf8',0,n).split('\n');
    for(let i=lines.length-1;i>=0;i--){
      if(!/"type"\s*:\s*"(task_started|turn_started|turn_complete|task_complete|turn_aborted|task_failed)"/.test(lines[i].slice(0,180)))continue;
      let r;
      try{r=JSON.parse(lines[i]);}catch{continue;}
      if(r.type!=='event_msg')continue;
      const p=r.payload;
      const at=Date.parse(r.timestamp);
      if(p.type==='task_started'||p.type==='turn_started')return {state:'running',start:at,end:0};
      return {state:p.type==='turn_aborted'?'stopped':p.type==='task_failed'?'error':'done',start:p.started_at?Number(p.started_at)*1000:t.start,end:at};
    }
  }catch{}finally{if(fd!==undefined)fs.closeSync(fd);}
}

class LiveStore extends EventEmitter {
  constructor({rpc=new Codex(),writerFactory=()=>new Codex(),workspace=process.cwd()}={}){
    super();
    this.rpc=rpc;
    this.writerFactory=writerFactory;
    this.workspace=workspace;
    this.tasks=new Map();
    this.media=new MediaIndex();
    this.spaces=new Map();
    this.writers=new Map();
    this.locks=new Set();
    this.closed=false;
    this.catalog=0;
    this.models=[];
    this.defaults={};
    this.supplement=[[],[]];
    this.setMaxListeners(0);
  }
  changed(t){
    if(t)t.version++;
    else this.catalog++;
    this.emit('change',t?.id);
  }
  register(spaces,cwd,label,projectId) {
    if(!cwd || !path.isAbsolute(cwd))return;
    const id=keyOf(normal(cwd));
    if(!spaces.has(id)){
      const name=short(label||path.basename(cwd)||cwd);
      let exists=false;
      try{exists=fs.statSync(cwd).isDirectory();}catch{}
      spaces.set(id,{id,name,cwd,projectId,exists});
    }
    return id;
  }
  projects(){
    return Array.from(this.spaces.values(),({id,name,exists})=>({id,name,exists}));
  }
  async desktopHistory(){
    // A desktop-visible local project thread can predate the CLI account index.
    // Only query specifically verified desktop IDs, never all other local accounts.
    const file=path.join(__dirname,'desktop-threads.local.json');
    if(!(this.rpc instanceof Codex)||!fs.existsSync(file))return [];
    const visible=JSON.parse(fs.readFileSync(file,'utf8')).filter(id=>/^[a-f0-9-]{36}$/.test(id));
    const rows=[];
    for(let i=0;i<visible.length;i+=100){
      const includedThreadIds=visible.slice(i,i+100);
      const subset=await this.pages('thread/list',{includedThreadIds,modelProviders:[],useStateDbOnly:true,sortKey:'updated_at'});
      for(const row of subset)if(row.projectId&&includedThreadIds.includes(row.id))rows.push(row);
    }
    return rows;
  }
  async pages(method,params) {
    const rows=[];
    let cursor,seen=new Set();
    do{
      const response=await this.rpc.call(method,{...params,cursor,limit:100});
      rows.push(...response.data);
      cursor=response.nextCursor;
      if(!cursor||seen.has(cursor))break;
      seen.add(cursor);
    }while(!this.closed);
    return rows;
  }
  async scan(){
    if(this.scanning||this.closed)return;
    this.scanning=true;
    try{
      const opts={currentAccountOnly:true,sortKey:'updated_at',modelProviders:[],useStateDbOnly:true};
      const [projects,threads,archive,desktop]=await Promise.all([
        this.pages('project/list',{}),
        this.pages('thread/list',opts),
        this.pages('thread/list',{...opts,archived:true}),
        this.desktopHistory()
      ]);
      if(this.closed)return;
      const spaces=new Map(),mapped=new Map();
      for(const p of projects){
        for(const root of p.roots||[]){
          const key=this.register(spaces,root.path,p.roots.length===1?p.name:p.name+' / '+path.basename(root.path),p.id);
          if(key&&!mapped.has(p.id))mapped.set(p.id,key);
        }
      }
      this.register(spaces,this.workspace);
      const found=new Set();
      let dirty=false;
      const add=(r,archived)=>{
        if(r.parentThreadId||r.attachedToThreadId||r.ephemeral||!r.cwd||found.has(r.id))return;
        const space=spaces.get(keyOf(normal(r.cwd)))?.id||mapped.get(r.projectId)||this.register(spaces,r.cwd,'',r.projectId);
        if(!space)return;
        found.add(r.id);
        const title=short(r.name||r.preview)||'新任务';
        const at=(r.updatedAt||r.createdAt)*1000;
        const file=safeFile(r.path)&&fs.existsSync(r.path)?r.path:null;
        let t=this.tasks.get(r.id);
        if(!t){
          t={id:r.id,cwd:r.cwd,space,title,at,file,archived,model:r.model||'',effort:r.reasoningEffort||'',history:r.historyMode,
            state:'done',start:0,end:0,version:1,items:[],lastVisit:0,createdAt:r.createdAt*1000};
          if(!archived && Date.now()-at<86400000)Object.assign(t,lifecycle(t,4194304));
          this.tasks.set(t.id,t);
          dirty=true;
        }else if(t.title!==title||t.archived!==archived||t.space!==space||t.file!==file||at>t.at+999||
          (!this.writers.has(t.id)&&at>=t.at-999&&((r.model&&t.model!==r.model)||(r.reasoningEffort&&t.effort!==r.reasoningEffort)))){
          Object.assign(t,{title,archived,space,file,at:Math.max(t.at,at)});
          if(!this.writers.has(t.id)){
            if(r.model)t.model=r.model;
            if(r.reasoningEffort)t.effort=r.reasoningEffort;
            Object.assign(t,lifecycle(t));
            t.stale=true;
          }
          dirty=true;
        }
      };
      for(const r of threads)add(r,false);
      for(const r of archive)add(r,true);
      for(const r of desktop)add(r,false);
      // Some local desktop versions index legacy records only in the rollout-backed listing.
      // DB results take precedence, including moves to and from the archive.
      for(const r of this.supplement[0])add(r,false);
      for(const r of this.supplement[1])add(r,true);
      for(const [id,t] of this.tasks){
        if(!found.has(id)&&!this.writers.has(id)&&!(t.freshUntil>Date.now())){
          this.tasks.delete(id);dirty=true;
        }
      }
      const collisions=new Map();
      for(const s of spaces.values())collisions.set(s.name,(collisions.get(s.name)||0)+1);
      for(const s of spaces.values())if(collisions.get(s.name)>1)s.name=path.basename(path.dirname(s.cwd))+' / '+s.name;
      const old=JSON.stringify(this.projects());
      this.spaces=spaces;
      if(dirty||old!==JSON.stringify(this.projects())||this.unavailable)this.changed();
      this.unavailable=false;
    }finally{this.scanning=false;}
  }
  async refreshModels(){
    if(this.closed||this.fetchingModels)return;
    this.fetchingModels=true;
    try{
      const [rows,config]=await Promise.all([this.pages('model/list',{includeHidden:false}),
        this.rpc.call('config/read',{includeLayers:false}).then(r=>r.config||{}).catch(()=>({}))
      ]);
      if(this.closed)return;
      const catalog=modelCatalog(rows,config);
      if(!isDeepStrictEqual(catalog.models,this.models)||!isDeepStrictEqual(catalog.defaults,this.defaults)){
        Object.assign(this,catalog);
        this.changed();
      }
    }catch{
      if(!this.closed)console.warn('模型列表暂时不可用，稍后重试。');
    }finally{
      this.fetchingModels=false;
      if(!this.closed)this.modelTimer=setTimeout(()=>this.refreshModels(),this.models.length?300000:12000);
    }
  }
  async start() {
    await this.scan();
    this.refreshModels();
    if(this.rpc instanceof Codex){
      this.refreshHistory();
      this.historyTimer=setInterval(()=>this.refreshHistory(),30*60*1000);
    }
    this.scanTimer=setInterval(()=>this.scan().catch(()=>{
      if(!this.unavailable){this.unavailable=true;this.changed();}
    }),5500);
    this.poll=setInterval(()=>this.checkUpdates(),240);
  }
  async refreshHistory(){
    if(this.historyReader||this.closed)return;
    const reader=this.historyReader=new Codex();
    try{
      const extra=[[],[]];
      for(const archived of [false,true]){
        let cursor;
        do{
          const r=await reader.call('thread/list',{cursor,limit:100,archived,currentAccountOnly:true,
            modelProviders:[],sortKey:'updated_at',useStateDbOnly:false},90000);
          extra[Number(archived)].push(...r.data);
          cursor=r.nextCursor;
        }while(cursor&&!this.closed);
      }
      this.supplement=extra;
      await this.scan();
    }catch{
      if(!this.closed)console.warn('历史记录补充索引暂时不可用，保留最近一次成功结果。');
    }finally{reader.close();this.historyReader=null;}
  }
  checkUpdates(){
    const now=Date.now();
    for(const t of this.tasks.values()){
      if(this.writers.has(t.id)||t.archived)continue;
      if(now-t.lastVisit>35000&&t.state!=='running'){
        if(t.loaded && now-t.lastVisit>120000){
          t.loaded=false;t.items=[];t.cursor=null;
        }
        continue;
      }
      try{
        if(!t.file){
          if(t.loaded&&now-(t.lastCheck||0)>3000){
            t.lastCheck=now;
            this.hydrate(t,true).catch(()=>{t.stale=true;});
          }
          continue;
        }
        const size=fs.statSync(t.file).size;
        if(size===t.size)continue;
        const mark=lifecycle(t,196608);
        if(mark&&mark.state!==t.state){Object.assign(t,mark);this.changed(t);}
        if(t.loaded)this.hydrate(t,true).catch(()=>{t.stale=true;});
        else this.changed(t);
      }catch{}
    }
  }
  info(t){
    const {id,space,title,model,effort,fast,state,at,start,end,version,archived}=t;
    return {id,space,title,model,effort,fast,state,at,start,end,version,archived,count:t.items.length,
      steerable:!!this.writers.get(id)?.turnId};
  }
  list(){
    return Array.from(this.tasks.values(),t=>this.info(t)).sort((a,b)=>
      Number(a.archived)-Number(b.archived)||Number(b.state==='running')-Number(a.state==='running')||b.at-a.at);
  }
  async history(t,cursor,limit){
    if(t.history==='paginated'){
      const page=await this.rpc.call('thread/items/list',{threadId:t.id,cursor,limit,sortDirection:'desc',
        deferOutput:{commandExecution:true,mcpToolCall:true}});
      const items=page.data.reverse().map(r=>projectItem(r.item,t.cwd,r.completedAtMs||r.startedAtMs||t.at,this.media,t.id,r.startedAtMs)).filter(Boolean);
      return {items,cursor:page.nextCursor||null};
    }
    const page=await this.rpc.call('thread/turns/list',{threadId:t.id,cursor,limit:3,sortDirection:'desc',itemsView:'full'});
    const items=page.data.reverse().flatMap(r=>r.items.map(i=>projectItem(i,t.cwd,i.completedAtMs||i.startedAtMs||r.startedAt*1000||t.at,this.media,t.id))).filter(Boolean);
    return {items,cursor:page.nextCursor||null};
  }
  async hydrate(t,refresh=false,earlier=false){
    if(t.loading){
      if(refresh)t.refreshPending=true;
      await t.loading;
      if(earlier&&t.cursor)return this.hydrate(t,false,true);
      if(t.refreshPending){t.refreshPending=false;return this.hydrate(t,true);}
      return;
    }
    const run=async()=>{
      const initial=!t.loaded;
      const keep=refresh&&t.loaded;
      const before=t.version;
      const [page,turns]=await Promise.all([
        this.history(t,earlier?t.cursor:undefined,keep?30:pageSize),
        earlier?null:this.rpc.call('thread/turns/list',{threadId:t.id,limit:1,sortDirection:'desc',itemsView:'notLoaded'})
      ]);
      if(!this.tasks.has(t.id))return;
      const last=turns?.data[0];
      const state=t.state;
      if(!earlier && !this.writers.has(t.id)){
        const mark=lifecycle(t,initial?4194304:196608);
        if(last){
          t.start=last.startedAt*1000;
          t.end=last.completedAt*1000;
          t.state=ended[last.status]||'idle';
          if(!mark&&last.status==='interrupted'&&(state==='running'||!last.completedAt&&Date.now()-t.at<3600000))t.state='running';
          if(t.state==='running')t.end=0;
        }
        if(mark)Object.assign(t,mark);
        if(t.archived&&t.state==='running')t.state='stopped';
      }
      let items=page.items;
      if(earlier)items=[...items,...t.items];
      let cursor=page.cursor;
      if(!earlier&&(keep||t.version!==before)){
        const known=new Map(t.items.map((i,k)=>[i.id,k]));
        for(let n=0;n<4&&cursor&&!items.some(i=>known.has(i.id));n++){
          const older=await this.history(t,cursor,pageSize);
          items=older.items.concat(items);
          cursor=older.cursor;
        }
        const overlap=items.find(i=>known.has(i.id));
        if(overlap){
          const index=known.get(overlap.id);
          items=[...t.items.slice(0,index),...items];
          if(index||!cursor)cursor=t.cursor;
        }else if(keep&&t.items.length&&!items.length){items=t.items;cursor=t.cursor;}
        if(t.version!==before)items=[...items,...t.items];
      }
      const dedup=new Map(items.map(i=>[i.id,i]));
      const merged=Array.from(dedup.values());
      const cursorChanged=t.cursor!==cursor;
      t.cursor=cursor;
      if(t.queuedAt&&merged.some(i=>i.kind==='user'&&i.at>=t.queuedAt-1000)){
        t.queuedAt=0;t.notice='';
      }
      const revised=t.items.some((old,i)=>old!==merged[i]&&!isDeepStrictEqual(old,merged[i]));
      if(initial||revised)t.generation=(t.generation||0)+1;
      const changed=initial||revised||cursorChanged||state!==t.state||merged.length!==t.items.length;
      t.items=merged;t.loaded=true;t.stale=false;t.lastCheck=Date.now();
      if(changed){
        if(merged.at(-1))t.at=Math.max(t.at,merged.at(-1).at);
        this.changed(t);
      }
    };
    t.loading=run().finally(()=>{t.loading=null;});
    return t.loading;
  }
  async view(t,older=false){
    t.lastVisit=Date.now();
    if(!t.loaded||t.stale||older&&t.cursor){
      try{
        await this.hydrate(t,!!t.loaded&&!older,older&&t.loaded);
        t.readError='';
      }catch{
        if(!t.loaded&&t.file){
          try{
            // Bounded fallback for older desktop formats.
            const task=new Task(t.id,t.file,t.cwd,this.media);
            const size=fs.statSync(t.file).size;
            task.offset=Math.max(0,size-2097152);
            task.update();t.items=task.items;t.loaded=true;t.size=size;t.version++;
            if(task.state!=='idle')Object.assign(t,{state:task.state,start:task.start,end:task.end});
          }catch{}
        }
        t.readError=t.loaded?'仅显示最近的本地记录':'暂时无法读取此任务，请稍后重试。';
      }
    }
    return {items:t.items,generation:t.generation||0,offset:t.cursor?1:0,warning:t.readError||t.notice||''};
  }

  broadcast(t,payload){this.emit('stream',t.id,payload);}
  stream(id){
    const w=this.writers.get(id);
    return w?[...w.fragments.values()]:[];
  }
  release(w,delay=2500){
    clearTimeout(w.release);
    w.release=setTimeout(()=>{
      if(this.writers.get(w.task.id)!==w||w.turnId||this.locks.has(w.task.id))return;
      this.writers.delete(w.task.id);
      w.client.close();
    },delay);
  }
  attach(client,t){
    const w={client,task:t,turnId:'',fragments:new Map(),phases:new Map(),starts:new Map()};
    const publish=item=>{
      if(!item)return;
      const existing=t.items.findIndex(i=>i.id===item.id);
      if(existing>=0){t.items[existing]=item;t.generation=(t.generation||0)+1;}
      else t.items.push(item);
      t.at=Date.now();
      this.changed(t);
    };
    this.writers.set(t.id,w);
    client.on('disconnect',()=>{
      if(this.writers.get(t.id)!==w)return;
      this.writers.delete(t.id);
      if(w.turnId){
        t.notice='Codex 连接已断开，请在重新发送前检查任务记录。';
        t.state='error';t.end=Date.now();this.changed(t);
      }
      this.broadcast(t,{reset:[]});
    });
    client.on('restricted',()=>{
      t.attention=Date.now();
      t.notice='当前步骤需要桌面权限或交互，手机端未自动授权。请在电脑上处理。';
      this.changed(t);
    });
    client.on('notification',(method,p)=>{
      if(p.threadId!==t.id||this.writers.get(t.id)!==w)return;
      if(method==='thread/settings/updated'&&p.threadSettings){
        const s=p.threadSettings;
        if(s.model)t.model=s.model;
        if(s.effort)t.effort=s.effort;
        if(s.serviceTier!==undefined)t.fast=isFast(s.serviceTier);
        this.changed(t);
      }else if(method==='turn/started'){
        clearTimeout(w.release);w.turnId=p.turn.id;
        Object.assign(t,{state:'running',start:p.turn.startedAt*1000||Date.now(),end:0,at:Date.now(),notice:''});
        this.changed(t);
      }else if(method==='item/started'){
        w.starts.set(p.item.id,p.startedAtMs||Date.now());
        if(p.item.type==='agentMessage')w.phases.set(p.item.id,p.item.phase);
        if(['commandExecution','fileChange','mcpToolCall','webSearch','dynamicToolCall'].includes(p.item.type)){
          publish(projectItem({...p.item,status:'inProgress'},t.cwd,w.starts.get(p.item.id),this.media,t.id));
        }
      }else if(method==='turn/plan/updated'&&Array.isArray(p.plan)){
        const text=p.plan.map(step=>({completed:'✓ ',inProgress:'◉ ',pending:'○ '}[step.status]||'· ')+step.step).join('\n');
        if(text)publish({id:'plan-'+p.turnId,kind:'progress',text,at:Date.now()});
      }else if(method==='item/agentMessage/delta'||method==='item/reasoning/summaryTextDelta'||method==='item/plan/delta'){
        const id=p.itemId;
        const kind=method==='item/reasoning/summaryTextDelta'?'summary':
          method==='item/plan/delta'||w.phases.get(id)==='commentary'?'progress':'answer';
        const f=w.fragments.get(id)||{id,kind,text:''};
        const delta=(kind==='summary'&&f.text&&p.summaryIndex!==f.index?'\n\n':'')+p.delta;
        f.text+=delta;f.index=p.summaryIndex;
        w.fragments.set(id,f);
        this.broadcast(t,{id,kind,delta});
      }else if(method==='item/completed'){
        const fragment=w.fragments.get(p.item.id);
        const completed=p.item.type==='reasoning'&&!p.item.summary?.some(s=>s.trim())&&fragment?.kind==='summary'?
          {...p.item,summary:[fragment.text]}:p.item;
        const item=projectItem(completed,t.cwd,p.completedAtMs||Date.now(),this.media,t.id,w.starts.get(p.item.id));
        w.starts.delete(p.item.id);
        w.phases.delete(p.item.id);
        publish(item);
        if(w.fragments.delete(p.item.id))this.broadcast(t,{finished:p.item.id});
      }else if(method==='turn/completed'){
        w.turnId='';w.fragments.clear();w.starts.clear();w.phases.clear();
        t.state=ended[p.turn.status]||'done';t.end=p.turn.completedAt*1000||Date.now();t.at=Date.now();
        if(t.state==='error')t.notice='本轮执行失败，请检查电脑端 Codex 的模型和登录状态。';
        this.changed(t);this.release(w);
      }
    });
    return w;
  }
  async send({id,space,text='',requestId,mode,model='',effort='',speed='',images=[]}){
    if(typeof text!=='string'||(!text.trim()&&!images?.length)||text.length>32000||
      !/^[\w-]{12,80}$/.test(requestId)||!['new','continue','append','queue'].includes(mode))
      throw error('请添加图片或输入不超过 32000 个字符的消息。',400);
    text=text.trim();
    const isNew=mode==='new';
    const dest=this.spaces.get(space);
    let t=isNew?null:this.tasks.get(id);
    if(isNew&&!dest?.exists)throw error('请选择电脑上可用的工作区。',400);
    if(!isNew&&(!t||t.archived))throw error('此任务不可写，请选择未归档的任务。',403);
    const chosen=this.models.find(m=>m.id===(model||t?.model||this.defaults.model));
    const overrides=!!(model||effort||speed);
    if(typeof model!=='string'||typeof effort!=='string'||!['','standard','fast'].includes(speed)||
       (model&&!chosen)||(effort&&!chosen?.efforts.includes(effort)))throw error('模型或推理强度不可用，请重新选择。',400);
    if(speed==='fast'&&!chosen?.fastTier)throw error('该模型暂不支持 Fast。',400);
    if(images?.length&&chosen&&!chosen.images)throw error('该模型不支持图片，请更换模型。',400);
    if(overrides&&(mode==='queue'||mode==='append'))throw error('追加和排队沿用当前设置，任务空闲后再切换。');
    const tier=speed?{serviceTier:speed==='fast'?chosen.fastTier:null}:{};
    const settings={...(model?{model}:{}),...(effort?{effort}:{}),...tier};
    const lock=t?.id||'new:'+requestId;
    if(this.locks.has(lock))throw error('正在发送上一条消息，请稍候。');
    this.locks.add(lock);
    let w,client;
    const input=text?textInput(text):[];
    const queue=async()=>{
      if(overrides)throw error('电脑正在执行，模型设置无法随排队消息提交。请等当前轮结束。');
      const q=await this.rpc.call('thread/queue/add',{threadId:t.id,input,clientUserMessageId:requestId});
      if(!q?.queuedSubmission?.id)throw error('暂未确认排队结果，请检查电脑端。',504);
      t.queuedAt=Date.now();
      t.notice='已写入 Codex 队列，等待当前执行端处理。';
      this.changed(t);
      return {id:t.id,delivery:'queued'};
    };
    try{
      input.push(...await prepareImages(images));
      if(isNew){
        client=this.writerFactory();
        const started=await client.call('thread/start',{cwd:dest.cwd,...noPrivileges,...tier,
          ...(model?{model}:{}),
          ...(dest.projectId?{projectId:dest.projectId}:{})});
        const r=started.thread;
        t={id:r.id,space,cwd:dest.cwd,file:safeFile(r.path)?r.path:null,title:short(text)||'图片任务',at:Date.now(),model:started.model||r.model||'',
          effort:started.reasoningEffort||r.reasoningEffort||'',fast:isFast(started.serviceTier),
          state:'idle',start:0,end:0,version:1,items:[],loaded:true,history:r.historyMode,archived:false,
          lastVisit:Date.now(),freshUntil:Date.now()+60000};
        this.tasks.set(t.id,t);
        w=this.attach(client,t);
        this.changed();
      }else{
        w=this.writers.get(t.id);
        if(w)clearTimeout(w.release);
        if(!w&&(t.state==='running'||mode==='queue')){
          return await queue();
        }
        if(!w){
          client=this.writerFactory();
          try{
            const r=await client.call('thread/resume',{threadId:t.id,excludeTurns:true,...noPrivileges});
            if(r.thread.id!==t.id)throw error('会话标识不一致，已取消发送。');
            if(r.model)t.model=r.model;
            if(r.reasoningEffort)t.effort=r.reasoningEffort;
            if(r.serviceTier!==undefined)t.fast=isFast(r.serviceTier);
            w=this.attach(client,t);
          }catch(e){
            client.close();client=null;
            if(/active writer|already in use|thread.*(?:busy|locked)/i.test(e.message)){
              return await queue();
            }
            throw e;
          }
        }
      }
      const params={threadId:t.id,input,clientUserMessageId:requestId};
      if(w.turnId){
        if(overrides)throw error('任务已开始，请确认当前轮设置后再追加。');
        if(mode==='queue')return await queue();
        const expectedTurnId=w.turnId;
        await w.client.call('turn/steer',{...params,expectedTurnId});
        return {id:t.id,delivery:'steered'};
      }
      const {turn}=await w.client.call('turn/start',{...params,...settings});
      if(!turn?.id)throw error('未确认接收，请检查任务记录。',504);
      if(model)t.model=model;
      if(effort)t.effort=effort;
      if(speed)t.fast=speed==='fast';
      if(!w.turnId&&t.end===0){
        w.turnId=turn.id;t.state='running';t.start=turn.startedAt*1000||Date.now();
      }
      this.changed(t);
      return {id:t.id,delivery:isNew?'created':'started'};
    }catch(e){
      if(!w)client?.close();
      if(e.public)throw e;
      if(e.code==='TIMEOUT')throw error('Codex 暂未确认，请检查任务记录再决定是否重试。',504);
      if(/provider|auth|login|sign.in/i.test(e.message))throw error('请检查电脑上的 Codex 登录和模型配置。');
      if(/active turn|steer|in.progress|turn.*mismatch/i.test(e.message))throw error('这一轮状态已改变，请确认任务后重新发送。');
      console.warn('Codex request failed',e.code||e.name);
      throw error('Codex 未接收本条消息。请确认电脑上能打开该工作区和会话。',502);
    }finally{
      this.locks.delete(lock);
      if(w&&!w.turnId)this.release(w);
    }
  }
  async interrupt(id){
    const w=this.writers.get(id);
    if(!w?.turnId)throw error('请到启动该任务的电脑端停止执行。');
    await w.client.call('turn/interrupt',{threadId:id,turnId:w.turnId});
  }
  close(){
    this.closed=true;
    clearTimeout(this.modelTimer);
    clearInterval(this.scanTimer);clearInterval(this.poll);clearInterval(this.historyTimer);
    this.historyReader?.close();
    for(const w of this.writers.values()){clearTimeout(w.release);w.client.close();}
    this.writers.clear();
    this.rpc.close();
  }
}
module.exports={LiveStore,projectItem};
