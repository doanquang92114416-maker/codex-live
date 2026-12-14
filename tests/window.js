'use strict';
const {webkit}=require('playwright');
const assert=require('node:assert/strict');
const {sample}=require('./live-fixture');
const {openServer}=require('../server');

(async()=>{
  const {store}=sample();
  const app=await openServer({store,port:0,interfaces:[]});
  const browser=await webkit.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+app.port+'/');
    await page.waitForSelector('#composer');
    const value=await page.evaluate(()=>{
      const before=Date.now()-12000000;
      const task=selected();
      const make=i=>({id:'record-'+i,kind:['user','progress','summary','answer'][i%4],text:'第 '+i+' 条消息。**文件更新**\n\n- 更新页面\n- 同步状态\n\n'+('这段文字用于测试连续更新时的开销。').repeat(4),at:before+i*5000});
      const times=[];
      data.items=Array.from({length:1200},(_,i)=>make(i));task.version++;drawStream();
      for(let j=0;j<22;j++){
        data.items.push(make(1200+j));task.version++;
        const start=performance.now();drawStream();void scrollBox.scrollHeight;
        if(j>=3)times.push(performance.now()-start);
      }
      times.sort((a,b)=>a-b);
      const tail=()=>({lo:historyWindow.lo,hi:historyWindow.hi,n:document.querySelectorAll('#stream *').length});
      const end=tail();
      scrollBox.scrollTop=100;pinned=false;
      const anchor=readingAnchor();
      drawStream(false,'earlier');
      const next=readingAnchor();
      const sameNode=[...$('stream').querySelectorAll('.question,.flow>*,.turn-end')].find(el=>blockInfo.get(el)?.key===anchor?.key);
      const diff=sameNode?sameNode.getBoundingClientRect().top-anchor.y:Infinity;
      const earlier=tail();
      for(let k=0;k<30&&historyWindow.lo;k++)drawStream(false,'earlier');
      const first=tail(),firstShown=$('stream').innerText.includes('第 0 条');
      drawStream(false,'later');
      const forward=tail();
      latest();
      const atEnd=tail();
      const copiedIndex=Number([...document.querySelectorAll('[data-copy]')].at(-1).dataset.copy);
      return {end,earlier,first,firstShown,forward,atEnd,copiedIndex,median:times[9],p90:times[17],anchor,next,diff,stable:Math.abs(diff)<3};
    });
    console.log('WebKit virtual history',value);
    assert.ok(value.stable);
    assert.equal(value.end.hi,1222);
    assert.ok(value.end.n<2000&&value.earlier.lo<value.end.lo);
    assert.equal(value.first.lo,0);
    assert.ok(value.forward.lo>0&&value.firstShown);
    assert.equal(value.atEnd.hi,1222);assert.equal(value.copiedIndex,1219);
    const place=await page.evaluate(()=>{
      scrollBox.scrollTop=1950;pinned=false;
      rememberReading();
      const saved=savedReading();
      focusTask='';scrollBox.scrollTop=0;
      data.items.push({id:'one-more',kind:'progress',text:'后台新增的记录',at:Date.now()});
      drawStream();
      const restored=readingAnchor();
      return {same:saved?.key===restored?.key,unread:newItems,delta:Math.abs(saved.y-restored.y)};
    });
    assert.ok(place.same&&place.delta<3&&place.unread===1);
    console.log('Reading position and unread indicator verified',place);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
