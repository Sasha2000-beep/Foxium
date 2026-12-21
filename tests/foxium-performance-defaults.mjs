import {launch} from './browser.mjs';
import assert from 'node:assert/strict';

const binary=process.argv[2];
assert(binary,'Usage: node foxium-performance-defaults.mjs <Foxium.exe>');
for(const mode of ['default','custom','opt-out']){
  let browser;
  try{
    const options=mode==='custom'?{features:'Prewarm',disabled:['MemoryPurgeInBackground'],extraFlags:['--js-flags=--memory-pool-timeout=8']}:mode==='opt-out'?{extraFlags:['--disable-foxium-performance-defaults']}:{};
    browser=await launch({binary,...options,offline:true});
    const {commandLine}=await browser.call('SystemInfo.getInfo');
    assert(commandLine.includes('--disable-field-trial-config'));
    if(mode==='default'){
      assert(commandLine.includes('ProcessPerSiteUpToMainFrameThreshold:'));
      assert(commandLine.includes('MemoryPurgeInBackground:'));
      assert(commandLine.includes('ReleaseResourceDecodedDataOnMemoryPressure'));
      assert(commandLine.includes('--cppgc-decommit-free-memory'));
    }else if(mode==='custom'){
      const disabled=commandLine.match(/--disable-features=([^\s"]+)/)?.[1]||'';
      const enabled=commandLine.match(/--enable-features=([^\s"]+)/)?.[1]||'';
      assert(!disabled.split(',').includes('Prewarm'));
      assert(enabled.split(',').includes('Prewarm'));
      assert(!enabled.includes('MemoryPurgeInBackground:'));
      assert(disabled.split(',').includes('MemoryPurgeInBackground'));
      assert(commandLine.includes('--memory-pool-timeout=8'));
      assert(!commandLine.includes('--cppgc-decommit-free-memory'));
    }else{
      assert(!commandLine.includes('ProcessPerSiteUpToMainFrameThreshold:'));
      assert(!commandLine.includes('--cppgc-decommit-free-memory'));
    }
    console.log('PASS: startup performance defaults',mode);
  }finally{if(browser)await browser.close();}
}
