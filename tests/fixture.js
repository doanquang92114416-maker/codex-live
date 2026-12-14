const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

function fixture(workspace=path.resolve('移动端工作台')) {
  const out=path.resolve('test-results');
  fs.mkdirSync(out,{recursive:true});
  const home=fs.mkdtempSync(path.join(out,'fake-'));
  const root=path.join(home,'sessions','2026','12','14');
  fs.mkdirSync(root,{recursive:true});
  let at=Date.now()-153000;
  const write=(file,payload,type='event_msg')=>{
    fs.appendFileSync(file,JSON.stringify({timestamp:new Date(at).toISOString(),type,payload})+'\n');
    at+=3000;
  };
  function task(title,project=workspace) {
    const id=randomUUID();
    const file=path.join(root,'rollout-2026-12-14T04-01-00-'+id+'.jsonl');
    fs.appendFileSync(path.join(home,'session_index.jsonl'),JSON.stringify({id,thread_name:title})+'\n');
    write(file,{id,cwd:project},'session_meta');
    write(file,{type:'task_started'});
    write(file,{model:'gpt-6'},'turn_context');
    function item(type,other) {
      write(file,{type:'item_completed',item:{id:randomUUID(),type,...other},completed_at_ms:at,started_at_ms:at-1254});
    }
    const user=text=>item('UserMessage',{content:[{type:'text',text}]});
    const agent=(text,phase='commentary')=>item('AgentMessage',{content:[{type:'Text',text}],phase});
    const end=()=>write(file,{type:'task_complete'});
    return {file,id,user,agent,item,end};
  }
  const outside=task('outside',path.resolve('other-project'));
  outside.user('not-in-this-workspace');
  for(const title of ['整理项目发布记录','检查首页布局','更新应用图标']) {
    const old=task(title);old.user(title);old.agent('已完成。','final_answer');old.end();
  }
  const current=task('适配 iPhone 实时任务看板');
  current.user('帮我写一个能在 iPhone 上实时查看 Codex 运行进度的网页，支持添加到主屏幕。');
  current.agent('我会先检查桌面端的任务记录，再把消息、思考摘要和工具状态分别排版，让你在手机上也能轻松阅读。');
  current.item('Reasoning',{summary_text:['已确认桌面端提供的进度事件，正在整理移动端的展示顺序。'],raw_content:['private-sentinel']});
  for(let i=0;i<3;i++) current.item('CommandExecution',{command:'private-sentinel',aggregated_output:'private-sentinel',exit_code:0,status:'completed'});
  current.item('FileChange',{changes:{'public/app.js':{type:'add',content:'private-sentinel'},'public/styles.css':{type:'update'}},status:'completed'});
  current.agent('任务列表和实时更新已接通。接下来会用不同尺寸的屏幕检查长文本换行、侧边栏和底部状态条。');
  current.item('CommandExecution',{status:'completed',exit_code:0});
  const {TaskStore}=require('../tasks');
  return {home,workspace,task,current,store:new TaskStore(home,workspace)};
}
module.exports={fixture};
