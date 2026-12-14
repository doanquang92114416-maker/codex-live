'use strict';
// Optional integration test: real app-server, disposable CODEX_HOME, loopback-only model stub.
// No account, model credits, or existing user threads are used.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
const {setTimeout:pause}=require('node:timers/promises');
const {Codex}=require('../codex');
const {openServer}=require('../server');
const {sample}=require('./live-fixture');

async function until(check,ms=14000){
  const end=Date.now()+ms;
  while(!check()){
    if(Date.now()>=end)throw Error('Timeout waiting for '+check.name);
    await pause(55);
  }
}
async function run(){
  const observed=[],settings=[];
  let waitFirst=true;
  const model=http.createServer(async(req,res)=>{
    if(req.url!=='/v1/responses'){res.writeHead(404);res.end();return;}
    const parts=[];
    for await(const part of req)parts.push(part);
    const message=JSON.parse(Buffer.concat(parts).toString('utf8'));
    const input=message.input.filter(m=>m.role==='user').flatMap(m=>m.content);
    const images=input.filter(p=>p.type==='input_image'&&p.image_url.startsWith('data:image/')).length;
    observed.push({model:message.model,tier:message.service_tier,images,effort:message.reasoning?.effort});
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const send=e=>res.write('event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n');
    const id='response_'+randomUUID();
    const msg={type:'message',id:'msg_'+randomUUID(),role:'assistant',phase:'final_answer',status:'completed',
      content:[{type:'output_text',text:'本地测试完成',annotations:[]}]};
    send({type:'response.created',response:{id,status:'in_progress'}});
    for(let i=0;waitFirst&&i<300&&!res.destroyed;i++)await pause(50);
    if(res.destroyed)return;
    send({type:'response.output_item.added',output_index:0,item:{...msg,content:[]}});
    send({type:'response.output_item.done',output_index:0,item:msg});
    send({type:'response.completed',response:{id,status:'completed',output:[msg]}});
    res.end();
  });
  model.listen(0,'127.0.0.1');
  await once(model,'listening');
  const previous=process.env.CODEX_HOME;
  fs.mkdirSync('test-results',{recursive:true});
  const root=fs.mkdtempSync(path.resolve('test-results/native-composer-'));
  const home=path.join(root,'codex-home'),workspace=path.join(root,'work');
  fs.mkdirSync(home);fs.mkdirSync(workspace);
  process.env.CODEX_HOME=home;
  fs.writeFileSync(path.join(home,'config.toml'),[
    'model = "gpt-6.3-astra"','model_provider = "fixture"','model_reasoning_effort = "high"',
    'service_tier = "priority"','[model_providers.fixture]','name="Fixture"','wire_api="responses"',
    'base_url="http://127.0.0.1:'+model.address().port+'/v1"','supports_websockets=false',
    'requires_openai_auth=false','request_max_retries=0','stream_max_retries=0','[features]','fast_mode=true'
  ].join('\n'));

  const {store}=sample();
  const reader=new Codex();
  const catalogCall=store.rpc.call.bind(store.rpc);
  store.rpc.call=(method,p)=>method==='thread/queue/add'?reader.call(method,p):catalogCall(method,p);
  let client;
  store.writerFactory=()=>{
    client=new Codex();
    const call=client.call.bind(client);
    let ready=false;
    client.call=async(method,p)=>{
      if(method==='thread/start'||method==='thread/resume'){
        const result=await call(method,{...p,modelProvider:'fixture',sandbox:'read-only'});
        assert.equal(result.modelProvider,'fixture');
        ready=true;
        return result;
      }
      assert.ok(ready);
      return call(method,p);
    };
    client.on('notification',(m,p)=>{
      if(m==='thread/settings/updated')settings.push({effort:p.threadSettings.effort,speed:p.threadSettings.serviceTier});
    });
    return client;
  };
  let app;
  try{
    app=await openServer({port:0,interfaces:[],store});
    const base='http://127.0.0.1:'+app.port;
    const space=store.register(store.spaces,workspace);
    const photo=new Blob([fs.readFileSync('assets/icon-192.png')],{type:'image/png'});
    const send=async(mode,params)=>{
      const body=new FormData();
      body.append('message',JSON.stringify({mode,requestId:randomUUID(),...params}));
      body.append('images',photo,'photo.png');
      const r=await fetch(base+'/api/send',{method:'POST',headers:{origin:base},body});
      const result=await r.json();
      assert.ok(r.ok,mode+' '+r.status+' '+result.message);
      return result;
    };
    const {id}=await send('new',{space,model:'gpt-6.3-astra',effort:'persistent',speed:'fast',text:'图片回显测试'});
    const task=store.tasks.get(id);
    await until(function firstRequest(){return observed.length>0;});
    assert.ok(settings.some(s=>s.effort==='persistent'&&s.speed==='priority'));
    assert.equal(observed[0].tier,'priority');
    assert.equal(observed[0].images,1);
    assert.equal(observed[0].model,'gpt-6.3-astra');
    console.log('Native app-server selected persistent + priority and accepted a photo with text');
    assert.equal((await send('append',{id,text:'追加照片'})).delivery,'steered');
    assert.equal((await send('queue',{id,text:'排队照片'})).delivery,'queued');
    console.log('Native turn/steer and thread/queue/add accepted image input');
    waitFirst=false;
    await until(function idle(){return task.state==='done'&&!store.writers.has(id);});
    const prior=observed.length;
    await send('continue',{id,model:'gpt-6.3-astra',effort:'high',speed:'standard',text:''});
    await until(function completed(){return observed.length>prior&&task.state==='done';});
    assert.equal(observed.at(-1).tier,undefined);
    assert.equal(observed.at(-1).effort,'high');
    assert.ok(observed.at(-1).images>=2);
    const history=await store.history.call({rpc:client,media:store.media},task,undefined,80);
    const uploads=history.items.filter(i=>i.kind==='user'&&i.images?.length);
    assert.ok(uploads.length>=2);
    const res=await fetch(base+uploads.at(-1).images[0].src+'?thumb=1');
    assert.equal(res.status,200);
    assert.ok((await res.arrayBuffer()).byteLength>100);
    console.log('Native resume, image-only continuation, standard speed, high effort, image history and thumbnail verified');
    await until(function released(){return !store.writers.has(id);});
    const previousCount=observed.length;
    await send('continue',{id,text:'沿用设置'});
    await until(function inheritedTurn(){return observed.length>previousCount&&task.state==='done';});
    assert.equal(observed.at(-1).tier,undefined);
    assert.equal(observed.at(-1).effort,'high');
    console.log('New writer preserved the previous model, reasoning and speed selection');
  }finally{
    waitFirst=false;app?.close();reader.close();
    model.close();model.closeAllConnections();
    if(previous)process.env.CODEX_HOME=previous;else delete process.env.CODEX_HOME;
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
