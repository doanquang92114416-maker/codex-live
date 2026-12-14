'use strict';
const {spawn,execFileSync} = require('node:child_process');
const {EventEmitter} = require('node:events');
const {createInterface} = require('node:readline');
const fs = require('node:fs');
const path = require('node:path');

function binary() {
  if(process.env.CODEX_LIVE_BIN) return process.env.CODEX_LIVE_BIN;
  if(process.platform!=='win32') return 'codex';
  const exe = 'codex.exe';
  for(const folder of (process.env.PATH||'').split(';')) {
    if(!path.isAbsolute(folder))continue;
    const p=path.join(folder,exe);
    if(fs.existsSync(p))return p;
  }
  const scripts = [
    "(Get-Process -Name codex -ErrorAction SilentlyContinue | Select-Object -First 1).Path",
    "($pkg=Get-AppxPackage -Name OpenAI.Codex) | Out-Null; if($pkg){Join-Path $pkg.InstallLocation 'app\\resources\\codex.exe'}"
  ];
  for(const script of scripts) {
    try {
      const p=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
        {encoding:'utf8',windowsHide:true,timeout:5000}).trim();
      if(path.isAbsolute(p)&&fs.existsSync(p))return p;
    }catch{}
  }
  return exe;
}

class Codex extends EventEmitter {
  constructor() {
    super();
    this.next=0;
    this.pending=new Map();
  }
  async connect() {
    if(this.ready)return this.ready;
    const child=spawn(binary(),['app-server','--stdio'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    this.child=child;
    const closed=()=>{
      if(this.child!==child)return;
      this.child=null;
      this.ready=null;
      for(const req of this.pending.values())req.reject(new Error('Codex 连接已断开'));
      this.pending.clear();
      this.emit('disconnect');
    };
    child.on('error',closed);
    child.on('exit',closed);
    child.stdin.on('error',closed);
    child.stderr.resume();
    createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
      if(this.child!==child)return;
      let r;
      try{r=JSON.parse(line);}catch{return;}
      if(r.method) {
        if(r.id!==undefined)this.handleRequest(r);
        else this.emit('notification',r.method,r.params||{});
        return;
      }
      const p=this.pending.get(r.id);
      if(!p)return;
      this.pending.delete(r.id);
      if(r.error) p.reject(Object.assign(new Error(r.error.message),{code:r.error.code,kind:r.error.data?.type}));
      else p.resolve(r.result);
    });
    this.ready=this.request('initialize',{
      clientInfo:{name:'codex_live',title:'Codex Live',version:require('./package.json').version},
      capabilities:{experimentalApi:true,optOutNotificationMethods:[
        'item/reasoning/textDelta','item/commandExecution/outputDelta','item/fileChange/outputDelta'
      ]}
    }).then(()=>this.write({method:'initialized',params:{}})).catch(e=>{child.kill();throw e;});
    return this.ready;
  }
  handleRequest({method,id,params}) {
    // The network client never grants elevated execution or supplies credentials.
    const decisions={
      'item/commandExecution/requestApproval':{decision:'decline'},
      'item/fileChange/requestApproval':{decision:'decline'},
      'item/permissions/requestApproval':{permissions:{},scope:'turn'},
      'mcpServer/elicitation/request':{action:'decline',content:null,_meta:null},
      'item/tool/requestUserInput':{answers:{}},
      'item/tool/call':{success:false,contentItems:[{type:'inputText',text:'此工具仅可在桌面客户端中使用。'}]}
    };
    if(Object.hasOwn(decisions,method)){
      this.emit('restricted',params?.threadId,method);
      this.write({id,result:decisions[method]});
    } else this.write({id,error:{code:-32601,message:'Unsupported client request'}});
  }
  write(msg) {
    if(!this.child||this.child.stdin.destroyed)throw new Error('Codex 服务不可用');
    this.child.stdin.write(JSON.stringify(msg)+'\n');
  }
  request(method,params,timeout=30000) {
    const id=++this.next;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        this.pending.delete(id);
        reject(Object.assign(new Error('等待 Codex 响应超时'),{code:'TIMEOUT'}));
      },timeout);
      this.pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
      try{this.write({id,method,params});}catch(e){this.pending.delete(id);clearTimeout(timer);reject(e);}
    });
  }
  async call(method,params={},timeout) {
    await this.connect();
    return this.request(method,params,timeout);
  }
  close() {
    const child=this.child;
    if(!child)return;
    child.stdin.end();
    setTimeout(()=>{if(child.exitCode===null)child.kill();},1800).unref();
  }
}
module.exports={Codex};
