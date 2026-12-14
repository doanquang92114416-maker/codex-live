'use strict';
// Metadata stays small and synchronous, so switching apps before the next frame
// does not lose the last keystroke. Binary files are only written when they change.
const notebook=(()=>{
  const prefix='live-v3-draft/',ttl=7*86400000;
  let active='',db,reported=false;
  function problem(){
    if(!reported){reported=true;toast('本机存储不可用或空间不足，当前草稿仅保留在页面内。');}
  }
  function database(){
    return db||=new Promise((resolve,reject)=>{
      const req=indexedDB.open('codex-live-photos',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
      req.onsuccess=()=>resolve(req.result);
      req.onblocked=req.onerror=()=>reject(req.error||Error('Storage unavailable'));
    });
  }
  async function photos(method,key,files){
    const conn=await database();
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction('drafts',method==='get'?'readonly':'readwrite');
      const table=tx.objectStore('drafts');
      const req=method==='put'?table.put(files,key):table[method](key);
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function remove(key){
    try{localStorage.removeItem(key);}catch{}
    photos('delete',key).catch(()=>{});
  }
  function clean(all){
    try{
      for(const k of Object.keys(localStorage)){
        if(!k.startsWith(prefix))continue;
        const entry=JSON.parse(localStorage.getItem(k));
        if(all||entry.at<Date.now()-ttl||!k.startsWith(active))remove(k);
      }
      if(all)localStorage.removeItem('live-last-screen');
    }catch{}
  }
  function bind(scope){
    if(!scope||active===prefix+scope+'/')return;
    active=prefix+scope+'/';clean(false);
  }
  function reset(){
    clean(true);active='';
    database().then(conn=>conn.transaction('drafts','readwrite').objectStore('drafts').clear()).catch(()=>{});
  }
  function view(key){
    if(!active||!prefs.keepDrafts)return;
    save('last-screen',{scope:active,key,at:Date.now()});
  }
  function last(){
    const entry=saved('last-screen',null);
    return prefs.keepDrafts&&entry?.at>Date.now()-ttl&&(!active||entry.scope===active)?entry.key:'';
  }
  function read(key){
    if(!active||!prefs.keepDrafts)return;
    try{
      const d=JSON.parse(localStorage.getItem(active+key));
      if(d&&d.at>Date.now()-ttl)return d;
    }catch{}
  }
  function write(d,binary=false){
    if(!d||!active||!prefs.keepDrafts||!d.key||d.restoring||drafts.get(d.key)!==d)return;
    const k=active+d.key;
    const ready=d.files.filter(p=>p.ready&&!p.removed);
    if(!d.text&&!ready.length&&!d.attempt&&!Object.keys(d.settings).length){
      remove(k);return;
    }
    if(binary)d.stamp=ready.length?requestKey():'';
    const obj={at:Date.now(),text:d.text,settings:d.settings,beforePersistent:d.beforePersistent,
      count:ready.length,stamp:d.stamp,attempt:d.attempt};
    try{localStorage.setItem(k,JSON.stringify(obj));}catch{problem();}
    if(binary){
      const stamp=d.stamp;
      // Keep ArrayBuffers in IndexedDB. WebKit may reject storing a picker-backed File.
      const persist=async()=>{
        if(!ready.length)return photos('delete',k);
        const files=await Promise.all(ready.map(async f=>({type:f.file.type,bytes:await f.file.arrayBuffer()})));
        if(d.stamp===stamp&&k===active+d.key&&prefs.keepDrafts&&drafts.get(d.key)===d)await photos('put',k,{stamp,files});
      };
      d.saving=persist()
        .catch(()=>{if(d.stamp===stamp)problem();});
    }
  }
  function open(key){
    const entry=read(key);
    const d={key,files:[],text:'',settings:{}};
    if(!entry)return d;
    d.settings=entry.settings||{};d.beforePersistent=entry.beforePersistent;
    d.text=String(entry.text||'');d.attempt=entry.attempt;d.stamp=entry.stamp;
    if(entry.count){
      d.restoring=true;
      const k=active+key;
      photos('get',k).then(result=>{
        if(!result||result.stamp!==entry.stamp||result.files.length!==entry.count)throw Error('Missing photos');
        if(drafts.get(key)===d)d.files=result.files.map(({bytes,type})=>{
          const file=new Blob([bytes],{type});
          return {file,url:URL.createObjectURL(file),ready:true};
        });
      }).catch(()=>{
        d.missing=true;
        if(writing===d)toast('草稿中的图片未能恢复，请重新选择。');
      }).finally(()=>{
        d.restoring=false;
        if(writing===d){paintAttachments();updateComposer();checkReceipt(d);}
      });
    }
    return d;
  }
  function forget(){clean(true);}
  return {bind,view,last,read,write,open,forget,reset};
})();
