'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {fileURLToPath}=require('node:url');
const {randomBytes,createHmac}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
let sharp;
try{sharp=require('sharp');}catch{} // An unpacked, dependency-free copy can still render originals at thumbnail size.

const limit=32*1024*1024;
const ext=/\.(?:png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i;
const unavailable='/api/media/missing';
const thumbCacheLimit=12*1024*1024;
function mime(b) {
  if(b.length<12)return;
  if(b.readUInt32BE(0)===0x89504e47&&b.readUInt32BE(4)===0x0d0a1a0a)return 'image/png';
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(/^GIF8[79]a/.test(b.toString('ascii',0,6)))return 'image/gif';
  if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
  if(b.toString('ascii',4,8)==='ftyp'){
    const brand=b.toString('ascii',8,12);
    if(['avif','avis'].includes(brand))return 'image/avif';
    if(['heic','heix','hevc','hevx'].includes(brand))return 'image/heic';
    if(['mif1','msf1'].includes(brand))return 'image/heif';
  }
  if(b.toString('ascii',0,2)==='BM')return 'image/bmp';
}
function within(root,file){
  const rest=path.relative(root,file);
  return rest && !path.isAbsolute(rest) && rest!=='..' && !rest.startsWith('..'+path.sep);
}
function diskName(s,root) {
  if(typeof s!=='string'||!s||s.length>4096)return;
  try{
    if(/^file:/i.test(s)){
      const u=new URL(s);
      if(u.hostname)return;
      s=fileURLToPath(u);
    }else if(/%[0-9a-f]{2}/i.test(s))s=decodeURIComponent(s);
    if(process.platform==='win32'&&/^\/[a-z]:\//i.test(s))s=s.slice(1);
    if(/^[\\/]{2}|[\x00-\x1f]/.test(s)||s.replace(/^[a-z]:[\\/]/i,'').includes(':')||!ext.test(s))return;
    const file=path.resolve(root,s);
    if(!/^[\\/]{2}/.test(file))return file;
  }catch{}
}
function inlineBytes(s){
  if(typeof s!=='string'||s.length>limit*1.4)return;
  const data=s.replace(/^data:image\/[\w+.-]+;base64,/i,'');
  if(!/^[a-z\d+/\r\n]+=*$/i.test(data))return;
  const b=Buffer.from(data,'base64');
  if(b.length<=limit&&mime(b))return b;
}

// Only indexed, visible conversation images are addressable. No request accepts a path.
class MediaIndex{
  constructor(){
    this.key=randomBytes(32);
    this.records=new Map();
    this.bytes=0;
    this.thumbnails=new Map();
    this.thumbnailBytes=0;
    this.pending=new Map();
    this.busy=0;
    this.queue=[];
  }
  async thumbnail(key,read){
    if(!sharp)return;
    const hit=this.thumbnails.get(key);
    if(hit){
      this.thumbnails.delete(key);
      this.thumbnails.set(key,hit);
      return hit;
    }
    if(this.pending.has(key))return this.pending.get(key);
    // Bound full image buffers and decode work even when a long thread opens on several devices.
    const make=async()=>{
      if(this.busy>=2)await new Promise(resolve=>this.queue.push(resolve));
      else this.busy++;
      try{
        const bytes=await read();
        const result=await sharp(bytes,{limitInputPixels:64000000,animated:false})
          .rotate().resize({width:512,height:240,fit:'inside',withoutEnlargement:true})
          .webp({quality:82,effort:2}).toBuffer();
        this.thumbnails.set(key,result);
        this.thumbnailBytes+=result.length;
        while(this.thumbnailBytes>thumbCacheLimit||this.thumbnails.size>512){
          const oldest=this.thumbnails.keys().next().value;
          this.thumbnailBytes-=this.thumbnails.get(oldest).length;
          this.thumbnails.delete(oldest);
        }
        return result;
      }catch{
        // Fall back to the validated original for unsupported codecs.
      }finally{
        if(this.queue.length)this.queue.shift()();
        else this.busy--;
      }
    };
    const pending=make().finally(()=>this.pending.delete(key));
    this.pending.set(key,pending);
    return pending;
  }
  remember(thread,root,{file,inline,scoped=false}){
    const resolved=diskName(file,root);
    const source=resolved&&(!scoped||within(root,resolved))?resolved:null;
    const bytes=inlineBytes(inline);
    if(!source&&!bytes)return unavailable;
    const id=createHmac('sha256',this.key).update(JSON.stringify([thread,root,source,scoped])).update(bytes||'').digest('base64url');
    const old=this.records.get(id);
    if(old)this.records.delete(id);
    else this.bytes+=bytes?.length||0;
    this.records.set(id,old||{thread,file:source,root:scoped?root:null,bytes});
    while(this.records.size>4096||this.bytes>96*1024*1024){
      const oldest=this.records.keys().next().value;
      this.bytes-=this.records.get(oldest).bytes?.length||0;
      this.records.delete(oldest);
    }
    return '/api/media/'+id;
  }
  images(thread,root,item){
    const out=[];
    const add=(alt,file,inline)=>out.push({alt,src:this.remember(thread,root,{file,inline})});
    switch(item.type){
      case 'userMessage':case 'UserMessage':
        if(Array.isArray(item.content))for(const part of item.content){
          if(['localImage','local_image'].includes(part.type))add('上传的图片',part.path);
          if(part.type==='image')add('上传的图片',/^file:/i.test(part.url)?part.url:null,part.url);
        }
        break;
      case 'imageView':case 'ImageView':case 'ViewImage':add('查看的图片',item.path);break;
      case 'imageGeneration':case 'ImageGeneration':
        add('生成的图片',item.savedPath||item.saved_path,item.result);break;
      case 'mcpToolCall':case 'McpToolCall':
        if(Array.isArray(item.result?.content))for(const part of item.result.content){
          if(part?.type==='image')add('工具返回的图片',null,part.data);
        }
        break;
      case 'dynamicToolCall':case 'DynamicToolCall':
        for(const part of item.contentItems||[]){
          if(part?.type==='inputImage')add('工具返回的图片',null,part.imageUrl);
        }
        break;
    }
    return out;
  }
  markdown(thread,root,text){
    if(!text.includes('!['))return text;
    let fence='';
    return text.split('\n').map(line=>{
      const marker=/^\s*([~]{3,}|\x60{3,})/.exec(line)?.[1];
      if(marker){if(!fence)fence=marker;else if(marker.startsWith(fence))fence='';return line;}
      if(fence)return line;
      return line.replace(/\x60[^\x60]*\x60|!\[([^\]\n]*)\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))*)\)/g,(match,alt,raw)=>{
        if(!raw)return match;
        const ref=raw.trim().replace(/\s+["'][^"']*["']$/,'').replace(/^<|>$/g,'');
        if(/^https?:\/\//i.test(ref))return match;
        const source=/^data:image\//i.test(ref)?{inline:ref}:{file:ref,scoped:true};
        return '!['+alt+']('+this.remember(thread,root,source)+')';
      });
    }).join('\n');
  }
  async serve(id,tasks,res,thumb=false){
    const r=this.records.get(id);
    if(!r||!tasks.has(r.thread))return false;
    const respond=bytes=>{
      if(!bytes||res.destroyed)return false;
      res.writeHead(200,{'Content-Type':mime(bytes),'Content-Length':bytes.length});
      res.end(bytes);
      return true;
    };
    let fd;
    try{
      if(r.file){
        const canonical=await fs.realpath(r.file);
        if(/^[\\/]{2}/.test(canonical)||!ext.test(canonical))return false;
        if(r.root&&!within(await fs.realpath(r.root),canonical))return false;
        fd=await fs.open(canonical,'r');
        const stat=await fd.stat(),size=stat.size;
        if(!stat.isFile()||size<=0||size>limit)return false;
        const header=Buffer.alloc(16);
        await fd.read(header,0,16,0);
        const type=mime(header);
        if(!type)return false;
        if(thumb){
          const key=[id,stat.ino,stat.mtimeMs,size].join('/');
          const preview=await this.thumbnail(key,async()=>{
            const buf=Buffer.alloc(size);
            let offset=0;
            while(offset<size){
              const {bytesRead}=await fd.read(buf,offset,size-offset,offset);
              if(!bytesRead)throw new Error('Incomplete image');
              offset+=bytesRead;
            }
            return buf;
          });
          if(preview)return respond(preview);
        }
        res.writeHead(200,{'Content-Type':type,'Content-Length':size});
        await pipeline(fd.createReadStream({start:0,end:size-1,autoClose:false}),res);
        return true;
      }
    }catch{
      if(res.headersSent||res.destroyed){res.destroy();return true;}
    }finally{if(fd)await fd.close().catch(()=>{});}
    if(!r.bytes)return false;
    const preview=thumb?await this.thumbnail(id,()=>r.bytes):null;
    return respond(preview||r.bytes);
  }
}
module.exports={MediaIndex,mime};
