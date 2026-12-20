import {launch,until,root} from './browser.mjs';
import {activeOptions} from './active-profile.mjs';
import {realOptions} from './real-profile.mjs';
import {balanced,compact} from './cpu-profile.mjs';
import {writeFileSync,existsSync,readFileSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname,join} from 'node:path';
import assert from 'node:assert/strict';

const profile={'--real':realOptions,'--active':activeOptions,'--balanced':balanced,'--compact':compact}[process.argv[4]];
assert(process.argv.length===(profile?5:4),'Usage: node native-smoke.mjs <path to Foxium.exe or chrome.exe> <report.json> [--active|--real|--balanced|--compact]');
const binary=realpathSync(process.argv[2]), report=resolve(process.argv[3]);
assert(/(?:chrome|Foxium)\.exe$/i.test(binary)&&/\.json$/i.test(report));
assert(existsSync(join(dirname(binary),'chrome.dll')));
const key=path=>realpathSync(path).toLowerCase();
const result={
  date:new Date().toISOString(),
  binary,source: existsSync(join(root,'chrome-win','chrome.exe')) && key(binary)===key(join(root,'chrome-win','chrome.exe'))?'prebuilt-snapshot':'explicit-binary',
  sha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),
  sessions:[]
};
for(const lang of ['ru','en-US']){
  let b;
  const session={lang,ok:false};
  result.sessions.push(session);
  try{
    b=await launch({binary,lang,offline:true,...(profile ? {...profile,classicDiscard:true} : {})});
    session.version=b.version.product;
    session.readyMs=b.readyMs;
    assert.equal(b.version.product.split('/')[1],'161.0.8219.4');
    const page=b.tab;
    const version=await page.navigate('chrome://version/');
    assert.equal(version.url,'chrome://version/');
    assert(version.lang.startsWith(lang.split('-')[0]));
    const paths=await until(async()=>{
      const v=await page.evaluate("['executable_path','profile_path'].map(id=>document.getElementById(id)?.innerText.trim())");
      return v.every(Boolean)?v:false;
    });
    assert.equal(key(paths[0]),key(binary));
    assert.equal(key(dirname(paths[1])),key(b.profile));
    session.correctBinary=true;
    session.separateProfile=true;
    const metadata=await b.call('SystemInfo.getInfo');
    session.gpu={name:metadata.gpu.devices[0].deviceString,
      sandboxed:metadata.gpu.auxAttributes?.sandboxed,
      compositing:metadata.gpu.featureStatus?.gpu_compositing};
    assert.equal(session.gpu.sandboxed,true);
    const flags=metadata.commandLine||'';
    assert(!/--(no-sandbox|disable-gpu-sandbox|disable-site-isolation-trials|ignore-certificate-errors|disable-web-security)\b/.test(flags));
    session.internalPages=[];
    for(const url of ['chrome://extensions/','chrome://settings/performance','chrome://downloads/','chrome://history/','chrome://bookmarks/']){
      const p=await b.page();
      const meta=await p.navigate(url);
      assert.equal(meta.url,url);
      assert(meta.lang.startsWith(lang.split('-')[0])&&meta.title);
      session.internalPages.push(meta);
      if(url==='chrome://extensions/')await until(()=>p.evaluate("!!document.querySelector('extensions-manager')?.shadowRoot?.querySelector('extensions-item-list')"));
      await p.detach();
    }
    const test=await b.page();
    const meta=await test.navigate('data:text/html,'+encodeURIComponent('<!doctype html><title>engine</title><p id="a">123</p>'));
    assert.equal(meta.title,'engine');
    session.wasmAndJS=await test.evaluate("document.getElementById('a').textContent==='123' && WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0]))");
    assert(session.wasmAndJS);
    session.webgl2=await test.evaluate("!!document.createElement('canvas').getContext('webgl2')");
    const {processInfo}=await b.call('SystemInfo.getProcessInfo');
    session.types=[...new Set(processInfo.map(x=>x.type))];
    for(const type of ['renderer','GPU','network.mojom.NetworkService'])assert(session.types.includes(type),type+' missing');
    assert(!/Sandbox cannot access|Network service crashed/.test(b.errors()));
    session.ok=true;
  }catch(e){session.error=e.message; process.exitCode=1}
  finally{
    if(b)session.exit=await b.close();
    if(session.exit!==0){session.ok=false;process.exitCode=1}
    writeFileSync(report,JSON.stringify(result,null,2));
    console.log(lang,session.ok,session.error||session.version);
  }
}
