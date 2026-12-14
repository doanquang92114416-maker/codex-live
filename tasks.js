const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const { EventEmitter } = require('node:events');

const clean = (s, max = 100000) => typeof s === 'string' ? s.slice(0, max) : '';
const key = s => path.resolve(s).replace(/^\\\\\?\\/, '').normalize('NFC');
const normal = s => process.platform === 'win32' ? key(s).toLowerCase() : key(s);
const short = s => clean(s).replace(/\s+/g, ' ').trim().slice(0, 80);
const textOf = parts => Array.isArray(parts) ? parts.map(p =>
  typeof p === 'string' ? p : /^text$/i.test(p?.type) ? clean(p.text) :
    /^(image|local_image)$/i.test(p?.type) ? '〔图片〕' : ''
).filter(Boolean).join('\n') : clean(parts);
const failure = s => /^(failed|error|declined|cancelled|canceled)$/i.test(s);
const endings = { task_complete: 'done', turn_complete: 'done', turn_aborted: 'stopped', task_failed: 'error' };

function relativeName(name,root){
  if(!name||typeof name!=='string')return '';
  let relative=path.relative(root,path.resolve(root,name));
  if(relative.startsWith('..')||path.isAbsolute(relative))relative=path.basename(name);
  return relative.split(path.sep).join('/')||'.';
}
function describeFiles(changes, root) {
  return Object.entries(changes || {}).slice(0, 120).map(([name, change]) => {
    const op = ({ add:'新增', delete:'删除', update:'修改' })[String(change?.type).toLowerCase()] || '变更';
    const dest=change?.move_path||change?.movePath;
    let label=op+'  '+relativeName(name,root)+(dest?' → '+relativeName(dest,root):'');
    if(typeof change?.diff==='string'){
      let plus=0,minus=0;
      for(const line of change.diff.split('\n')){
        if(line.startsWith('+')&&!line.startsWith('+++ '))plus++;
        if(line.startsWith('-')&&!line.startsWith('--- '))minus++;
      }
      if(plus||minus)label+='   +'+plus+'  −'+minus;
    }
    return label;
  });
}

// Use only public event fields. Raw messages, command lines, stdout, patches,
// hidden reasoning and tool arguments must never be serialized to the client.
function userText(text) {
  const reply = /^<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>/.exec(text);
  if (!reply) return text;
  try {
    return JSON.parse(reply[1]).map(q=>clean(q.answer)).filter(Boolean).join('\n') || '已回答问题';
  } catch { return '已回答问题'; }
}

function describeCommand(item) {
  const parsed = item.parsed_cmd?.[0];
  if (parsed?.type==='read') return '读取文件' + (parsed.name ? ' ' + path.basename(clean(parsed.name)) : '');
  if (parsed?.type==='list_files'||parsed?.type==='listFiles') return '查看目录';
  if (parsed?.type==='search') return '搜索项目';
  // Only recognize known programs. Never return an arbitrary argument or script.
  const args = item.command;
  const first = Array.isArray(args) ? args[0] : args;
  const shell = /(?:^|[\\/])(powershell|pwsh|bash|sh|zsh|cmd)(\.exe)?$/i.test(first);
  const cmd = clean(shell && Array.isArray(args) ? args.at(-1) : first,512).trim()
    .replace(/^.*?(?:powershell|pwsh|cmd)(?:\.exe)?["']?\s+.*?(?:-command|\/c)\s+["']?/i,'');
  const name = /^(node|npm|npx|git|yarn|pnpm|python3?|cargo|go|rg|Get-ChildItem|Get-Content|Get-Date|Get-Process|Test-Path)(?:\.exe)?(?:\s|$)/i.exec(cmd)?.[1];
  if (/^(?:npm|pnpm|yarn)\s+(?:run\s+)?test(?::ui)?\b/i.test(cmd)) return '运行测试';
  if (/^node\s+--check\b/i.test(cmd)) return '检查 JavaScript 语法';
  if (/^node\s+--test\b/i.test(cmd))return '运行 Node.js 测试';
  if (/^node\s+(-e|--eval)\b/i.test(cmd))return '运行 JavaScript';
  if (/^git\s+status\b/i.test(cmd))return '检查工作区状态';
  if (/^git\s+diff\b/i.test(cmd))return '比较文件改动';
  if (/^Get-ChildItem\b/i.test(cmd))return '查看目录';
  if (/^Get-Content\b/i.test(cmd))return '读取文件';
  if (/^Test-Path\b/i.test(cmd))return '检查文件路径';
  if (/^(Select-String|rg)\b/i.test(cmd))return '搜索项目';
  return name ? '运行 '+name : '执行命令';
}

function visibleItem(item, payload, root, media, thread) {
  const type = item.type;
  const took = Math.max(0, payload.completed_at_ms - payload.started_at_ms) || 0;
  const status = failure(item.status) ? 'error' : /^in_?progress|running$/i.test(item.status)?'running':'done';
  const images=media?.images(thread,root,item)||[];
  const gallery=images.length?{images}:{};
  if (type === 'UserMessage') {
    let text=textOf(item.content);
    if(images.length){
      text=textOf(item.content.filter(p=>!['image','local_image','localImage'].includes(p.type)));
      text=text.replace(/^\s*# Files mentioned by the user:[\s\S]*?^# My request:\s*/m,'').trim();
    }
    return {kind:'user',text:userText(text)|| (images.length?'图片':''),...gallery};
  }
  if (type === 'AgentMessage') {
    const raw=typeof item.content==='string'?item.content:textOf(item.content);
    const text=media?media.markdown(thread,root,raw):raw;
    return {kind:item.phase==='commentary'?'progress':'answer',text:clean(text,500000)};
  }
  if (type === 'Reasoning') {
    const parts=Array.isArray(item.summary_text)?item.summary_text:[item.summary_text];
    const text=parts.map(p=>textOf(Array.isArray(p)?p:[p]).trim()).filter(Boolean).join('\n\n');
    if(text)return {kind:'summary',text,took};
    if(took&&payload.started_at_ms>0)return {kind:'thinking',text:'思考用时',took};
    return null;
  }
  if (type === 'CommandExecution') {
    const code = Number.isInteger(item.exit_code) ? item.exit_code : null;
    const steps=[];
    for(const action of item.parsed_cmd||[]){
      const op=({read:'读取',list_files:'列出目录',listFiles:'列出目录',search:'搜索'})[action.type];
      if(op)steps.push([op,relativeName(action.path||action.name,root)].filter(Boolean).join('  '));
    }
    return {kind:'command',text:steps.length>1?'执行 '+steps.length+' 项操作':describeCommand(item),steps,took,code,status:code?'error':status};
  }
  if (type === 'FileChange') {
    return { kind:'files', text:'变更文件', files:describeFiles(item.changes, root), status, took };
  }
  if (type === 'ImageView' || type === 'ViewImage') {
    return {kind:'image',text:'查看图片',files:[path.basename(clean(item.path))].filter(Boolean),status,took,...gallery};
  }
  if (type==='ImageGeneration') {
    return {kind:'image',text:'生成图片',status,took,...gallery};
  }
  if (type === 'WebSearch' || (type === 'Extension' && item.kind?.startsWith('web.'))) {
    const sources=new Set();
    for(const result of [item.action,...(item.results||[])]){
      let host=clean(result?.domain,120);
      try{host=new URL(result.url).hostname;}catch{}
      if(host)sources.add(host);
    }
    const text=({openPage:'打开网页',findInPage:'查找网页内容'})[item.action?.type]||'检索网页';
    const queries=[...new Set([...(item.action?.queries||[]),item.query||item.action?.query].map(short).filter(Boolean))];
    return {kind:'web',text,sources:[...queries,...sources].slice(0,24),status,took};
  }
  if (type === 'McpToolCall' || type === 'DynamicToolCall' || type === 'Extension') {
    return {kind:'tool',text:short(item.tool||item.kind)||'调用工具',status,took,...gallery};
  }
  if (type === 'Plan') return {kind:'progress', text:textOf(item.text || item.content)};
  return null;
}

class Task {
  constructor(id, file, workspace, media) {
    this.id = id;
    this.file = file;
    this.workspace = workspace;
    this.media=media;
    this.version = 0;
    this.reset();
  }
  reset() {
    this.offset = 0;
    this.decoder = new StringDecoder('utf8');
    this.pending = '';
    this.items = [];
    this.state = 'idle';
    this.title = '';
    this.model = '';
    this.at = this.start = this.end = 0;
    this.ids = new Set();
    this.version++;
  }
  append(item, at, id) {
    if (!item?.text?.trim() || (id && this.ids.has(id))) return;
    if (id) this.ids.add(id);
    if (item.kind === 'user' && !this.title) this.title = short(item.text);
    this.items.push({ ...item, at, ...(id?{id}:{}) });
    this.at = at;
    this.version++;
  }
  accept(line) {
    // Skip large response_item and token records without parsing any of their contents.
    if (!/"type"\s*:\s*"(event_msg|turn_context)"/.test(line.slice(0,180))) return;
    let event;
    try { event = JSON.parse(line); } catch { return; }
    const p = event.payload;
    if (!p) return;
    if (event.type === 'turn_context') {
      if (p.model && this.model !== p.model) { this.model = clean(p.model, 90); this.version++; }
      return;
    }
    if (event.type !== 'event_msg') return;
    const at = Date.parse(event.timestamp) || Date.now();
    if (p.type === 'task_started' || p.type === 'turn_started') {
      this.state = 'running';
      this.start = this.at = at;
      this.end = 0;
      this.version++;
    } else if (Object.hasOwn(endings, p.type)) {
      this.state = endings[p.type];
      this.end = this.at = at;
      if (this.state === 'done' && p.last_agent_message && this.items.at(-1)?.kind !== 'answer') {
        this.append({ kind:'answer', text:clean(p.last_agent_message) }, at);
      }
      this.append({ kind:'end', text: this.state, elapsed: this.start ? at-this.start : 0 }, at);
    } else if (p.type === 'item_completed' && p.item) {
      this.append(visibleItem(p.item,p,this.workspace,this.media,this.id),at,p.item.id);
    } else if (p.type === 'user_message' || p.type === 'agent_message') {
      // Older desktop versions wrote the public messages directly to event_msg.
      const kind = p.type === 'user_message' ? 'user' : p.phase === 'commentary' ? 'progress' : 'answer';
      const text = kind === 'user' ? userText(clean(p.message)) : clean(p.message);
      if (this.items.at(-1)?.text !== text) this.append({kind,text}, at);
    } else if (p.type === 'exec_command_end') {
      this.append(visibleItem({...p,type:'CommandExecution'},p,this.workspace),at,p.call_id);
    } else if (p.type === 'patch_apply_end') {
      this.append(visibleItem({...p,type:'FileChange'},p,this.workspace),at,p.call_id);
    }
  }
  update() {
    // On Windows a writer can keep a file open without changing the directory mtime.
    const fd = fs.openSync(this.file, 'r');
    const before = this.version;
    try {
      const size = fs.fstatSync(fd).size;
      if (size < this.offset) this.reset();
      if (size === this.offset) return this.version !== before;
      const buf = Buffer.allocUnsafe(Math.min(size-this.offset, 128*1024));
      while (this.offset < size) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size-this.offset), this.offset);
        if (!n) break;
        this.offset += n;
        const lines = (this.pending + this.decoder.write(buf.subarray(0,n))).split('\n');
        this.pending = lines.pop();
        for (const line of lines) if (line) this.accept(line);
        if (this.pending.length > 16 * 1024 * 1024) this.pending = '';
      }
    } finally { fs.closeSync(fd); }
    return before !== this.version;
  }
  info(title) {
    const {id, model, state, start, end, at, version} = this;
    return {id, model, state, start, end, at, version, title:short(title) || this.title || '新任务', count:this.items.length};
  }
}

function belongs(file, workspace) {
  const fd = fs.openSync(file,'r');
  try {
    const b = Buffer.alloc(16384);
    const head = b.subarray(0,fs.readSync(fd,b)).toString().split('\n',1)[0];
    const cwd = /"cwd"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(head);
    if (!cwd) return null;
    return /"type"\s*:\s*"session_meta"/.test(head) && normal(JSON.parse(cwd[1])) === normal(workspace)
      && !/"source"\s*:\s*\{\s*"subagent"/.test(head);
  } finally { fs.closeSync(fd); }
}

class TaskStore extends EventEmitter {
  constructor(home, workspace) {
    super();
    this.home = home;
    this.workspace = path.resolve(workspace);
    this.root = path.join(home,'sessions');
    this.tasks = new Map();
    this.checked = new Set();
    this.names = new Map();
    this.indexSize = -1;
  }
  scan() {
    let dirty = false;
    if (fs.existsSync(this.root)) {
      for (const rel of fs.readdirSync(this.root, { recursive:true })) {
        const m = /^\d{4}[\\/]\d\d[\\/]\d\d[\\/]rollout-.*-([a-f0-9-]{36})\.jsonl$/i.exec(rel);
        if (!m || this.checked.has(rel)) continue;
        const file = path.join(this.root, rel);
        try {
          const match = belongs(file, this.workspace);
          if (match === null) continue;
          this.checked.add(rel);
          if (match) {
            this.tasks.set(m[1],new Task(m[1],file,this.workspace));
            dirty = true;
          }
        } catch { /* A session can be archived during discovery. */ }
      }
    }
    const idx = path.join(this.home,'session_index.jsonl');
    if (fs.existsSync(idx)) {
      const size = fs.statSync(idx).size;
      if (dirty || size !== this.indexSize) {
        this.names.clear();
        for (const line of fs.readFileSync(idx,'utf8').split('\n')) {
          if (!line) continue;
          try {
            const p = JSON.parse(line);
            if (this.tasks.has(p.id)) this.names.set(p.id, short(p.thread_name));
          } catch { /* tolerate an unfinished last line */ }
        }
        this.indexSize = size;
        dirty = true;
      }
    }
    return dirty;
  }
  refresh(discover = false) {
    let dirty = discover && this.scan();
    for (const [id, task] of this.tasks) {
      try {
        if (task.update()) dirty = true;
      } catch (e) {
        if (e.code === 'ENOENT') {
          this.checked.delete(path.relative(this.root,task.file));
          this.tasks.delete(id);
          dirty = true;
        }
      }
    }
    if (dirty) this.emit('change');
  }
  list() {
    return Array.from(this.tasks.values()).filter(t=>t.title).map(t=>t.info(this.names.get(t.id)))
      .sort((a,b)=>Number(b.state==='running')-Number(a.state==='running') || b.at-a.at);
  }
  start() {
    this.refresh(true);
    let tick = 0;
    this.timer = setInterval(()=>{
      try { this.refresh(++tick%6===0); }
      catch (e) { console.error('读取任务失败', e.code); }
    },650);
  }
  close() { clearInterval(this.timer); }
}
module.exports = { TaskStore, Task, visibleItem, short, normal };
