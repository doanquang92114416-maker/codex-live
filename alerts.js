'use strict';
const {createECDH,randomBytes}=require('node:crypto');
const {day}=require('./state');
let push;
try{push=require('web-push');}catch{}
const options={subject:'https://github.com/doanquang92114416-maker/codex-live'};
const captions={done:'任务已完成',error:'任务执行失败',attention:'请在电脑上检查权限或交互请求',test:'已连上这台电脑，通知设置正常。'};
const kinds=['done','error','attention'];

function subscription(raw){
  if(typeof raw?.endpoint!=='string'||raw.endpoint.length>3072)return null;
  try{
    const u=new URL(raw.endpoint);
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||u.pathname.length<2)return null;
    if(!/^(?:[a-z0-9-]+\.)*push\.apple\.com$/.test(u.hostname)&&
      !['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com'].includes(u.hostname))return null;
    const {p256dh,auth}=raw.keys||{};
    if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[\w-]{87}$/.test(p256dh)||!/^[\w-]{22}$/.test(auth))return null;
    const key=Buffer.from(p256dh,'base64url');
    if(key.length!==65||key[0]!==4||Buffer.from(auth,'base64url').length!==16)return null;
    const check=createECDH('prime256v1');check.generateKeys();check.computeSecret(key);
    return {endpoint:u.href,keys:{p256dh,auth}};
  }catch{return null;}
}
class Alerts{
  constructor(store,state,notify,send=push?.sendNotification){
    this.store=store;this.state=state;this.notify=notify;this.send=send;
    this.history=[];this.previous=new Map();this.lastTest=new Map();
    for(const [id,t] of store.tasks)this.previous.set(id,this.stateOf(t));
    this.handle=id=>{
      if(id)this.observe(id);
      else{
        for(const key of store.tasks.keys())this.observe(key);
        for(const key of this.previous.keys())if(!store.tasks.has(key))this.previous.delete(key);
      }
    };
    store.on('change',this.handle);
  }
  close(){this.store.off('change',this.handle);}
  stateOf(t){return {state:t.state,attention:t.attention||0,start:t.start||0};}
  observe(id){
    const task=this.store.tasks.get(id);
    if(!task)return;
    const prior=this.previous.get(id);
    this.previous.set(id,this.stateOf(task));
    if(!prior||task.archived)return;
    const kind=task.attention&&prior.attention!==task.attention?'attention':
      prior.state==='running'&&['done','error'].includes(task.state)?task.state:'';
    if(!kind)return;
    const event={key:randomBytes(12).toString('hex'),id,kind,at:Date.now()};
    this.history.unshift(event);
    this.history.length=Math.min(this.history.length,40);
    for(const device of this.state.devices.values()){
      if(device.expires<=Date.now()||!device.secure||!device.subscription||!device.kinds?.includes(kind))continue;
      this.dispatch(device,event).catch(()=>{});
    }
  }
  publicKey(){
    if(!push||!this.send)return '';
    if(!this.state.vapid){this.state.vapid=push.generateVAPIDKeys();this.state.save();}
    return this.state.vapid.publicKey;
  }
  status(device){
    return {available:!!(push&&this.send),enabled:!!device?.subscription,kinds:device?.kinds||kinds,
      issue:device?.pushIssue||'',trusted:!!device?.trusted,expires:device?.expires};
  }
  configure(device,body){
    if(!device.secure||!this.publicKey())return false;
    const sub=subscription(body.subscription);
    if(!sub||!Array.isArray(body.kinds)||!body.kinds.some(k=>kinds.includes(k)))return false;
    for(const d of this.state.devices.values()){
      if(d!==device&&d.subscription?.endpoint===sub.endpoint)delete d.subscription;
    }
    device.subscription=sub;device.kinds=kinds.filter(k=>body.kinds.includes(k));device.pushIssue='';
    this.state.save();return true;
  }
  async dispatch(d,event){
    if(!this.send||!d.subscription||!this.state.vapid||d.expires<=Date.now())return false;
    const sub=d.subscription;
    const {kind,id,key}=event;
    const payload=JSON.stringify({title:'Codex Live',body:captions[kind],id,key,kind});
    const prior=d.pushIssue;
    try{
      await this.send(sub,payload,{vapidDetails:{...options,...this.state.vapid},TTL:900,urgency:'high',timeout:12000});
      if(d.subscription===sub)d.pushIssue='';
    }catch(e){
      if(d.subscription!==sub)return false;
      if([404,410].includes(e.statusCode)){
        delete d.subscription;d.pushIssue='订阅已过期，请重新开启通知。';
      }else d.pushIssue='暂时无法送达通知，请检查电脑网络后重试。';
    }
    if(prior!==d.pushIssue){this.state.save();this.notify();}
    return !d.pushIssue;
  }
  async test(device){
    if(!device.subscription)return false;
    const now=Date.now();
    if(now-(this.lastTest.get(device.id)||0)<8000)return false;
    this.lastTest.set(device.id,now);
    for(const [id,at] of this.lastTest)if(now-at>day)this.lastTest.delete(id);
    return this.dispatch(device,{kind:'test',key:randomBytes(8).toString('hex'),id:''});
  }
}
module.exports={Alerts,subscription};
