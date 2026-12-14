const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomInt } = require('node:crypto');
const { execFile } = require('node:child_process');
const QRCode = require('./vendor/QRCode');
const { LiveStore } = require('./live');
const { limits,parseSubmission } = require('./uploads');

const token = () => randomBytes(24).toString('base64url');
const privateIp = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const tailIp = ip => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);
function addresses() {
  const result = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const ip = entry.address;
      if (privateIp(ip) && !/docker|vethernet|virtualbox|vmware|wsl/i.test(name)) {
        result.push({ip, name:/wlan|wi-fi|无线/i.test(name)?'Wi-Fi':name});
      } else if (/tailscale/i.test(name) && tailIp(ip)) result.push({ip,name:'Tailscale'});
    }
  }
  return result.sort((a,b)=>Number(a.name==='Tailscale')-Number(b.name==='Tailscale'));
}

function qr(url) {
  const code = new QRCode(0,0);
  code.addData(url);
  code.make();
  const n = code.getModuleCount();
  let d = '';
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    if (code.isDark(y,x)) d += 'M'+x+' '+y+'h1v1h-1z';
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 '+(n+8)+' '+(n+8)+
    '" shape-rendering="crispEdges"><path d="M-4-4h'+(n+8)+'v'+(n+8)+'H-4Z" fill="white"/><path d="'+d+'" fill="#10192a"/></svg>';
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

const files = {
  '/':'index.html', '/index.html':'index.html', '/style.css':'style.css', '/app.js':'app.js',
  '/markdown.js':'vendor/markdown-it.min.js', '/manifest.webmanifest':'manifest.webmanifest',
  '/night.jpg':'assets/night.jpg','/mobile.css':'mobile.css','/compose.js':'compose.js',
  '/logo.svg':'assets/logo.svg', '/phone.svg':'assets/phone.svg',
  '/apple-touch-icon.png':'assets/icon-180.png', '/icon-192.png':'assets/icon-192.png',
  '/icon-512.png':'assets/icon-512.png', '/favicon.ico':'assets/icon-192.png'
};
const mime = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',
  jpg:'image/jpeg',png:'image/png',svg:'image/svg+xml',webmanifest:'application/manifest+json'};

async function openServer({ workspace=process.env.CODEX_LIVE_WORKSPACE || __dirname, port=47831, interfaces=addresses(),
  store=new LiveStore({workspace}),replace=false }={}) {
  const sent=new Map(), feeds=new Set();
  let uploading=0;
  const sessions = new Map(), attempts = new Map(), pending = new Set();
  const networks = [], servers = [];
  let pin, secret, revision = 0, pairUntil=0;
  const epoch = token().slice(0,10);
  const notify = () => {
    revision++;
    for(const resolve of [...pending]) resolve();
    for(const feed of feeds)if(!feed.local&&!allowed(feed.session))feed.res.end();
  };
  function refreshCode(){
    pin = String(randomInt(1000000)).padStart(6,'0');
    secret = token();
    pairUntil=Date.now()+300000;
  }
  const rotate = () => {
    pairUntil=0;
    sessions.clear(); attempts.clear(); notify();
  };
  rotate();
  store.on('change',notify);
  try{await store.start();}catch(e){store.close();throw e;}
  store.on('stream',(id,event)=>{
    const line='data: '+JSON.stringify(event)+'\n\n';
    for(const f of feeds)if(id===f.id){
      if(!f.local&&!allowed(f.session)||f.res.writableLength>524288)f.res.end();
      else f.res.write(line);
    }
  });
  function allowed(key) {
    if (sessions.get(key) > Date.now()) return true;
    sessions.delete(key);
    return false;
  }

  async function handle(req,res) {
    const ip = req.socket.remoteAddress;
    const dest = req.socket.localAddress;
    const local = ip === '127.0.0.1' && dest === '127.0.0.1';
    const host = req.headers.host;
    const json = (status,data={}) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), display-capture=()');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (!local && !(privateIp(dest) && privateIp(ip)) && !(tailIp(dest) && tailIp(ip))) return json(403);
    if (host !== dest+':'+port && !(local && host==='localhost:'+port)) return json(403);
    if ((req.headers.origin && req.headers.origin !== 'http://'+host) || req.headers['sec-fetch-site']==='cross-site' && req.url.startsWith('/api/')) return json(403);
    const url = new URL(req.url,'http://'+host);
    const route = url.pathname, params = url.searchParams;
    const get = req.method==='GET';
    if (get && Object.hasOwn(files,route)) {
      const file = files[route];
      res.setHeader('Content-Type',mime[file.split('.').pop()]);
      return res.end(fs.readFileSync(path.join(__dirname,file)));
    }
    const session = /(?:^|;\s*)codex_view=([a-zA-Z0-9_-]+)/.exec(req.headers.cookie || '')?.[1];
    if (req.method==='POST') {
      const multipart=route==='/api/send'&&/^multipart\/form-data;\s*boundary=/i.test(req.headers['content-type']||'');
      if (req.headers.origin!=='http://'+host || (!multipart&&req.headers['content-type']!=='application/json')) return json(403);
      if (route==='/api/reset' && local) { rotate(); return json(200); }
      if (route==='/api/stop' && local) {
        if(uploading||store.locks?.size||Array.from(store.writers?.values()||[]).some(w=>w.turnId)){
          return json(409,{message:'仍有图片在上传或手机任务正在运行，请稍后再停止。'});
        }
        res.once('finish',()=>setTimeout(close,100));
        return json(200);
      }
      if (route==='/api/logout') {
        sessions.delete(session);
        res.setHeader('Set-Cookie','codex_view=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        notify();
        return json(200);
      }
      if (route==='/api/send'||route==='/api/interrupt'){
        if(!local&&!allowed(session))return json(401);
        if(!store.send)return json(503,{message:'当前服务处于只读模式'});
        if(multipart&&uploading>=3)return json(429,{message:'正在处理其他图片，请稍后再发。'});
        if(multipart)uploading++;
        try{
          const body=await parseSubmission(req,multipart);
          if(!local&&!allowed(session))return json(401);
          if(route==='/api/interrupt'){
            await store.interrupt(body.id);
            return json(200);
          }
          if(typeof body.requestId!=='string'||!/^[a-z0-9_-]{12,80}$/i.test(body.requestId))return json(400);
          const sender=local?'desktop':session;
          const key=sender+':'+body.requestId;
          if(!sent.has(key)){
            for(const [k,v] of sent)if(Date.now()-v.at>600000)sent.delete(k);
            const recent=[...sent.values()].filter(v=>v.sender===sender&&Date.now()-v.at<60000);
            if(recent.length>=30||store.writers?.size>=10)return json(429,{message:'发送过于频繁，请稍后再试。'});
            sent.set(key,{sender,at:Date.now(),result:store.send(body)});
          }
          return json(200,await sent.get(key).result);
        }catch(e){
          return json(e.public?e.status:502,{message:e.public?e.message:'发送未确认，请检查任务记录。'});
        }finally{if(multipart)uploading--;}
      }
      if (route!=='/api/pair') return json(404);
      let body = '';
      for await (const part of req) {
        body += part;
        if (body.length>512) return json(413);
      }
      let code;
      try { code = JSON.parse(body)?.code; } catch { return json(400); }
      const window = attempts.get(ip);
      if (!window || Date.now()>=window.until) attempts.set(ip,{count:0,until:Date.now()+60000});
      if (attempts.get(ip).count>=6) return json(429);
      if (Date.now()>=pairUntil || !code || (code!==pin && code!==secret)) {
        attempts.get(ip).count++;
        return json(401);
      }
      attempts.delete(ip);
      for (const k of sessions.keys()) allowed(k);
      if (sessions.size>=24) sessions.delete(sessions.keys().next().value);
      const ticket = token();
      sessions.set(ticket, Date.now()+86400000);
      res.setHeader('Set-Cookie','codex_view='+ticket+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400');
      return json(200);
    }
    if (!get) return json(405);
    if (route==='/api/pairing') {
      if (!local) return json(403);
      if(Date.now()+15000>=pairUntil)refreshCode();
      for (const k of sessions.keys()) allowed(k);
      return json(200,{pin, ttl:pairUntil-Date.now(), paired:sessions.size, links:networks.map(({name,ip})=>{
        const href = 'http://'+ip+':'+port+'/';
        return {name,href,qr:qr(href+'#pair='+secret)};
      })});
    }
    const media=/^\/api\/media\/([a-zA-Z0-9_-]{43})$/.exec(route);
    if (!media&&route!=='/api/sync'&&route!=='/api/stream') return json(404);
    if (!local && !allowed(session)) return json(401);
    if(media){
      if(!await store.media?.serve(media[1],store.tasks,res,params.get('thumb')==='1')&&!res.destroyed)return json(404);
      return;
    }
    if(route==='/api/stream'){
      const id=params.get('id');
      if(!store.tasks.has(id))return json(404);
      if(feeds.size>=48)return json(429);
      res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
      res.socket?.setNoDelay(true);
      const feed={id,local,session,res};
      feeds.add(feed);
      res.write('retry: 1500\ndata: '+JSON.stringify({reset:store.stream?.(id)||[]})+'\n\n');
      const timer=setInterval(()=>{
        if(!local&&!allowed(session))res.end();
        else res.write(': heartbeat\n\n');
      },10000);
      res.on('close',()=>{clearInterval(timer);feeds.delete(feed);});
      return;
    }
    if (params.get('wait')===epoch+revision && pending.size<64) {
      await new Promise(resolve=>{
        function finish() {
          clearTimeout(timer);
          res.off('close',finish);
          pending.delete(finish);
          resolve();
        }
        const timer = setTimeout(finish,8000);
        res.on('close',finish);
        pending.add(finish);
      });
      if (res.destroyed) return;
      if (!local && !allowed(session)) return json(401);
      if (params.get('wait')===epoch+revision) { res.writeHead(204); return res.end(); }
    }
    let list = store.list();
    const id = list.find(t=>t.id===params.get('id'))?.id || list[0]?.id || '';
    const task = store.tasks.get(id);
    if(store.view){
      const older=params.get('older'),review=older==='review';
      let view=task?await store.view(task,older==='1'||review):{offset:0,items:[]};
      // Read several pages for the gallery in one round trip. Keep individual requests bounded.
      const until=Date.now()+6000;
      for(let i=1;review&&i<6&&view.offset&&!view.warning&&Date.now()<until;i++){
        if(res.destroyed)return;
        if(!local&&!allowed(session))return json(401);
        view=await store.view(task,true);
      }
      if(!local&&!allowed(session))return json(401);
      if(res.destroyed)return;
      list=store.list();
      const catalog=epoch+'-'+store.catalog;
      const all=params.get('catalog')!==catalog;
      const workspace=store.spaces.get(task?.space)?.name||path.basename(store.workspace);
      const since=Number(params.get('since'));
      const same=params.get('id')===id && params.get('generation')===String(view.generation) &&
        Number.isInteger(since)&&since>0 && since<=view.items.length &&
        view.items[since-1]?.id===params.get('anchor') && !older;
      const page=same?{...view,items:view.items.slice(since),append:true}:view;
      return json(200,{local,revision:epoch+revision,workspace,id,catalog,live:true,
        ...(all?{list,spaces:store.projects(),models:store.models,defaults:store.defaults,uploadLimits:limits}:{updates:list.filter(t=>t.id===id||t.state==='running'||t.at>=Number(params.get('asof')||0)-2000)}),
        ...page,now:Date.now(),unavailable:!!store.unavailable});
    }
    const count = task?.items.length || 0;
    const keep = params.has('from') && params.get('id') === id ? Number(params.get('from')) : count;
    const offset = Math.max(0, Math.min(Number.isSafeInteger(keep)?keep:count, count-120));
    json(200, {local,revision:epoch+revision,workspace:path.basename(store.workspace),list,id,offset,
      items:task?.items.slice(offset) || [],now:Date.now()});
  }

  async function listen(ip) {
    const server = http.createServer((req,res)=>handle(req,res).catch(e=>{
      console.error('请求失败',e.code || e.name);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }));
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,ip,()=>{ server.off('error',reject); resolve(); });
    });
    port = server.address().port;
    servers.push(server);
  }
  if(replace&&port){
    const origin='http://127.0.0.1:'+port;
    try{
      const page=await fetch(origin+'/',{signal:AbortSignal.timeout(2000)});
      if((await page.text()).includes('<title>Codex Live</title>')){
        const old=await (await fetch(origin+'/api/sync',{signal:AbortSignal.timeout(10000)})).json();
        if(!old.local||!old.live||!Array.isArray(old.list)||old.list.some(t=>t.steerable))throw Error('Previous service busy');
        const stopped=await fetch(origin+'/api/stop',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});
        if(!stopped.ok)throw Error('Stop declined');
        await new Promise(resolve=>setTimeout(resolve,650));
      }
    }catch(e){
      if(e.cause?.code!=='ECONNREFUSED'){
        store.close();throw new Error('原服务未确认空闲，保留原服务。');
      }
    }
  }
  try { await listen('127.0.0.1'); } catch(e) { store.close(); throw e; }
  for (const network of interfaces) {
    try { await listen(network.ip); networks.push(network); }
    catch(e) { console.warn(network.name+' 接口不可用',e.code); }
  }
  function close() {
    store.close();
    for (const server of servers) { server.close(); server.closeAllConnections(); }
    for (const resolve of [...pending]) resolve();
  }
  return {port,networks,store,close};
}

module.exports = { openServer };
if (require.main === module) {
  const port = Number(process.env.CODEX_LIVE_PORT || 47831);
  const url = 'http://127.0.0.1:'+port+'/';
  function browse() {
    if (process.argv.includes('--open') && process.platform==='win32')
      execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true});
  }
  openServer({port,replace:process.argv.includes('--replace')}).then(app=>{
    const list=app.store.list();
    console.log('Codex Live  '+url+'\n在电脑页面点「连接手机」扫码配对。保持此窗口开启，按 Ctrl+C 停止。');
    console.log('工作区',app.store.projects().length,'未归档任务',list.filter(t=>!t.archived).length,'归档',list.filter(t=>t.archived).length);
    for (const a of app.networks) console.log(a.name+'  http://'+a.ip+':'+port+'/');
    browse();
  }).catch(e=>{
    if (e.code==='EADDRINUSE') {
      console.log('端口已使用，正在检查现有服务。');
      fetch(url+'api/sync',{signal:AbortSignal.timeout(2500)}).then(r=>r.json()).then(data=>{
        if (!data.local || !Array.isArray(data.list)) throw new Error('端口已被其他服务占用');
        console.log('Codex Live  '+url);
        browse();
      }).catch(err=>{console.error(err.message);process.exitCode=1;});
    } else {console.error('启动失败',e.message);process.exitCode=1;}
  });
}
