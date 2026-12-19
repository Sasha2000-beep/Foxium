import {launch} from './browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const script=readFileSync(process.argv[3],'utf8').split('kServiceCard[] = uR"FOX(')[1].split(')FOX"')[0];
const cases=[["vk.ru","id=\"top_profile_link\""],["www.reddit.com","id=\"USER_DROPDOWN_ID\""],["x.com","data-testid=\"SideNav_AccountSwitcher_Button\""],["mail.ru","data-testid=\"account-menu\""],["ok.ru","class=\"toolbar_ucard\""],["discord.com","class=\"panels\""],["github.com","data-login=\"Demo\""],["account.microsoft.com","id=\"mectrl_main_trigger\""],["www.twitch.tv","data-a-target=\"user-menu-toggle\""],["store.steampowered.com","id=\"global_actions\""],["open.spotify.com","data-testid=\"user-widget-link\""],["account.apple.com","data-testid=\"account-header\""]];
const b=await launch({binary:process.argv[2],offline:true});
try{
for(const [host,attr] of cases){
const parse=html=>b.tab.evaluate('document.body.innerHTML='+JSON.stringify('<article><img alt="Other">other@example.org</article>'+html)+';((location)=>'+script+')(new URL("https://'+host+'/"))');
const raw='<section '+attr+'><div class="avatarWrapper"><img width="30" height="30" alt="Demo" src="https://example.org/a.png"><span id="account_pulldown">Demo</span>EMAIL</div></section>';
const html=host==='github.com'?raw.replaceAll('section','button'):raw;
const sites={"vk.ru":"userapi.com","www.reddit.com":"redditstatic.com","x.com":"pbs.twimg.com","mail.ru":"imgsmail.ru","ok.ru":"okcdn.ru","discord.com":"cdn.discordapp.com","github.com":"avatars.githubusercontent.com","account.microsoft.com":"live.com","www.twitch.tv":"static-cdn.jtvnw.net","store.steampowered.com":"steamstatic.com","open.spotify.com":"scdn.co","account.apple.com":"icloud.com"};
const img='https://'+sites[host]+'/test.png';
const mock=html.replace('https://example.org/a.png',img).replace('EMAIL','');
assert.equal((await parse(mock)).photo,img);
assert.equal((await parse(html.replace('EMAIL',''))).photo,'');
assert.equal(await parse(''),null);
assert.equal((await parse(html.replace('EMAIL',''))).email,'');
const card=await parse(html.replace('EMAIL','<span>test@example.org</span>'));
assert.equal(card.name,'Demo');assert.equal(card.email,'test@example.org');
console.log(host,'OK');
}
}finally{await b.close()}
