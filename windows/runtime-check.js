'use strict';
// Standalone diagnostics for the embedded runtime. Never starts a real account.
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {openServer}=require('./server');
const {issue,describe}=require('./lan-https');
(async()=>{
  assert.equal(process.arch,'x64');
  const store=Object.assign(new EventEmitter(),{workspace:__dirname,tasks:new Map(),start(){},close(){},list(){return [];}});
  const app=await openServer({interfaces:[],port:0,store});
  try{
    const base='http://127.0.0.1:'+app.port;
    for(const route of ['/','/sw.js','/app.js','/notifications.js','/compose.js','/drafts.js','/delivery.js','/mobile.css','/night.jpg','/apple-touch-icon.png','/manifest.webmanifest','/markdown.js','/api/health']){
      const response=await fetch(base+route);assert.ok(response.ok,route);assert.ok((await response.arrayBuffer()).byteLength>10);
    }
    assert.equal((await (await fetch(base+'/api/health')).json()).version,require('./package.json').version);
    const image=await require('sharp')('assets/night.jpg').resize(100).webp().toBuffer();
    assert.ok(image.length>100);
    assert.ok(require('web-push').generateVAPIDKeys().publicKey);
    assert.ok(describe(await issue(['127.0.0.1'])).supports('127.0.0.1'));
    console.log('Runtime, assets, image decoding, HTTPS and push modules OK');
  }finally{app.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
