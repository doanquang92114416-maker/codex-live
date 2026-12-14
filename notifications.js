'use strict';
const alertText={done:'任务已完成',error:'任务执行失败',attention:'需要在电脑上处理'};
let alertsInfo=null,previousAlert='',workerReady;
const iosDevice=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const installed=()=>!!navigator.standalone||matchMedia('(display-mode: standalone)').matches;
function preparePush(){
  if(!isSecureContext||!data.secure||!('serviceWorker' in navigator))return;
  if(!workerReady)workerReady=navigator.serviceWorker.register('/sw.js',{scope:'/'})
    .then(()=>navigator.serviceWorker.ready).catch(()=>{workerReady=null;return null;});
  return workerReady;
}
function onAlerts(first){
  if(first)preparePush();
  const event=data.alert;
  if(!event)return;
  if(!first&&event.key!==previousAlert&&!document.hidden&&!data.pushActive&&prefs.banner!==false){
    toast(alertText[event.kind]||'任务状态已更新');
  }
  previousAlert=event.key;
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{
  if(e.data?.type!=='open-task'||!e.data.id)return;
  if($('login').hidden){
    $('dialog').close();$('viewer').close();
    if(narrow.matches)closeNav();
    switchTask(e.data.id);
  }else data.id=e.data.id;
});
async function deviceAction(action,more={}){
  const r=await post('device',{action,...more});
  const status=await r.json();
  if(!r.ok)throw Error(status.message||'未能保存设置，请检查电脑连接。');
  Object.assign(alertsInfo,status);
  data.pushActive=status.enabled;
}
function switchRow(title,action,on,extra=''){
  return '<div class="row"><span>'+title+'</span><button class="toggle" data-do="'+action+'" '+extra+
    ' aria-label="'+title+'" role="switch" aria-checked="'+!!on+'"><span class="switch"></span></button></div>';
}
const rowAction=(label,action)=>'<button class="row row-link" data-do="'+action+'">'+label+icon('right')+'</button>';
function showAlerts(){
  const info=alertsInfo;
  let choices=switchRow('页面内提醒','banners',prefs.banner!==false);
  if(!info.secure){
    choices+='<p class="hint">当前使用 HTTP，只能在打开工作台时看到提醒。锁屏推送需要使用电脑上的「连接手机 → 配置 HTTPS 和锁屏通知」。</p>';
    if(data.local)choices+=rowAction('连接手机','pair');
  }else{
    choices+=switchRow('信任此设备 30 天','trust',info.trusted)+
      '<p class="hint">'+(info.trusted?'重启服务后仍可使用，可在电脑上随时撤销。':'默认配对 24 小时，服务重启后失效。只在自己的手机上启用信任。')+'</p>';
    if(!info.available)choices+='<p>请在电脑上安装项目依赖，或使用 3.0 免安装版。</p>';
    else if(iosDevice&&!installed())choices+='<p>请先从 Safari 分享菜单添加到主屏幕，再从图标打开工作台开启锁屏通知。</p>'+rowAction('添加到主屏幕','install');
    else if(!('Notification' in window)||!('PushManager' in window)||!('serviceWorker' in navigator))
      choices+='<p>当前浏览器不支持后台推送。iPhone 需要 iOS 16.4 或更高版本和主屏幕网页。</p>';
    else if(Notification.permission==='denied')choices+='<p>通知权限已关闭。请到系统的通知设置中允许 Codex Live 发送通知。</p>';
    else if(!info.enabled||Notification.permission!=='granted'){
      choices+='<p>锁屏只显示状态，不展示任务标题、文字或图片。通知由浏览器的推送服务转送。</p><button class="primary" data-do="enablePush">开启锁屏通知</button>';
    }else{
      choices+='<div class="activity-title">锁屏通知</div>'+
        Object.entries(alertText).map(([key,title])=>switchRow(title,'notifyKind',info.kinds.includes(key),'data-kind="'+key+'"')).join('')+
        rowAction('发送测试通知','testPush');
    }
    if(info.issue)choices+='<p class="hint">'+esc(info.issue)+'</p>';
    if(info.enabled)choices+='<button class="text-button no-push" data-do="disablePush">关闭锁屏通知</button>';
  }
  const rows=info.history.map(a=>{
    const t=data.list.find(r=>r.id===a.id);
    if(!t)return '';
    return '<button class="row activity-event" data-do="openEvent" data-id="'+esc(a.id)+'"><span><strong>'+esc(t.title)+
      '</strong><small>'+esc(alertText[a.kind])+'</small></span><time>'+day(a.at)+' '+time(a.at)+'</time></button>';
  }).join('');
  dialog('通知与活动',choices+'<div class="activity-title">最近活动</div>'+(rows||'<p class="hint">从本次启动开始，完成、失败和需要处理的任务会出现在这里。</p>'));
}
async function releasePush(){
  try{const reg=await navigator.serviceWorker?.getRegistration();const s=await reg?.pushManager?.getSubscription();await s?.unsubscribe();}catch{}
}
function keyBytes(s){
  const b=s.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(b+'='.repeat((4-b.length%4)%4)),c=>c.charCodeAt(0));
}
async function subscribe(kinds){
  const reg=await preparePush();
  if(!reg?.pushManager)throw Error('通知服务暂不可用，请确认 HTTPS 证书受信任。');
  const appKey=keyBytes(alertsInfo.publicKey);
  let existing=await reg.pushManager.getSubscription();
  if(existing?.options?.applicationServerKey){
    const bytes=new Uint8Array(existing.options.applicationServerKey);
    if(bytes.length!==appKey.length||bytes.some((v,i)=>v!==appKey[i])){await existing.unsubscribe();existing=null;}
  }
  const sub=existing||await reg.pushManager.subscribe({applicationServerKey:appKey,userVisibleOnly:true});
  await deviceAction('subscribe',{subscription:sub.toJSON(),kinds});
}
async function perform(b,fn){
  if(b.disabled)return;
  b.disabled=true;
  try{await fn();}catch(e){toast(e.name==='NotAllowedError'?'请允许系统通知。':e.name==='Error'?e.message:'操作未完成，请检查网络和通知权限。');}
  finally{b.disabled=false;}
}
function secureGuide(){
  const info=lastPaired.https;
  const secure=lastPaired.links.filter(l=>l.secure);
  const link=secure.find(l=>l.ip===lastPaired.links[network]?.ip)||secure[0];
  const renew=!!info.warning||info.expires<Date.now()+14*86400000;
  let html='<div class="steps"><p>在本机创建独立的 HTTPS 地址，原 Wi-Fi 地址照常可用。仅在你信任的网络和自己的设备上操作。</p>';
  if(link){
    html+='<h3>1　安装本机证书</h3><div class="pairing"><img class="qr" width="161" height="161" alt="下载本机证书" src="'+link.certificate+'"></div>'+
      '<p>用 iPhone 相机扫码，在 Safari 下载证书。打开「设置 → 已下载描述文件」，安装前核对名称与 SHA-256 指纹，不一致请取消。</p>'+
      '<div class="fingerprint"><strong>'+esc(info.name)+'</strong><code>'+esc(info.fingerprint)+'</code></div>'+
      '<h3>2　核对并信任</h3><p>在「设置 → 通用 → 关于本机 → 证书信任设置」里只启用上面这张证书。停用工作台后，可以在「VPN 与设备管理」里移除。</p>'+
      '<h3>3　从新地址打开</h3><p>重新扫码配对，在 Safari 添加到主屏幕。从新图标打开后点「… → 通知与活动」。如果 Safari 仍提示证书错误，请先核对地址和信任设置。</p>'+
      '<button class="primary" data-do="securePair" data-ip="'+esc(link.ip)+'">显示 HTTPS 配对码</button>';
  }
  if(info.warning)html+='<p>'+esc(info.warning)+'</p>';
  if(!link||renew)html+='<p class="hint">每台电脑单独生成证书。根私钥仅在本次签发时使用，不保存。更换 IP 或证书到期后需重新安装。</p>'+
    '<button class="primary" data-do="startHttps">'+(link?'更新本机证书':'创建本机 HTTPS 地址')+'</button>';
  dialog('局域网 HTTPS',html+'</div>');$('dialog').scrollTop=0;
}
async function devices(){
  const r=await fetch('/api/pairing',{cache:'no-store'});
  if(!r.ok)return toast('未能读取配对设备。');
  lastPaired=await r.json();
  const rows=lastPaired.devices.map(d=>'<div class="row device-line"><span><strong>'+esc(d.label)+(d.secure?' · HTTPS':' · HTTP')+'</strong>'+
    '<small>'+new Date(d.created).toLocaleString('zh-CN')+' 配对<br>'+(d.trusted?'已信任 · ':'')+new Date(d.expires).toLocaleDateString('zh-CN')+' 到期</small></span>'+
    '<button class="text-button" data-do="revoke" data-id="'+esc(d.id)+'">撤销</button></div>').join('');
  dialog('管理配对设备',(rows||'<p>当前没有已配对的手机。</p>')+rowAction('返回配对页','pair'));
}
Object.assign(actions,{
  notifications:b=>perform(b,async()=>{
    const r=await fetch('/api/notifications',{cache:'no-store'});
    if(!r.ok)throw Error('无法获取通知设置，请重新连接。');
    alertsInfo=await r.json();preparePush();showAlerts();
  }),
  banners(){prefs.banner=prefs.banner===false;preferences();showAlerts();},
  trust:b=>perform(b,async()=>{await deviceAction('trust',{enabled:!alertsInfo.trusted});showAlerts();}),
  enablePush:b=>perform(b,async()=>{
    // Invoke the permission request directly from the button gesture on iOS.
    if(await Notification.requestPermission()!=='granted'){showAlerts();return;}
    await subscribe(alertsInfo.kinds);showAlerts();toast('已开启锁屏通知');
  }),
  disablePush:b=>perform(b,async()=>{await deviceAction('unsubscribe');await releasePush();showAlerts();}),
  notifyKind:b=>perform(b,async()=>{
    const selected=new Set(alertsInfo.kinds),k=b.dataset.kind;
    if(selected.has(k))selected.delete(k);else selected.add(k);
    if(!selected.size)return toast('要停用全部提醒，请点「关闭锁屏通知」。');
    await subscribe([...selected]);showAlerts();
  }),
  testPush:b=>perform(b,async()=>{await deviceAction('test');toast('已提交测试通知，请查看系统通知中心。');}),
  openEvent:b=>{$('dialog').close();switchTask(b.dataset.id);},
  tlsGuide:secureGuide,
  securePair:b=>{network=lastPaired.links.findIndex(l=>l.secure&&l.ip===b.dataset.ip);showPairing();},
  startHttps:b=>perform(b,async()=>{
    const r=await post('https');const result=await r.json();
    if(!r.ok||!result.networks?.length)throw Error(result.message||result.warning||'未能创建地址。');
    lastPaired=await (await fetch('/api/pairing',{cache:'no-store'})).json();
    secureGuide();
  }),
  devices:b=>perform(b,devices),
  revoke:b=>{dialog('撤销此设备？','<p>该设备将断开连接并停止接收推送。下次使用时需要重新配对。</p><button class="primary" data-do="confirmRevoke" data-id="'+esc(b.dataset.id)+'">撤销并断开</button>');},
  confirmRevoke:b=>perform(b,async()=>{const r=await post('revoke',{id:b.dataset.id});if(!r.ok)throw Error('撤销未完成。');await devices();})
});
