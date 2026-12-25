import {repost,record} from './repost.js';
import {api,kv as storage} from 'sdk';
import {context,owner as operator} from './base.js';
import {create as makePosts} from './posts.js';
import {create as makeMass} from './mass.js';
import {create as makePublish} from './publish.js';
function session(ctx){
const {owner,get,kv,btn,send,check,home,buttons,verify,link,content,iconLines,claim,release,route}=ctx;
const {menu,apply,receive}=makePosts(ctx);
const {mass}=makeMass(ctx);
let lease;
async function finish(){
 if(!lease)return;
 const current=lease;
 if(await unlock(owner,current))lease=null
}
function ensureLease(){
 check(lease&&Date.now()<deadline(lease),'上一步等待超时，已停止，请发 /status 核对。')
}
const {publish}=makePublish(ctx,finish,ensureLease);
const modes={manual:'手动',ask:'询问',auto:'自动',off:'暂停'};
const wait=async (action,text)=>{await kv.set('input',action,{ttl:900});return send(text+'\n/start 取消')};
const save=async d=>{
 check(encodeURIComponent(JSON.stringify(d)).length<58000,'配置过大，请精简模板');
 d.version=await kv.incr('revision');await kv.set('config',d)
};
function panel(id,d){
 const c=d.c[id];check(c,'频道未绑定');
 return send(c.title+' · '+modes[c.mode]+'\n尾部：'+(d.t[c.f]?.name||'无')+'\n按钮：'+(d.t[c.b]?.name||'无'),[
 Object.keys(modes).map(x=>btn((c.mode===x?'✓ ':'')+modes[x],'mode:'+id+':'+x)),
 [btn('在此频道发帖','dest:'+id)],
 [btn('默认尾部','pick:f:'+id),btn('默认按钮','pick:b:'+id)],
 [btn('复制其他频道配置','copy:'+id),btn('解绑','unlink:'+id)],
 [btn('首页','home')]])
}
function choices(d,type,k){
 const rows=Object.keys(d.t).filter(x=>!type||d.t[x].kind===type).map(x=>[btn(d.t[x].name,type?'set:'+x+':'+type+':'+k:'detail:'+x)]);
 if(type&&!k.includes(':'))rows.push([btn('不用','set:0:'+type+':'+k)]);
 return send('选择模板',rows.concat([[btn('首页','home')]]))
}
async function processEvent(m,event){
 if(event==='message'&&m.chat.type==='private'&&m.text==='/id')return api.sendMessage({chat_id:m.chat.id,text:String(m.from.id)});
 if(!owner)return;
 const cb=event==='callback_query';
 if(event!=='channel_post'&&(m.from?.id!==owner||(cb?m.message:m).chat.type!=='private'))return;
 try{

 const d=await get('config')||{v:1,c:{},t:{}};
 if(event==='channel_post')return await receive(m,d);
 const text=m.text||'';
 const input=cb?'':await get('input');
 const action=cb?m.data:text==='/help'?'help':text==='/start'||text==='/cancel'?'home':input||'historyInput';
 const [cmd,x,y,z,w]=action.split(':');
 ensureLease();
 // Bulk operations can legitimately require more than one short lease.
 if((cmd==='rp'&&['preview','again','send'].includes(x))||['massGo','massLinks','apply','out','accept','eraseSelf'].includes(cmd)){
 const next=lease.replace(/^v3:[0-9]+:/,'v3:'+(Date.now()+90000)+':');
 check((await storage.compareAndSwap('busy:'+owner,lease,next,{ttl:90})).ok,'操作已过期');
 lease=next
 }
 async function remember(ref){
 const ch=await verify(ref,true);
 const id=String(ch.id);
 check(d.c[id]||Object.keys(d.c).length<50,'最多 50 个频道');
 const entry=d.c[id]||{mode:'manual'};
 if(['auto','ask'].includes(entry.mode)&&await route(id)!==owner)entry.mode='manual';
 d.c[id]={...entry,title:ch.title,u:ch.username||''};
 return id
 }
 async function fromLinks(value){
 const items=value.trim().split(/\s+/);
 check(items.length<=5,'每次最多5条链接');
 const m=items[0].match(/^https:\/\/t\.me\/(c\/\d+|[\w]+)\/([1-9]\d*)(?:\?single)?$/i);
 check(m,'转发一条原帖，或发送帖子链接。发 /start 返回菜单。');
 const target=m[1].startsWith('c/')?Number('-100'+m[1].slice(2)):'@'+m[1];
 const old=JSON.stringify(d.c);
 const id=await remember(target);
 const batch=items.map(t=>link(t,{[id]:d.c[id]}));
 if(old!==JSON.stringify(d.c))await save(d);
 return batch
 }
 if(['home','list','publish'].includes(cmd)){
 const pending=await storage.list({prefix:'hint:'+owner+':',limit:4});
 let dirty=false;
 for(const key of pending.keys){
 const ref=key.split(':')[2];
 try{await remember(Number(ref));dirty=true}catch{await storage.delete(key);continue}
 await storage.delete(key)
 }
 ensureLease();if(dirty)await save(d)
 }
 const channels=Object.keys(d.c);
 const c=d.c[x];
 if((cb&&!['sendpub','pubtargets','choosepub','nextpub'].includes(cmd))||cmd==='home'||cmd==='help')await kv.delete('input');
 if(cmd==='account')return send('你的数字 ID：'+owner+'。配置按账号保存。运营者控制服务器代码与存储，请勿发送登录码、密码或 Token。'+(owner===operator?'\n运营者命令：/access':''),[[btn('导出我的配置','out')],[btn('清除我的配置','wipe')],[btn('首页','home')]]);
 if(cmd==='wipe')return wait('eraseSelf','将清除本人配置并停用本人频道绑定，不能撤销。频道原帖不变。确认请输入：清除 '+owner);
 if(cmd==='eraseSelf'){
 check(text==='清除 '+owner,'未确认，不做更改');
 await clearMine(owner);
 return send('已清除本人配置，频道原帖和私聊历史不变。临时数据及匿名计数按期限失效。')
 }
 if(cmd==='rp')return await repost(ctx,d,x,y,z,text,wait,m,finish,ensureLease);
 if(cmd==='home'){await kv.delete('pubsel');await kv.delete('rp');await kv.delete('mass');await kv.delete('publication');await kv.delete('restore');return home(d)}
 if(cmd==='help')return send('① 把机器人设为频道管理员，你与机器人需要有对应的发布或编辑权限。\n② 两个发帖入口都能跨页全选、取消全选或沿用上次目标。重发时「全选」包括来源，「全选其他频道」会排除来源。点「立即发帖」，选择频道，发送内容。预览和确认按钮在同一条消息中。发 /preview 找回未提交的草稿，发 /status 查看状态。\n③ 想继续用频道原生发帖？在「我的频道」设置默认模板，选择自动或询问。\n④ 帖子重发可随机抽取或指定链接，点「选择目标频道」多选。所有目标共用同一批帖子，确认后发布。\n⑤ 转发一条旧帖可重写正文。直接发链接可换按钮。\n/start 取消当前输入并返回首页。'+(owner===operator?'\n\n'+instructions:''),[[btn('添加频道','bind'),btn('模板中心','center')],[btn('首页','home')]]);
 if(cmd==='center')return send('模板中心 · 不同频道可以共用同一套模板。',[ [btn('新建尾部','newf'),btn('新建按钮','newb')],[btn('管理模板','templates')],[btn('首页','home')] ]);
 if(cmd==='backup')return send('备份频道和模板配置。请仅恢复自己的备份，恢复会覆盖当前配置。',[[btn('导出','out'),btn('恢复','in')],[btn('首页','home')]]);
 if(!['mass','massStart','massRule','massPhoto','massLinks','massBtn','massGo'].includes(cmd)&&cmd.startsWith('mass'))return send('旧菜单已失效，请发 /start');
 if(cmd.startsWith('mass'))return await mass(cmd,x,m,d,wait,fromLinks);
 if(['publish','choosepub','nextpub','redopub','dest','compose','pickpub','pubset','sendpub','pubedit','pubtext','pubback','pubtargets'].includes(cmd))return await publish(cmd,x,y,z,m,d,async (action,prompt)=>{
 await kv.set('input',action,{ttl:900});await finish();return send(prompt+'\n/start 取消')
 });
 if(cmd==='bind')return wait('bindInput','把机器人设为频道管理员。发帖需双方都有发布权限，改帖需双方都有编辑权限。可转发频道原帖，或发公开频道链接、帖子链接、@用户名、-100 开头的数字 ID。私有频道请复制帖子链接（t.me/c/...），不要发邀请链接。');
 if(cmd==='bindInput'){
 let ref=m.forward_origin?.type==='channel'?m.forward_origin.chat.id:null;
 if(!ref){
 const t=text.trim();
 const path=t.replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i,'').split(/[?#]/)[0].replace(/\/$/,'');
 const priv=path.match(/^c\/([1-9]\d*)\/[1-9]\d*$/i);
 const pub=path.match(/^(?:s\/)?([a-z][a-z0-9_]*)(?:\/[1-9]\d*)?$/i);
 if(/^-100[1-9]\d*$/.test(t))ref=Number(t);
 else if(/^@[a-z][a-z0-9_]*$/i.test(t))ref=t;
 else if(path!==t&&priv)ref=Number('-100'+priv[1]);
 else if(path!==t&&pub&&/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i.test(t))ref='@'+pub[1];
 else return wait('bindInput','无法识别频道或邀请链接。请转发一篇原帖，或复制频道内具体帖子的链接。');
 }
 check(typeof ref!=='number'||Number.isSafeInteger(ref),'频道 ID 无效');
 let key;
 try{key=await remember(ref)}catch(e){
 if(/chat not found|chat_id_invalid|channel_private|bot is not a member/i.test(e.message))return wait('bindInput','找不到频道。请确认机器人已是该频道管理员。若频道改为私有或改过用户名，请重新复制最新帖子链接，或直接转发原帖。');
 throw e
 }
 await save(d);await kv.delete('input');return panel(key,d)
 }
 if(cmd==='list'&&!channels.length)return send('还没有频道。',[[btn('添加频道','bind'),btn('首页','home')]]);
 if(cmd==='list'||cmd==='copy')return send('选择频道',channels.map(i=>[btn(d.c[i].title,cmd==='list'?'panel:'+i:'clone:'+x+':'+i)]).concat([[btn('首页','home')]]));
 if(cmd==='panel'||cmd==='rebind'){
 check(c);
 try{await remember(Number(x))}catch{return send('你或机器人已没有可用权限，或暂时无法读取频道。',[[btn('移除我的记录','unlink:'+x),btn('首页','home')]])}
 return panel(x,d)}
 if(cmd==='clone'||cmd==='mode'){
 check(c);await verify(Number(x),true);
 if(cmd==='clone'){const src=d.c[y];check(src);c.f=src.f||'';c.b=src.b||'';c.mode='manual';await release(x)}
 else {
 check(Object.hasOwn(modes,y));
 if(['auto','ask'].includes(y))await claim(x);
 else await release(x);
 c.mode=y
 }
 await save(d);return panel(x,d)
 }
 if(cmd==='unlink')return send('确认解绑 '+c.title+'？',[[btn('解绑','remove:'+x),btn('取消','home')]]);
 if(cmd==='remove'){check(c);await release(x);delete d.c[x];await save(d);return home()}
 if(cmd==='newf'||cmd==='newb'||cmd==='change'){
 const kind=cmd==='change'?d.t[x].kind:cmd.slice(-1);
 return wait('write:'+kind+':'+(x||''),'首行填模板名，第二行起填'+(kind==='f'?'尾部正文，可带格式。':'按钮。推荐用空格-空格分隔文字和地址。同排用空格 | 空格，最多三个。颜色选蓝、绿、红、默认，可省略。可从表情面板插入一个自定义动态表情，频道受官方权限限制。域名自动补 https://，也可填完整网址。示例\n收藏001\n绿 📞 联系阿飞 - t.me/afei751 | 🌐 官网 - afei751.com\n蓝 🔗 搜索机器人 - https://t.me/afei751a/50'))
 }
 if(cmd==='write'){
 const [name,...lines]=text.split('\n');check(name.trim()&&name.length<=30&&lines.join('').trim(),'请填名称和内容');
 check(!y||d.t[y]?.kind===x,'模板已删除');let id=y; if(!id){id=String(await kv.incr('revision'));while(d.t[id])id=String(await kv.incr('revision'))}
 check(y||Object.keys(d.t).length<50,'最多 50 套');
 const n=name.length+1;
 if(x==='b'){lines.splice(0,lines.length,...iconLines(m,n));buttons(lines)}
 d.t[id]=x==='b'?{kind:x,name,lines}:{kind:x,name,text:lines.join('\n'),entities:(m.entities||[]).filter(e=>e.offset>=n).map(e=>({...e,offset:e.offset-n}))};
 await save(d);await kv.delete('input');return choices(d,'','')
 }
 if(cmd==='templates'&&!Object.keys(d.t).length)return send('先建一套模板。',[[btn('新建尾部','newf'),btn('新建按钮','newb')],[btn('首页','home')]]);
 if(cmd==='templates')return choices(d,'','');
 if(cmd==='detail'){
 const t=d.t[x];
 await send(t.text||t.name,t.lines?buttons(t.lines):[],t.entities?{entities:t.entities}:{});
 return send('修改将影响后续使用此模板的频道',[[btn('修改','change:'+x),btn('删除','del:'+x),btn('返回','templates')]])
 }
 if(cmd==='del'){check(d.t[x],'模板不存在');return send('确认删除模板「'+d.t[x].name+'」？已发帖子不受影响。',[[btn('确认删除模板','delok:'+x+':'+d.version),btn('取消','templates')]])}
 if(cmd==='delok'){check(String(d.version)===y,'配置已变化，请重新选择');
 check(!channels.some(i=>[d.c[i].f,d.c[i].b].includes(x)),'请先解除频道默认模板');
 delete d.t[x];await save(d);return choices(d,'','')
 }
 if(cmd==='pick')return choices(d,x,[y,z].filter(Boolean).join(':'));
 if(cmd==='set'&&!w){check(d.c[z]&&['f','b'].includes(y));await verify(Number(z),true);check(x==='0'||d.t[x]?.kind===y,'模板已删除');d.c[z][y]=x==='0'?'':x;await save(d);return panel(z,d)}
 if(cmd==='history')return wait('historyInput','转发原帖，或发同频道帖子链接，每行一条，最多 5 条。链接模式仅能替换按钮。');
 if(cmd==='historyInput'){
 if(/^@[a-z0-9_]+$/i.test(text)||/^-100\d+$/.test(text)){
 const id=await remember(/^-/.test(text)?Number(text):text);
 await save(d);await kv.delete('input');return panel(id,d)
 }
 const o=m.forward_origin;
 let p;
 if(o?.type==='channel'){
 const id=String(o.chat.id);if(!d.c[id]){await remember(Number(id));await save(d)}await verify(Number(id));
 const body=content({...m,forward_origin:null});
 p={id,n:o.message_id,body,forwarded:true};
 await send('转发可能丢失原按钮和预览设置。请核对最新原文，如有按钮请重新选择模板。')
 }else{
 const a=await fromLinks(text);
 check(a.length<=5&&a.every(q=>q.id===a[0].id),'一次最多 5 条同频道链接');
 p={...a[0],batch:[...new Set(a.map(q=>q.n))]}
 }
 await kv.delete('input');return menu(p,d)
 }
 if(cmd==='out'||cmd==='in'||cmd==='restore'||cmd==='accept')return await backup(cmd,text,d,x);
 if(!['set','skip','default','body','rewrite','preview','apply'].includes(cmd))return send('菜单已更新，请发 /start');
 const k=cmd==='set'?z+':'+w:x+':'+y;
 const key='draft:'+k,p=await get(key);check(p&&d.c[p.id],'已完成或面板过期，请重新提交原帖');
 if(cmd==='skip'){await kv.delete(key);return send('已跳过')}
 if(cmd==='set'){check(['f','b'].includes(y));p[y]=x==='0'?'':x;if(y==='b')p.noButtons=x==='0'}
 if(cmd==='default'){p.noButtons=false;p.f=p.body?c.f||'':'';p.b=c.b||''}
 if(cmd==='body')return wait('rewrite:'+k,'输入完整新正文。若要加尾部，请选尾部模板，不选则只保留新正文。');
 if(cmd==='rewrite'){check(text&&!m.forward_origin);p.body.t=text;p.body.e=m.entities||[];p.rewrite=true;await kv.delete('input')}
 if(cmd==='preview')await apply(p,d,true);
 if(cmd==='apply'){
 check(p.version===(d.version||0),'配置已变，请重新预览');check(z===p.rev,'请用最新面板确认');
 check(await kv.add('lock:'+k+':'+z,1,{ttl:900}),'本次已确认');
 await verify(Number(p.id));const report=[];
 for(const n of p.batch||[p.n]){
 try{await apply({...p,n},d);report.push('#'+n+' 已更新')}
 catch(e){report.push('#'+n+' '+e.message)}
 }
 await kv.delete(key);return send(report.join('\n'),[[btn('首页','home')]])
 }
 return await menu(p,d)
 }catch(e){if(event==='channel_post')return;await finish();return send('未完成 · '+String(e.message).slice(0,400),[[btn('首页','home')]])}
}
async function backup(cmd,text,d,x){
 if(cmd==='out'){
 const s=JSON.stringify({...d,ownerId:String(owner)});
 await send('依次保存以下配置分片，勿外传。恢复时按原顺序逐条发送。');
 let i=0;
 for(let pos=0;pos<s.length;){
 let end=Math.min(pos+2900,s.length);
 if(/[\uD800-\uDBFF]/.test(s[end-1]))end--;
 await send('AF1-'+(++i)+'-'+(end===s.length?'END':'MORE')+'['+s.slice(pos,end)+']');
 pos=end
 }
 return home()
 }
 if(cmd==='in'){await kv.delete('restore');await kv.delete('parts');return wait('restore','请依次发送自己导出的原始配置分片。')}
 if(cmd==='restore'){
 const a=await get('parts')||{i:0,s:''};
 const m=text.match(/^AF1-(\d+)-(END|MORE)\[([\s\S]*)\]$/);
 check(m&&Number(m[1])===a.i+1,'分片顺序错误');
 a.s+=m[3];a.i++;
 if(m[2]==='MORE'){await kv.set('parts',a,{ttl:900});return wait('restore','继续发送下一片')}
 const b=JSON.parse(a.s);
 check((b.ownerId===undefined&&owner===operator)||b.ownerId===String(owner),'备份属于其他管理员，未导入');
 const legacy=b.ownerId===undefined;
 check(b.v===1&&typeof b.t==='object'&&typeof b.c==='object'&&b.t&&b.c&&!Array.isArray(b.c)&&!Array.isArray(b.t)&&Object.keys(b.c).length<=50&&Object.keys(b.t).length<=50);
 for(const [i,t] of Object.entries(b.t))check(/^[1-9]\d{0,15}$/.test(i)&&t&&typeof t.name==='string'&&t.name.length<=30);
 for(const c of Object.values(b.c))check(typeof c.title==='string'&&(!c.f||b.t[c.f]?.kind==='f')&&(!c.b||b.t[c.b]?.kind==='b'));
 for(const [id,c] of Object.entries(b.c)){check(/^-100[1-9]\d+$/.test(id)&&Number.isSafeInteger(Number(id)));c.mode='manual'}
 for(const t of Object.values(b.t)){if(t.kind==='b')buttons(t.lines);else check(t.kind==='f'&&typeof t.text==='string'&&Array.isArray(t.entities))}
 b.ticket=String(await kv.incr('revision'));await kv.set('restore',b,{ttl:600});await kv.delete('input');
 return send((legacy?'旧版备份没有管理员标记，请确认来自本人。':'')+'将覆盖配置，恢复 '+Object.keys(b.c).length+' 个频道和 '+Object.keys(b.t).length+' 个模板。全部切回手动模式。',[[btn('确认覆盖','accept:'+b.ticket),btn('取消','home')]])
 }
 const b=await get('restore');check(b&&b.ticket===x,'确认已失效');delete b.ticket;
 for(const id of Object.keys(d.c))if(!b.c[id])await release(id);
 await save({v:1,c:b.c,t:b.t});await kv.delete('restore');return send('已恢复。到「我的频道」选择要管理的频道。',[[btn('我的频道','list'),btn('首页','home')]])
}


// Serialize private controls only. Channel updates retain independent deduplication.
async function handle(m,event){
 const cb=event==='callback_query';
 if(event==='channel_post')return processEvent(m,event);
 if((cb?m.message:m)?.chat?.type!=='private')return;
 if(!cb&&m.text==='/id')return processEvent(m,event);
 if(!owner||m.from?.id!==owner||(cb?m.message:m).chat.id!==owner)return;
 // Read-only recovery works even while a previous handler is stuck in I/O.
 if(!cb&&['/preview','/status'].includes(m.text?.trim())&&!m.forward_origin&&!m.via_bot){
  const draft=await get('publication');
  const sent=draft&&await get('sent:'+draft.rev);
  if(m.text.trim()==='/status'){
   const state=await read('busy:'+owner);
   const last=JSON.parse(await get('lastPub')||'null');
   const batch=await get('lastRp');
   return send('频道助手 v0.10.5\n'+(state?busyText(state):'操作锁空闲')+
    (draft&&!sent?'\n有未提交草稿，发送 /preview 恢复预览。':'\n没有待确认的发帖草稿。')+
    (last?'\n最近发帖 #'+last.r+' · '+last.text:'')+(batch?'\n最近重发 · '+batch:''))
  }
  if(!draft||sent)return send('没有可恢复的未提交草稿。若已点过确认，请检查频道或发 /status，避免重复发布。');
  try{return await publish('resume',draft.rev,'','',m,await get('config')||{c:{},t:{}},null,draft)}
  catch(e){return send('无法恢复预览：'+String(e.message).slice(0,180))}
 }
 const busyId=String(cb?'cb'+m.id:'m'+m.message_id);
 const result=await lock(owner,busyId);
 if(!result.ok){
   const text=busyText(result.value);
   if(cb)return api.answerCallbackQuery({callback_query_id:m.id,text});
   return send(text+' 本条未接收。可发 /preview 找回草稿。')
 }
 lease=result.token;
 // A pending callback acknowledgement must not delay committing the draft.
 const ack=cb?Promise.resolve().then(()=>api.answerCallbackQuery({callback_query_id:m.id})).catch(()=>{}):null;
 try{
  if(!await kv.add('handled:'+busyId,1,{ttl:86400}))return;
  return await processEvent(m,event)
 }catch(e){await finish();return send('操作失败，请发 /status 查看。'+String(e.message).slice(0,180))}
 finally{await finish();if(ack)await ack}
}
return handle
}

// Atomic leases. A stale worker must never clear a later worker's lock.
const read=k=>storage.get(k,{consistent:true});
const deadline=v=>Number(/^v3:(\d+):/.exec(String(v))?.[1]||0);
function busyText(value){
 const t=deadline(value);
 return t?'上一步仍占用操作锁，约 '+Math.max(1,Math.ceil((t-Date.now())/1000))+' 秒内到期，请稍后重试。':'旧版操作尚未释放，请稍后重试。'
}
async function lock(id,request){
 const key='busy:'+id,ttl=15,token='v3:'+(Date.now()+ttl*1000)+':'+request;
 let expected=null;
 for(let i=0;i<3;i++){
  const answer=await storage.compareAndSwap(key,expected,token,{ttl});
  if(answer.ok)return {ok:true,token};
  expected=answer.value;
  const t=deadline(expected);
  if(expected!=null&&expected!==0&&(!t||t>Date.now()))return {ok:false,value:expected}
 }
 return {ok:false,value:expected}
}
async function unlock(id,token){
 for(let i=0;i<2;i++){
  try{
   const result=await storage.compareAndSwap('busy:'+id,token,0,{ttl:1});
   if(result.ok||result.value!==token)return true
  }catch{}
 }
 console.warn('release failed; lease expires automatically');
 return false
}
const instructions='仅机器人所有者可用（私聊）\n/access 查看注册状态\n/open YES 开放新用户注册\n/close 关闭新注册，保留老用户\n/allow 数字ID 授权或解除停用\n/deny 数字ID 停用，保留配置\n/stats 查看注册人数及今日操作量';
async function enroll(id){
 // An explicit denial always takes precedence, including during migration.
 if(await storage.add('acl:'+id,'allow'))return true;
 return await read('acl:'+id)==='allow'
}
async function allowed(id,privateUse){
 if(id===operator)return true;
 const rule=await read('acl:'+id);
 if(rule!=null)return rule==='allow';
 if(privateUse&&await read('access')==='public')return enroll(id);
 // Only authenticated sessions in v0.10.1 wrote u:<id>: keys.
 // Discovery hints, rate limits and rejected /start attempts are not membership.
 const prefix='u:'+id+':';
 const page=await storage.list({prefix,limit:1});
 if(page.keys.some(k=>k.startsWith(prefix)))return enroll(id);
 return false
}
async function recover(){
 const marker='migration:012';
 let cursor=await read(marker);
 if(cursor==='done')return true;
 const seen=new Set();
 for(let n=0;n<4;n++){
 const page=await storage.list({prefix:'u:',limit:50,...cursor?{cursor}:{}});
 for(const key of page.keys){
 const match=/^u:([1-9]\d*):/.exec(key);
 const uid=Number(match?.[1]);
 if(!Number.isSafeInteger(uid)||uid===operator||seen.has(uid))continue;
 seen.add(uid);
 await storage.add('acl:'+uid,'allow')
 }
 const prev=cursor;cursor=page.cursor;
 await storage.set(marker,cursor||'done');
 if(!cursor)return true;
 if(cursor===prev||seen.size>=15)break
 }
 return false
}
async function stats(ctx){
 const done=await recover().catch(()=>false);
 let count=0,cursor,partial=false;
 for(let n=0;n<8;n++){
 const page=await storage.list({prefix:'acl:',limit:50,...cursor?{cursor}:{}});
 for(let i=0;i<page.keys.length;i+=8){
 const keys=page.keys.slice(i,i+8).filter(k=>/^acl:\d+$/.test(k)&&k!=='acl:'+operator);
 count+=(await Promise.all(keys.map(read))).filter(v=>v==='allow').length
 }
 if(!page.cursor)break;
 if(cursor===page.cursor||n===7){partial=true;break}
 cursor=page.cursor
 }
 return ctx.send('已注册且可用（不含所有者）：'+(partial||!done?'至少 ':'')+count+' 人'+(partial?'（仅统计部分记录）':'')+(!done?'\n老用户恢复未完成，再发 /stats 继续。':'')+'\n今日操作及频道事件（UTC）：'+(await read('daily:'+Math.floor(Date.now()/86400000))||0))
}
async function clearMine(id){
 const ctx=context(id);
 const d=await ctx.get('config');
 for(const k of Object.keys(d?.c||{}))await ctx.release(k);
 await ctx.kv.delete('config');
 for(const k of ['input','targets:pub','targets:rp','lastPub','lastRp','pubsel','rp','mass','publication','restore','parts'])await ctx.kv.delete(k);
 // Keep monotonically increasing revision numbers so old buttons stay invalid.
 const prefix='u:'+id+':';
 for(const type of ['post:','draft:']){
  const page=await storage.list({prefix:prefix+type,limit:20});
  for(const k of page.keys)if(k.startsWith(prefix+type))await storage.delete(k);
  if(page.cursor)await ctx.send('仍有历史辅助记录。可再次清除，继续清理。')
 }
}
async function control(id,text){
 const ctx=context(id);
 const [op,arg,extra]=text.split(/\s+/);
 if(op==='/access'){
 const access=await read('access');
 return ctx.send('当前：'+(access==='public'?'开放新注册':'已关闭新注册')+'，已授权用户可继续使用。\n'+instructions)
 }
 if(op==='/stats')return stats(ctx);
 if(op==='/open'||op==='/close'){
 if(op==='/open'&&text!=='/open YES')return ctx.send('确认开放新用户注册，请发送 /open YES');
 if(op==='/close'&&text!=='/close')return ctx.send('请单独发送 /close');
 await storage.set('access',op==='/open'?'public':'invite');
 return ctx.send(op==='/open'?'已开放注册，新用户首次私聊使用后自动保留权限。发送 /close 可关闭新注册。':'已关闭新注册，老用户仍可使用。停用指定账号请发 /deny 数字ID。')
 }
 const target=Number(arg);
 if(extra||!arg||!(/^[1-9]\d{0,15}$/.test(arg))||!Number.isSafeInteger(target)||target===operator)return ctx.send('请提供其他账号的有效数字 ID。');
 await storage.set('acl:'+target,op==='/allow'?'allow':'deny');
 return ctx.send((op==='/allow'?'已允许 ':'已停用 ')+target+'。操作不改变其频道归属。')
}
export async function run(m,event){
 if(event==='my_chat_member'||event==='chat_member')return discover(m,event);
 const channel=event==='channel_post',cb=event==='callback_query';
 let id;
 if(channel){
 if(!operator||m.chat?.type!=='channel'||!Number.isSafeInteger(m.chat.id))return;
 await record(m).catch(()=>{});
 id=await read('channel:'+m.chat.id)
 }else{
 const chat=(cb?m.message:m)?.chat;
 id=m.from?.id;
 if(chat?.type!=='private'||chat.id!==id||m.from?.is_bot)return;
 }
 if(!Number.isSafeInteger(id)||id<=0)return;
 const text=channel||cb?'':(m.text||'').trim();
 const minute=Math.floor(Date.now()/60000);
 const rate=await storage.incr('rate:'+id+':'+(channel?'p':'m')+minute,1,{ttl:125});
 const cap=channel?120:60;
 if(rate>cap){
 if(rate===cap+1)await context(id).send(channel?'频道事件过于频繁，本分钟后续事件跳过，请检查频道。':'操作过于频繁，请下一分钟再试。');
 return
 }
 if(text==='/id')return api.sendMessage({chat_id:id,text:String(id)});
 if(!operator)return;
 if(!m.forward_origin&&!m.via_bot&&/^\/(access|allow|deny|open|close|stats)(?:\s|$)/.test(text)){
 if(id!==operator)return context(id).send('该命令仅机器人所有者可用。');
 if(await read('u:'+id+':input'))return context(id).send('正在等待其他输入。请先发 /cancel，再单独发送管理命令。');
 if(!await storage.add('op:'+m.message_id,1,{ttl:86400}))return;
 return control(id,text)
 }
 if(cb){
 // Never dispatch arbitrary commands from a forged callback.
 if(!m.message.reply_markup?.inline_keyboard?.some(row=>row.some(b=>b.callback_data===m.data)))return;
 }
 if(!await allowed(id,!channel)){
 if(!channel&&!cb&&text==='/start')return context(id).send('此账号尚未开放使用。你的数字 ID：'+id+'，请联系运营者申请。无需提供验证码或 Token。');
 if(cb)return api.answerCallbackQuery({callback_query_id:m.id,text:'当前账号无使用权限。'});
 return
 }
 if(id===operator&&text==='/start')await recover().catch(()=>false);
 const ctx=context(id);
 await storage.incr('daily:'+Math.floor(Date.now()/86400000),1,{ttl:172800});
 return session(ctx)(m,event)
}

// A hint contains only a channel ID. The bot checks both memberships before
// showing even a channel title. Existing channels can be found via a link.
async function discover(m,event){
 const ch=m.chat,member=m.new_chat_member;
 if(!operator||ch?.type!=='channel'||!Number.isSafeInteger(ch.id)||!member)return;
 const eligible=x=>x.status==='creator'||x.status==='administrator'&&(x.can_edit_messages||x.can_post_messages);
 const key='channel:'+ch.id;
 const current=await read(key);
 if(current&&(event==='my_chat_member'||current===member.user?.id)&&!(member.status==='creator'||member.status==='administrator'&&member.can_edit_messages)){
 await storage.compareAndSwap(key,current,0)
 }
 if(!eligible(member))return;
 const admins=event==='my_chat_member'?await api.getChatAdministrators({chat_id:ch.id}):[member];
 const people=admins.filter(x=>eligible(x)&&x.user&&!x.user.is_bot&&Number.isSafeInteger(x.user.id));
 for(const a of people.slice(0,50)){
 const who=a.user.id;
 await storage.set('hint:'+who+':'+ch.id,1,{ttl:604800})
 }
}
