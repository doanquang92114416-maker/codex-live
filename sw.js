'use strict';
// Notification-only worker. No authenticated responses or messages are cached.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let item={};
  try{item=event.data.json()||{};}catch{}
  const id=/^[\w-]{1,100}$/.test(item.id||'')?item.id:'';
  event.waitUntil(self.registration.showNotification('Codex Live',{
    body:item.body||'任务状态已更新',icon:'/icon-192.png',badge:'/icon-192.png',
    tag:'live-'+(item.key||id||'notice'),data:{id}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const id=event.notification.data?.id||'';
  event.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const target=pages.find(c=>new URL(c.url).origin===self.location.origin);
    if(target){
      await target.focus();
      target.postMessage({type:'open-task',id});
    }else if(self.clients.openWindow){
      await self.clients.openWindow(id?'/#task='+encodeURIComponent(id):'/');
    }
  })());
});
