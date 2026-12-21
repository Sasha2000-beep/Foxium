import {launch} from './browser.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const binary=process.argv[2];
const report=process.argv[3];
assert(binary && report, 'Usage: node foxium-video-preference.mjs <Foxium.exe> <report.json>');
const results=[];
const origins=['https://www.youtube.com','https://m.youtube.com','https://www.twitch.tv','https://example.com','https://youtube.com.example.com'];
for(const enabled of [false,true]){
  let browser;
  try{
    browser=await launch({binary,gui:false,features:enabled?'FoxiumPreferHardwareVideo':undefined});
    const page=browser.tab;
    await page.send('Fetch.enable',{patterns:[{urlPattern:'*',resourceType:'Document'}]});
    browser.onEvent('Fetch.requestPaused',event=>{
      page.send('Fetch.fulfillRequest',{
        requestId:event.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
        body:Buffer.from('<!doctype html><title>Foxium codec test</title>').toString('base64')
      }).catch(()=>{});
    });
    for(const origin of origins){
      await page.navigate(origin+'/foxium-codec-test');
      const actual=await page.evaluate(`(async()=>{
        const av1='video/mp4; codecs="av01.0.08M.08"';
        const h264='video/mp4; codecs="avc1.640028"';
        const vp9='video/webm; codecs="vp09.00.51.08"';
        const info=await navigator.mediaCapabilities.decodingInfo({type:'media-source',video:{contentType:av1,width:1920,height:1080,bitrate:5000000,framerate:30}});
        return {origin:location.origin,av1:MediaSource.isTypeSupported(av1),h264:MediaSource.isTypeSupported(h264),vp9:MediaSource.isTypeSupported(vp9),av1Capability:info.supported,fileAv1:document.createElement('video').canPlayType(av1)};
      })()`);
      assert.equal(actual.origin,origin);
      const limited=enabled&&['https://www.youtube.com','https://m.youtube.com'].includes(origin);
      assert.equal(actual.av1,!limited);
      assert.equal(actual.av1Capability,!limited);
      assert(actual.h264&&actual.vp9&&actual.fileAv1,'Other codecs must remain available');
      results.push({enabled,...actual});
      console.log('PASS',enabled,origin,JSON.stringify(actual));
    }
  }finally{if(browser)await browser.close();writeFileSync(report,JSON.stringify(results,null,2));}
}
