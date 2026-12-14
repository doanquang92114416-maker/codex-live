'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
const {randomUUID,randomBytes,createECDH,X509Certificate}=require('node:crypto');
const {sample}=require('./live-fixture');
const {State}=require('../state');
const {openServer}=require('../server');
const {subscription}=require('../alerts');

function temporary(){
  fs.mkdirSync('test-results',{recursive:true});
  return fs.mkdtempSync(path.resolve('test-results/v3-'));
}
function mockSub(){
  const ecdh=createECDH('prime256v1');ecdh.generateKeys();
  return {endpoint:'https://web.push.apple.com/test-only',keys:{
    p256dh:ecdh.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
}
test('same submission coalesces, is scoped to one device and survives restart without message contents',async()=>{
  const dir=temporary(),s=new State(dir);
  const body={mode:'new',space:'here',requestId:randomUUID(),text:'no-plain-text',images:[new Blob(['never-store-this-photo'])]};
  let calls=0,release;
  const store={async send(){calls++;await new Promise(r=>{release=r;});return {id:'one',delivery:'created'};}};
  const a=s.send('phone',body,store),b=s.send('phone',body,store);
  await new Promise(setImmediate);
  assert.equal(calls,1);
  assert.equal(s.status('phone',body.requestId).state,'pending');
  assert.equal(s.status('other',body.requestId).state,'missing');
  const interrupted=new State(dir);
  assert.equal(interrupted.status('phone',body.requestId).state,'uncertain');
  await assert.rejects(interrupted.send('phone',body,store),{status:504});
  release();assert.deepEqual(await a,await b);
  const next=new State(dir);
  assert.equal((await next.send('phone',body,store)).id,'one');
  await assert.rejects(next.send('phone',{...body,text:'changed'},store),{status:409});
  await assert.rejects(next.send('phone',{...body,images:[new Blob(['another-file'])]},store),{status:409});
  assert.equal(calls,1);
  assert.doesNotMatch(fs.readFileSync(next.file,'utf8'),/no-plain-text|never-store-this-photo/);
});
test('subscription is limited to supported push services, with valid browser keys',()=>{
  const sample=mockSub();
  assert.deepEqual(subscription(sample),sample);
  assert.equal(subscription({...sample,endpoint:'https://example.org/test'}),null);
  assert.equal(subscription({...sample,keys:{}}),null);
});
test('LAN TLS pairing, push delivery, trusted device persistence and revocation',async t=>{
  const storage=temporary(),mock=sample(),deliveries=[];
  const pushSender=async(sub,payload,options)=>{
    const req=require('web-push').generateRequestDetails(sub,payload,options);
    assert.ok(req.body.length>100);
    assert.equal(req.headers['Content-Encoding'],'aes128gcm');
    assert.ok(!req.body.includes('Codex Live'));
    deliveries.push(JSON.parse(payload));
  };
  let app=await openServer({port:0,store:mock.store,storage,pushSender});
  t.after(()=>app.close());
  const pc=async(route,body)=>{
    const origin='http://127.0.0.1:'+app.port;
    const r=await fetch(origin+'/api/'+route,body?{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    assert.equal(r.status,200);return r.json();
  };
  if(!(await pc('pairing')).https.available)return t.skip('No LAN adapter');
  const info=await pc('https',{});
  assert.equal(info.warning,'');
  const pair=await pc('pairing'),link=pair.links.find(l=>l.secure);
  assert.ok(link);
  const cert=await fetch('http://127.0.0.1:'+app.port+'/codex-live-ca.cer');
  const ca=new X509Certificate(Buffer.from(await cert.arrayBuffer()));
  assert.equal(ca.fingerprint256,info.fingerprint);
  assert.ok(ca.ca);
  let cookie='';
  const phone=(route,body)=>new Promise((resolve,reject)=>{
    const origin=link.href.slice(0,-1);
    const req=https.request(origin+'/api/'+route,{ca:ca.toString(),agent:false,method:body?'POST':'GET',
      headers:{origin,'Content-Type':'application/json',Cookie:cookie}},res=>{
        const data=[];
        res.on('data',c=>data.push(c));
        res.on('end',()=>resolve({status:res.statusCode,cookie:res.headers['set-cookie']?.[0],data:JSON.parse(Buffer.concat(data))}));
      });
    req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
  assert.equal((await phone('sync')).status,401);
  const connected=await phone('pair',{code:pair.pin});
  assert.equal(connected.status,200);
  assert.match(connected.cookie,/Secure/);
  cookie=connected.cookie.split(';')[0];
  const sync=(await phone('sync')).data;
  assert.equal(sync.local,false);assert.ok(sync.secure);
  const id=(await pc('pairing')).devices[0].id;
  assert.equal((await phone('pairing')).status,403);
  const trust=await phone('device',{action:'trust',enabled:true});
  assert.match(trust.cookie,/Max-Age=2592000/);
  const sub=mockSub();
  assert.ok((await phone('notifications')).data.publicKey);
  assert.equal((await phone('device',{action:'subscribe',kinds:['done','error','attention'],subscription:sub})).status,200);
  assert.equal((await phone('device',{action:'test'})).status,200);
  const req={text:'nothing-about-this-message',mode:'new',space:sync.spaces[0].id,requestId:randomUUID()};
  const created=(await phone('send',req)).data;
  assert.equal(created.delivery,'created');
  mock.writerClients[0].emit('restricted');
  mock.writerClients[0].finish();
  mock.store.changed(mock.store.tasks.get(created.id));
  const failedTask=mock.store.tasks.get(created.id);
  failedTask.state='running';mock.store.changed(failedTask);
  failedTask.state='error';mock.store.changed(failedTask);
  await new Promise(setImmediate);
  assert.deepEqual(deliveries.map(p=>p.kind),['test','attention','done','error']);
  assert.ok(!JSON.stringify(deliveries).includes(req.text));
  assert.equal((await phone('notifications')).data.history.length,3);
  assert.ok(!fs.readFileSync(app.state.file,'utf8').includes(cookie.split('=')[1]));
  const {port}=app;
  app.close();
  app=await openServer({port,securePort:info.port,storage,store:sample().store,pushSender});
  assert.equal((await phone('notifications')).data.enabled,true);
  assert.equal((await phone('receipt?id='+req.requestId)).data.result.id,created.id);
  assert.equal((await phone('send',req)).data.id,created.id);
  await pc('revoke',{id});
  assert.equal((await phone('sync')).status,401);
  assert.equal(new State(storage).devices.size,0);
});
test('notification click can focus a running PWA or launch the right task from a cold start',async()=>{
  const listeners={};
  let shown,post,opened,focused=false;
  const self={location:{origin:'https://localhost'},addEventListener:(type,fn)=>{listeners[type]=fn;},
    registration:{async showNotification(title,options){shown={title,...options};}},
    clients:{async matchAll(){return [];},async openWindow(url){opened=url;}}};
  require('node:vm').runInNewContext(fs.readFileSync('sw.js','utf8'),{self,URL,encodeURIComponent});
  const dispatch=(type,event)=>new Promise((resolve,reject)=>{
    listeners[type]({...event,waitUntil:job=>Promise.resolve(job).then(resolve,reject)});
  });
  const id=randomUUID();
  await dispatch('push',{data:{json:()=>({id,body:'任务已完成'})}});
  assert.equal(shown.title,'Codex Live');assert.equal(shown.data.id,id);
  const notification={...shown,close(){}};
  await dispatch('notificationclick',{notification});assert.equal(opened,'/#task='+id);
  self.clients.matchAll=async()=>[{url:'https://localhost/',async focus(){focused=true;},postMessage(m){post=m;}}];
  await dispatch('notificationclick',{notification});assert.ok(focused);assert.equal(post.id,id);
});
