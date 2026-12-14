'use strict';
const {mime}=require('./media');
let sharp;
try{sharp=require('sharp');}catch{}
const MB=1024*1024;
const limits={count:8,each:12*MB,total:24*MB,edge:3072};
const failure=(message,status=400)=>Object.assign(new Error(message),{status,public:true});

// Only accept bytes from this paired request, never a client-supplied path or remote URL.
async function parseSubmission(req,multipart){
  const max=multipart?limits.total+192*1024:140000;
  const tooLarge=()=>failure(multipart?'一条消息的图片合计不能超过 24 MB。':'消息过长。',413);
  if(Number(req.headers['content-length'])>max)throw tooLarge();
  let length=0;
  const chunks=[];
  for await(const chunk of req){
    if((length+=chunk.length)>max)throw tooLarge();
    chunks.push(chunk);
  }
  let text,images=[];
  try{
    if(multipart){
      const form=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData();
      text=form.get('message');
      images=form.getAll('images');
      if(typeof text!=='string'||Buffer.byteLength(text)>140000||!images.length||
        [...form.keys()].some(name=>name!=='images'&&name!=='message'))throw failure('图片消息格式不正确。');
    }else text=Buffer.concat(chunks).toString('utf8');
    const body=JSON.parse(text);
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.hasOwn(body,'images'))throw failure('消息格式不正确。');
    return {...body,images};
  }catch(e){
    if(e.public)throw e;
    throw failure('无法读取这条消息，请重新选择图片。');
  }
}

async function prepareImages(images){
  if(!Array.isArray(images)||images.length>limits.count)throw failure('每条消息最多附加 8 张图片。');
  let total=0;
  for(const file of images){
    if(!file||typeof file.arrayBuffer!=='function'||!file.size)throw failure('图片为空或无法读取。');
    if(file.size>limits.each)throw failure('单张图片不能超过 12 MB。',413);
    if((total+=file.size)>limits.total)throw failure('图片合计不能超过 24 MB。',413);
  }
  const out=[];
  let bytes=0;
  for(const file of images){
    let raw=Buffer.from(await file.arrayBuffer());
    const type=mime(raw);
    if(!type)throw failure('无法识别图片，请选择 JPG、PNG 或 WebP 文件。',415);
    if(sharp){
      try{
        const image=sharp(raw,{animated:false,limitInputPixels:64*1000*1000,failOn:'error'})
          .rotate().resize({width:limits.edge,height:limits.edge,fit:'inside',withoutEnlargement:true});
        // Auto-orient before removing camera metadata. Preserve screenshot text and transparency.
        if(type==='image/png'&&raw.length<=4*MB){
          raw=await image.png({compressionLevel:4}).toBuffer();
          if(raw.length>5*MB)raw=await sharp(raw).webp({quality:94,effort:2}).toBuffer();
        }else if(type==='image/jpeg')raw=await image.jpeg({quality:92,mozjpeg:false}).toBuffer();
        else raw=await image.webp({quality:94,effort:2}).toBuffer();
      }catch{throw failure('图片解码失败或分辨率过高，请换成 JPG 或 PNG 后重试。',415);}
    }else if(!['image/png','image/jpeg','image/webp'].includes(type)){
      throw failure('请转成 JPG、PNG 或 WebP 后再发送。',415);
    }
    if((bytes+=raw.length)>limits.total)throw failure('处理后的图片过大，请分次发送。',413);
    out.push({type:'image',url:'data:'+mime(raw)+';base64,'+raw.toString('base64')});
  }
  return out;
}
module.exports={limits,parseSubmission,prepareImages};
