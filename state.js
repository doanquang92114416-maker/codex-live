'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createHash,randomBytes}=require('node:crypto');

const sha=value=>createHash('sha256').update(value).digest('hex');
const randomId=()=>randomBytes(18).toString('base64url');
const day=86400000;
const fail=(message,status=409)=>Object.assign(new Error(message),{public:true,status});
function stateDir(port){
  if(process.env.CODEX_LIVE_DATA)return path.resolve(process.env.CODEX_LIVE_DATA);
  return path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'CodexLive','data',String(port));
}

// Only confirmations, random device identifiers and push registrations live here.
// No prompt, uploaded file, transcript or usable pairing cookie is stored on disk.
class State {
  constructor(dir=''){
    this.dir=dir;
    this.file=dir&&path.join(dir,'state-v3.json');
    if(dir)fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const saved=this.file&&fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{};
    this.install=saved.install||randomId();
    this.vapid=saved.vapid;
    this.devices=new Map((saved.devices||[]).filter(([,d])=>d.trusted&&d.expires>Date.now()));
    this.receipts=new Map((saved.receipts||[]).filter(([,r])=>r.time>Date.now()-7*day));
    this.active=new Map();
    for(const item of this.receipts.values())if(item.state==='pending')item.state='uncertain';
  }
  save(){
    if(!this.file)return;
    const raw=JSON.stringify({install:this.install,vapid:this.vapid,
      devices:[...this.devices].filter(([,d])=>d.trusted&&d.expires>Date.now()),receipts:[...this.receipts]});
    const tmp=this.file+'.'+process.pid+'.tmp';
    fs.writeFileSync(tmp,raw,{mode:0o600,flush:true});
    fs.renameSync(tmp,this.file);
  }
  device(cookie){
    if(!cookie)return;
    const key=sha(cookie), device=this.devices.get(key);
    if(!device)return;
    if(device.expires>Date.now())return device;
    this.devices.delete(key);this.save();
  }
  forget(id){
    for(const [key,d] of this.devices)if(!id||d.id===id)this.devices.delete(key);
    this.save();
  }
  pair(ticket,secure,label){
    for(const [k,v] of this.devices)if(v.expires<=Date.now())this.devices.delete(k);
    if(this.devices.size>=24)throw fail('配对设备已满，请在电脑上移除不再使用的设备。',409);
    const device={id:randomId(),secure,label,created:Date.now(),expires:Date.now()+day};
    this.devices.set(sha(ticket),device);
    return device;
  }
  status(sender,requestId){
    const entry=this.receipts.get(sha(sender+'\n'+requestId));
    if(!entry)return {state:'missing'};
    return {state:entry.state,result:entry.result};
  }
  async send(sender,body,store){
    const key=sha(sender+'\n'+body.requestId);
    const hash=createHash('sha256');
    hash.update(JSON.stringify(['mode','id','space','text','model','effort','speed'].map(k=>body[k]??'')));
    for(const file of body.images||[]){
      if(typeof file?.arrayBuffer!=='function')throw fail('图片格式无效。',400);
      hash.update('/'+file.size+'/');
      hash.update(new Uint8Array(await file.arrayBuffer()));
    }
    const fingerprint=hash.digest('hex');
    const prior=this.receipts.get(key);
    if(prior){
      if(prior.fingerprint!==fingerprint)throw fail('这条消息的内容与原发送不一致，请核对后再发送。');
      if(prior.state==='delivered')return prior.result;
      if(this.active.has(key))return this.active.get(key);
      throw fail('电脑尚未确认原操作，请检查任务记录。未重复执行。',504);
    }
    const now=Date.now();
    let recent=0;
    for(const [k,v] of this.receipts){
      if(now-v.time>7*day&&!this.active.has(k))this.receipts.delete(k);
      if(v.sender===sender&&v.time>now-60000)recent++;
    }
    if(recent>=30||store.writers?.size>=10||this.active.size>=10)throw fail('发送过于频繁，请稍后再试。',429);
    if(this.receipts.size>=12000)throw fail('本机回执存储已满，请稍后再试。',429);
    const record={sender,time:now,state:'pending',fingerprint};
    this.receipts.set(key,record);
    // Commit the intent before contacting Codex. A crash here must never cause a blind replay.
    try{this.save();}catch{this.receipts.delete(key);throw fail('无法保存发送记录，本次尚未提交。',503);}
    const request=Promise.resolve().then(()=>store.send(body)).then(result=>{
      record.state='delivered';record.result={id:result.id,delivery:result.delivery};
      return record.result;
    },err=>{
      if(err.public&&err.status>=400&&err.status<500)this.receipts.delete(key);
      else record.state='uncertain';
      throw err;
    }).finally(()=>{
      this.active.delete(key);
      try{this.save();}catch{console.warn('发送回执暂未写入磁盘，保留内存中的状态。');}
    });
    this.active.set(key,request);
    return request;
  }
}
module.exports={State,stateDir,day};
