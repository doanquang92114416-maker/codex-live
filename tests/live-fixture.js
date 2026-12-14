const {EventEmitter}=require('node:events');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const {LiveStore}=require('../live');

function sample(){
  const events=[],writerClients=[];
  const models=[
    {model:'gpt-6-astra',displayName:'GPT-6-Astra',isDefault:true,defaultReasoningEffort:'medium',
      inputModalities:['text','image'],serviceTiers:[{id:'priority',name:'Fast'}],supportedReasoningEfforts:['low','medium','high','xhigh','max','ultra'].map(reasoningEffort=>({reasoningEffort}))},
    {model:'gpt-6.3-astra',displayName:'GPT-6.3-Astra',defaultReasoningEffort:'low',
      inputModalities:['text','image'],serviceTiers:[{id:'priority',name:'Fast'}],supportedReasoningEfforts:['low','medium','high','xhigh','max','ultra','persistent'].map(reasoningEffort=>({reasoningEffort}))},
    {model:'test',displayName:'测试模型',inputModalities:['text'],supportedReasoningEfforts:[{reasoningEffort:'low'}]}
  ];
  const root=process.cwd(),other=path.join(root,'tests');
  const now=Date.now()-31000;
  const records=[];
  const entry=(type,parts)=>({item:{id:randomUUID(),type,...parts},completedAtMs:now+records.length*2400});
  records.push(entry('userMessage',{content:[{type:'text',text:'把今天修改的内容整理一下，顺便检查一下手机上的交互。'}]}));
  records.push(entry('agentMessage',{text:'我会先对照变更记录，再检查窄屏布局、键盘弹出和消息发送。',phase:'commentary'}));
  records.push(entry('reasoning',{summary:['正在核对输入框和底部安全区域的间距。'],content:['never-expose']}));
  records.push(entry('commandExecution',{command:'npm test',exitCode:0,aggregatedOutput:'never-expose'}));
  records.push(entry('fileChange',{changes:[{path:'mobile.css',kind:{type:'update'},diff:'never-expose'}]}));
  records.push(entry('agentMessage',{text:'移动端布局已调整。你可以在输入框里继续补充需求，或从右上角新建任务。',phase:'final_answer'}));
  const rows=['移动端交互与布局检查','设计系统与组件规范','同步任务进度','整理本周项目记录','发布准备','旧任务'].map((name,i)=>({
    id:randomUUID(),cwd:i%2?other:root,name,model:'gpt-6-astra',historyMode:'paginated',updatedAt:Math.floor(now/1000)-i*1260
  }));
  class Peer extends EventEmitter{
    close(){}
    async call(method,p){
      events.push({method,p});
      switch(method){
        case 'model/list':return {data:models};
        case 'config/read':return {config:{model:'gpt-6-astra',model_reasoning_effort:'high',features:{fast_mode:true}}};
        case 'project/list':return {data:[{id:'p1',name:'移动端工作台',roots:[{path:root}]},{id:'p2',name:'设计实验室',roots:[{path:other}]}]};
        case 'thread/list':return {data:p.archived?rows.slice(-1):rows.slice(0,-1)};
        case 'thread/items/list':return {data:records.slice().reverse()};
        case 'thread/turns/list':return {data:[{status:'completed',startedAt:Math.floor(now/1000),completedAt:Math.floor(now/1000)+20}]};
        case 'thread/start':this.id=randomUUID();return {thread:{id:this.id,historyMode:'paginated'},model:p.model||'gpt-6-astra',serviceTier:p.serviceTier};
        case 'thread/resume':this.id=p.threadId;return {thread:{id:this.id}};
        case 'turn/start':
          this.turn=randomUUID();
          this.emit('notification','turn/started',{threadId:this.id,turn:{id:this.turn,startedAt:Date.now()/1000}});
          this.emit('notification','item/completed',{threadId:this.id,item:{id:randomUUID(),type:'userMessage',clientId:p.clientUserMessageId,content:p.input}});
          return {turn:{id:this.turn,status:'inProgress'}};
        case 'turn/steer':
          this.emit('notification','item/completed',{threadId:this.id,item:{id:randomUUID(),type:'userMessage',clientId:p.clientUserMessageId,content:p.input}});
          return {turnId:this.turn};
        case 'turn/interrupt':this.finish('interrupted');return {};
        case 'thread/queue/add':return {queuedSubmission:{id:randomUUID()}};
        default:throw Error('unexpected method '+method);
      }
    }
    delta(text){
      this.emit('notification','item/agentMessage/delta',{threadId:this.id,itemId:'test-reply',delta:text});
    }
    finish(status='completed'){
      this.emit('notification','turn/completed',{threadId:this.id,turn:{id:this.turn,status}});
    }
  }
  const store=new LiveStore({rpc:new Peer(),writerFactory:()=>{
    const c=new Peer();writerClients.push(c);return c;
  }});
  return {store,events,writerClients,rows,records,entry};
}
module.exports={sample};
