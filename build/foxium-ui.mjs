// Apply branding after GRIT has resolved translations and before release tests.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const dir=path.join(process.argv[2],'locales');
const apply=process.argv[3]==='--apply';
const backup=path.join(path.dirname(process.argv[2]),'FoxiumLocaleBackups');
const names=new Map(fs.readFileSync(path.join(dir,'en-US.pak.info'),'utf8').split(/\r?\n/).map(line=>{
  const [name,id]=line.split(',');
  return [+id,name];
}));
function brand(id,s){
  const key=names.get(id);
  if(key==='IDS_ABOUT_VERSION_COPYRIGHT'||key==='IDS_SETTINGS_GLIC_INLINE_CUE_MENU_PREVIEW_TEXT')return s;
  return s.replace(/<a\b[^>]*>Chromium<\/a>|<[^>]+>|https?:\/\/[^\s<>]+|Chromium Authors|Chromium(?: OS|OS)|Chromium|Хромиум/g,
    word=>word==='Chromium'||word==='Хромиум'?'Foxium':word);
}
function transform(b){
  assert.equal(b.readUInt32LE(0),5);
  const n=b.readUInt16LE(8), aliases=b.readUInt16LE(10);
  if(!n)return [b,0];
  assert.equal(b[4],1);
  const offset=i=>b.readUInt32LE(14+i*6);
  assert.equal(offset(0),12+(n+1)*6+aliases*4);
  assert.equal(offset(n),b.length);
  const header=Buffer.from(b.subarray(0,offset(0)));
  const parts=[header];
  let pos=header.length,count=0;
  for(let i=0;i<n;i++){
    assert(offset(i)<=offset(i+1));
    const raw=b.subarray(offset(i),offset(i+1));
    const s=raw.toString();
    const result=brand(b.readUInt16LE(12+i*6),s);
    let data=raw;
    if(result!==s){
      assert(Buffer.from(s).equals(raw));
      data=Buffer.from(result);
      count++;
    }
    parts.push(data);
    pos+=data.length;
    header.writeUInt32LE(pos,14+(i+1)*6);
  }
  return [Buffer.concat(parts),count];
}
let packs=0,changed=0,total=0;
const updates=[];
for(const name of fs.readdirSync(dir).filter(x=>x.endsWith('.pak'))){
  const file=path.join(dir,name), b=fs.readFileSync(file);
  const [data,count]=transform(b);
  if(b.length>18)packs++;
  if(!count)continue;
  assert.equal(transform(data)[1],0);
  updates.push({file,name,b,data});
  changed++;
  total+=count;
}
if(apply&&changed){
  fs.mkdirSync(backup,{recursive:true});
  for(const {file,name,b,data} of updates){
    const original=path.join(backup,createHash('sha256').update(b).digest('hex')+'-'+name);
    if(!fs.existsSync(original))fs.writeFileSync(original,b,{flag:'wx'});
    assert(fs.readFileSync(original).equals(b));
    const temp=file+'.foxium-'+process.pid;
    fs.writeFileSync(temp,data,{flag:'wx'});
    assert(fs.readFileSync(temp).equals(data));
    fs.renameSync(temp,file);
  }
}
console.log({apply,packs,changed,total});
