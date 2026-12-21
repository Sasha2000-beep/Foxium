import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

export const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const work=resolve(process.env.QUARTZ_TEST_ROOT || join(root,'..','..','work','runs'));
export const exe=join(root,'chrome-win','chrome.exe');
export const wait=delay;
export async function until(fn,timeout=8000){
  const end=Date.now()+timeout;
  do{const result=await fn();if(result)return result;await delay(120)}while(Date.now()<end);
  throw Error('Condition timed out after '+timeout+' ms');
}

// A private child process pipe. No listening port, no existing browser session.
export const collectionTimers='--gc-memory-reducer-start-delay-ms=6000 --memory-reducer-delay-ms=3000 --memory-pool-timeout=3';
export const reclaimFlags=collectionTimers+' --cppgc-decommit-free-memory';
export const relaxedTimers='--gc-memory-reducer-start-delay-ms=6000 --memory-pool-timeout=3 --cppgc-decommit-free-memory';
export async function launch({binary=exe,extension,offline=false,lang='ru',gui=false,prepare,fixture=false,features,browserOnly=false,classicDiscard=false,disabled=[],earlyReclaim=false,decommit=false,relaxed=false,benchmarkProfile,extraFlags=[],backgroundNetworking=false}={}){
  mkdirSync(work,{recursive:true});
  if(benchmarkProfile!==undefined&&!/^cpu-[a-zA-Z0-9]{6}$/.test(benchmarkProfile))throw Error('Invalid test profile');
  const profile=benchmarkProfile?join(work,benchmarkProfile):mkdtempSync(join(work,'profile-'));
  if(prepare)prepare(profile);
  const flags=['--no-first-run','--no-default-browser-check',
    '--user-data-dir='+profile,'--lang='+lang,'--remote-debugging-pipe'];
  if(!backgroundNetworking)flags.push('--disable-background-networking');
  if(process.env.FOXIUM_TEST_PRODUCTION_DEFAULTS === '1') flags.push('--disable-field-trial-config');
  flags.push(...extraFlags);
  if(!gui)flags.push('--headless');
  if(fixture)flags.push('--no-proxy-server','--host-resolver-rules=MAP *.test 127.0.0.1, MAP * ~NOTFOUND');
  else if(offline)flags.push('--host-resolver-rules=MAP * ~NOTFOUND');
  if(features)flags.push('--enable-features='+features);
  // Only collection scheduling and release of free pages. No heap caps.
  if(relaxed)flags.push('--js-flags='+relaxedTimers);
  else if(earlyReclaim)flags.push('--js-flags='+(decommit?reclaimFlags:collectionTimers));
  const off=new Set(disabled);
  if(classicDiscard || (process.env.QUARTZ_CLASSIC_DISCARD==='1' &&
      /[\\/]QuartzRelease[\\/]Foxium\.exe$/i.test(binary)))off.add('WebContentsDiscard');
  if(off.size)flags.push('--disable-features='+[...off].join(','));
  if(extension)flags.push('--load-extension='+resolve(extension));
  flags.push('about:blank');
  const start=performance.now();
  const child=spawn(binary,flags,{stdio:['ignore','ignore','pipe','pipe','pipe'],windowsHide:true});
  let id=0,buffer='',errors='';
  const pending=new Map();
  const events=new Map();
  function onEvent(method,handler){events.set(method,handler)}
  child.stderr.setEncoding('utf8').on('data',d=>{errors=(errors+d).slice(-60000)});
  child.stdio[4].setEncoding('utf8').on('data',d=>{
    buffer+=d;
    for(let i;(i=buffer.indexOf('\0'))>=0;){
      const part=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!part)continue;
      const msg=JSON.parse(part), task=pending.get(msg.id);
      if(!task){events.get(msg.method)?.(msg.params,msg.sessionId);continue}
      pending.delete(msg.id);
      clearTimeout(task.timer);
      if(msg.error)task.reject(Error(msg.error.message));else task.resolve(msg.result);
    }
  });
  const fail=err=>{for(const t of pending.values()){clearTimeout(t.timer);t.reject(err)}pending.clear()};
  child.on('error',fail);child.stdio[3].on('error',fail);
  child.on('exit',code=>fail(Error('Exit code '+code)));
  function call(method,params={},sessionId,ms=16000){
    return new Promise((ok,no)=>{
      if(child.exitCode!==null)return no(Error('Process closed'));
      const key=++id;
      const timer=setTimeout(()=>{pending.delete(key);no(Error('Timeout '+method))},ms);
      pending.set(key,{resolve:ok,reject:no,timer});
      child.stdio[3].write(JSON.stringify({id:key,method,params,sessionId})+'\0');
    });
  }
  async function close(){
    if(child.exitCode===null){
      const end=once(child,'exit');
      await call('Browser.close',{},undefined,3500).catch(()=>{});
      if(child.exitCode===null){
        const timer=setTimeout(()=>{if(child.exitCode===null)child.kill()},6000);
        await end.finally(()=>clearTimeout(timer));
      }
    }
    return child.exitCode;
  }
  const targets=async()=> (await call('Target.getTargets')).targetInfos;
  async function page(targetId) {
    if(!targetId)({targetId}=await call('Target.createTarget',{url:'about:blank'}));
    const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
    const send=(method,params)=>call(method,params,sessionId);
    async function evaluate(expression){
      const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
      return result.value;
    }
    async function navigate(url,timeout=12000){
      const result=await send('Page.navigate',{url});
      if(result.errorText)throw Error(result.errorText);
      await until(async()=>{try{return await evaluate("location.href!=='about:blank' && document.readyState==='complete'")}catch{return false}},timeout);
      return evaluate('({url:location.href,title:document.title,lang:document.documentElement.lang})');
    }
    return {send,evaluate,navigate,targetId,detach:()=>call('Target.detachFromTarget',{sessionId})};
  }
  try{
    const version=await call('Browser.getVersion');
    const first=await until(async()=>(await targets()).find(x=>x.type==='page' && x.url==='about:blank'));
    const tab=browserOnly?null:await page(first.targetId);
    if(tab)await tab.evaluate('1+1');
    return {profile,version,tab,firstId:first.targetId,page,call,targets,close,onEvent,errors:()=>errors,pid:child.pid,readyMs:Math.round(performance.now()-start)};
  }catch(e){await close();throw Error(e.message+' '+errors.slice(-900))}
}
