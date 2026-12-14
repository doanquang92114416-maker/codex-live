'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const generate=promisify(crypto.generateKeyPair);
const day=86400000;

async function pair(){
  return generate('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},
    publicKeyEncoding:{type:'spki',format:'pem'}});
}
async function issue(ips){
  if(!ips.length)throw Error('No local network');
  const forge=require('node-forge');
  const {pki,md}=forge;
  const [issuer,server]=await Promise.all([pair(),pair()]);
  const serial=()=>'01'+crypto.randomBytes(15).toString('hex');
  const name='Codex Live '+crypto.randomBytes(4).toString('hex').toUpperCase();
  const root=pki.createCertificate(),leaf=pki.createCertificate();
  const subject=[{name:'commonName',value:name}];
  for(const certificate of [root,leaf]){
    certificate.serialNumber=serial();
    certificate.validity.notBefore=new Date(Date.now()-300000);
    certificate.validity.notAfter=new Date(Date.now()+day*(certificate===root?380:360));
    certificate.setIssuer(subject);
  }
  root.publicKey=pki.publicKeyFromPem(issuer.publicKey);
  root.setSubject(subject);
  root.setExtensions([
    {name:'basicConstraints',cA:true,critical:true,pathLenConstraint:0},
    {name:'keyUsage',critical:true,keyCertSign:true,cRLSign:true},
    {name:'subjectKeyIdentifier'}
  ]);
  const key=pki.privateKeyFromPem(issuer.privateKey);
  root.sign(key,md.sha256.create());
  leaf.publicKey=pki.publicKeyFromPem(server.publicKey);
  leaf.setSubject([{name:'commonName',value:ips[0]}]);
  leaf.setExtensions([
    {name:'basicConstraints',cA:false,critical:true},
    {name:'keyUsage',digitalSignature:true,keyEncipherment:true,critical:true},
    {name:'extKeyUsage',serverAuth:true},
    {name:'subjectAltName',altNames:ips.map(ip=>({type:7,ip}))},
    {name:'subjectKeyIdentifier'},
    {name:'authorityKeyIdentifier',keyIdentifier:root.generateSubjectKeyIdentifier().getBytes()}
  ]);
  leaf.sign(key,md.sha256.create());
  // Only the server leaf signing key survives issuance. Never export or persist
  // the private CA key. A network address change therefore needs a new root.
  return {name,ca:pki.certificateToPem(root),cert:pki.certificateToPem(leaf),key:server.privateKey};
}

function describe(data){
  const ca=new crypto.X509Certificate(data.ca),leaf=new crypto.X509Certificate(data.cert);
  if(!ca.ca||leaf.ca||!leaf.verify(ca.publicKey)||!leaf.checkPrivateKey(crypto.createPrivateKey(data.key)))throw Error('Bad certificate');
  return {name:data.name,fingerprint:ca.fingerprint256,expires:Date.parse(leaf.validTo),der:ca.raw,
    supports:ip=>!!leaf.checkIP(ip)&&Date.parse(leaf.validTo)>Date.now()};
}
class LocalHttps {
  constructor(dir,networks,port,listen){
    this.file=dir&&path.join(dir,'lan-https-v3.json');
    this.networks=networks;
    this.port=port;
    this.listen=listen;
    this.running=[];
  }
  async restore(){
    if(this.file&&fs.existsSync(this.file)){
      try{await this.activate(JSON.parse(fs.readFileSync(this.file,'utf8')));}
      catch{this.warning='无法启动已有的 HTTPS 地址。请检查证书和 HTTPS 端口。';}
    }
  }
  info(){
    const {name,fingerprint,expires}=this.details||{};
    return {name,fingerprint,expires,port:this.port,warning:this.warning,
      networks:this.running.map(n=>n.ip),available:this.networks.length>0};
  }
  async start(){
    if(this.busy)return this.busy;
    if(this.running.length===this.networks.length&&this.details&&this.details.expires>Date.now()+day*14)return this.info();
    this.busy=this.create().finally(()=>{this.busy=null;});
    return this.busy;
  }
  async create(){
    const data=await issue(this.networks.map(n=>n.ip));
    if(this.closed)throw Error('Closed');
    if(this.file){
      const tmp=this.file+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flush:true});
      fs.renameSync(tmp,this.file);
    }
    await this.activate(data);
    return this.info();
  }
  async activate(data){
    this.details=describe(data);
    for(const network of this.networks){
      if(!this.details.supports(network.ip))continue;
      const existing=this.running.find(r=>r.ip===network.ip);
      const options={cert:data.cert,key:data.key,minVersion:'TLSv1.2'};
      if(existing){existing.server.setSecureContext(options);continue;}
      try{
        const server=await this.listen(network.ip,options,this.port);
        this.port=server.address().port;
        this.running.push({ip:network.ip,server});
      }catch{this.warning='HTTPS 端口已被占用或网络不可用。';}
    }
    if(!this.running.length)this.warning||='网络地址已变化或证书已到期，请重新生成。';
    else if(this.running.length===this.networks.length)this.warning='';
  }
}
module.exports={LocalHttps,issue,describe};
