'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {sample}=require('./live-fixture');
const {openServer}=require('../server');
const {prepareImages,limits}=require('../uploads');

const png=new Blob([fs.readFileSync('assets/icon-192.png')],{type:'image/png'});
const jpg=new Blob([fs.readFileSync('assets/night.jpg')],{type:'image/jpeg'});
function envelope(payload,pictures){
  const form=new FormData();
  form.append('message',JSON.stringify(payload));
  for(const photo of pictures)form.append('images',photo,'not-forwarded.png');
  return form;
}
async function setup(t){
  const sampleData=sample();
  const app=await openServer({store:sampleData.store,port:0});
  t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.port;
  const read=async(id='')=>(await fetch(base+'/api/sync?id='+id)).json();
  const first=await read();
  const submit=(payload,pics=[png],origin=base)=>fetch(base+'/api/send',{
    method:'POST',headers:{origin},body:envelope({space:first.spaces[0].id,mode:'new',requestId:randomUUID(),text:'',...payload},pics)
  });
  return {...sampleData,app,base,first,read,submit};
}

test('multipart image-only, caption, steer, queue and continuation use native image input and real model settings',async t=>{
  const {first,read,events,writerClients,submit,base}=await setup(t);
  assert.equal(first.defaults.effort,'high');
  assert.equal(first.uploadLimits.count,8);
  assert.equal(first.models[1].fastTier,'priority');
  assert.ok(first.models[1].efforts.includes('persistent'));
  assert.ok(first.models[1].images);
  const options={requestId:randomUUID(),model:'gpt-6.3-astra',effort:'persistent',speed:'fast'};
  const response=await submit(options);
  assert.equal(response.status,200);
  const {id,delivery}=await response.json();
  assert.equal(delivery,'created');
  const busy=await fetch(base+'/api/stop',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},body:'{}'});
  assert.equal(busy.status,409);
  assert.equal((await (await submit(options)).json()).id,id);
  const find=method=>events.filter(e=>e.method===method).at(-1).p;
  assert.equal(events.filter(e=>e.method==='turn/start').length,1);
  assert.equal(find('thread/start').serviceTier,'priority');
  assert.equal(find('turn/start').serviceTier,'priority');
  assert.equal(find('turn/start').model,options.model);
  assert.equal(find('turn/start').effort,'persistent');
  assert.equal(find('turn/start').input.length,1);
  assert.equal(find('turn/start').input[0].type,'image');
  assert.match(find('turn/start').input[0].url,/^data:image\/png;base64,/);
  const view=await read(id);
  assert.equal(view.items[0].clientId,options.requestId);
  assert.equal(view.items[0].images.length,1);
  assert.equal(view.list.find(item=>item.id===id).fast,true);
  assert.equal(view.list.find(item=>item.id===id).effort,'persistent');
  assert.doesNotMatch(JSON.stringify(view),/;base64,|not-forwarded/);
  const steer=await submit({id,mode:'append',text:'新截图'},[jpg,png]);
  assert.equal((await steer.json()).delivery,'steered');
  assert.deepEqual(find('turn/steer').input.map(i=>i.type),['text','image','image']);
  assert.equal(find('turn/steer').input[0].text,'新截图');
  assert.match(find('turn/steer').input[1].url,/^data:image\/jpeg;base64,/);
  assert.equal((await (await submit({id,mode:'queue'})).json()).delivery,'queued');
  assert.equal(find('thread/queue/add').input[0].type,'image');
  writerClients[0].finish();
  const cont=await submit({id,mode:'continue',text:'继续看',model:'gpt-6-astra',effort:'medium',speed:'standard'});
  assert.equal((await cont.json()).delivery,'started');
  assert.equal(find('turn/start').effort,'medium');
  assert.equal(find('turn/start').serviceTier,null);
  assert.equal(find('turn/start').input.length,2);
});

test('attachments require pairing and bytes, reject unexpected types, over-limit and incompatible options before starting a task',async t=>{
  const {app,base,events,submit,rows}=await setup(t);
  if(app.networks.length){
    const origin='http://'+app.networks[0].ip+':'+app.port;
    const unauth=await fetch(origin+'/api/send',{method:'POST',headers:{origin},body:envelope({text:'test'},[png])});
    assert.equal(unauth.status,401);
  }
  assert.equal((await submit({},[png],'http://other.invalid')).status,403);
  assert.equal((await submit({},[new Blob(['<svg/>'],{type:'image/png'})])).status,415);
  assert.equal((await submit({},Array(9).fill(png))).status,400);
  assert.equal((await submit({model:'test'})).status,400);
  assert.equal((await submit({speed:'fast',model:'test'})).status,400);
  assert.equal((await submit({effort:'persistent',model:'gpt-6-astra'})).status,400);
  assert.equal((await submit({speed:'unrecognized'})).status,400);
  assert.equal((await submit({mode:'queue',id:rows[0].id,speed:'fast'})).status,409);
  const spoof=await fetch(base+'/api/send',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},
    body:JSON.stringify({text:'x',requestId:randomUUID(),mode:'new',images:[{type:'localImage',path:'not-a-file.png'}]})});
  assert.equal(spoof.status,400);
  await assert.rejects(prepareImages([{size:limits.each+1,arrayBuffer(){}}]),e=>e.status===413);
  await assert.rejects(prepareImages(Array(3).fill({size:limits.each,arrayBuffer(){}})),e=>e.status===413);
  assert.ok(!events.some(e=>e.method==='thread/start'||e.method==='turn/start'));
});
