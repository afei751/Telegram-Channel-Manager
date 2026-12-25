import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'afei-'));
process.on('exit',()=>fs.rmSync(root,{force:true,recursive:true}));
fs.writeFileSync(root+'/package.json','{"type":"module"}');
for(const dir of ['lib','handlers']){
 fs.mkdirSync(root+'/'+dir);
 for(const f of fs.readdirSync('tgcloud/'+dir)){
 const code=fs.readFileSync('tgcloud/'+dir+'/'+f,'utf8').replaceAll("'sdk'","'../mock.js'").replace(/const owner\s*=\s*\d+/,'const owner=1');
 fs.writeFileSync(root+'/'+dir+'/'+f,code)
 }}
const db=new Map(),out=[],edits=[],id=-100123;
const kv={get:async k=>structuredClone(db.get(k)??null),set:async(k,v)=>db.set(k,structuredClone(v)),delete:async k=>db.delete(k),add:async(k,v)=>!db.has(k)&&!!db.set(k,v),incr:async k=>{let v=(db.get(k)||0)+1;db.set(k,v);return v}};
let allowed=true;
const api={getChat:async()=>({id,type:'channel',username:'afei',title:'test'}),getMe:async()=>({id:9}),getChatMember:async()=>({status:allowed?'creator':'member'}),sendMessage:async m=>out.push(m),answerCallbackQuery:async()=>{}};
for(const k of ['editMessageCaption','editMessageReplyMarkup','editMessageText'])api[k]=async m=>{edits.push(m);return m};
globalThis.mock={api,kv};
fs.writeFileSync(root+'/mock.js','export const {api,kv}=globalThis.mock;export class InputFile{constructor(data,name){this.name=name}}');
const mod=async f=>import(pathToFileURL(root+'/'+f+'.js'));
const {context}=await mod('lib/base'),ctx=context(1);
const {buttons,link}=ctx;
kv.compareAndSwap=async(k,a,b)=>{const orig=db.get(k)??null;if(orig!==a)return {ok:false,value:orig};db.set(k,b);return {ok:true,value:b}};
kv.list=async({prefix,limit,cursor})=>{const keys=[...db.keys()].filter(k=>k.startsWith(prefix)).sort();const start=Number(cursor||0);return {keys:keys.slice(start,start+limit),cursor:keys.length>start+limit?String(start+limit):null}};

const {apply}=(await mod('lib/posts')).create(ctx);
const [msg,cb,post]=await Promise.all(['message','callback_query','channel_post'].map(async x=>(await mod('handlers/'+x)).default));
let seq=1;
const user={id:1},chat={type:'private',id:1};
const say=(text,x={})=>msg({text,from:user,chat,message_id:++seq,...x});
const click=data=>cb({id:String(++seq),from:user,message:{chat,reply_markup:{inline_keyboard:[[{callback_data:data}]]}},data});
const last=()=>out.at(-1);
const find=s=>last().reply_markup.inline_keyboard.flat().find(b=>b.text===s).callback_data;
const channel=(n,x={})=>post({message_id:n,chat:{id,type:'channel'},text:'原文',...x});
const cfg=()=>db.get('u:1:config');
let total=0;
async function test(name,fn){for(const k of db.keys())if(k.startsWith('rate:'))db.delete(k);try{await fn();console.log('OK',name)}catch(e){process.exitCode=1;console.error('FAIL',name,e.message)}total++}
await test('owner',async()=>{await say('/start',{from:{id:2}});assert.equal(out.length,0)});
await test('bind',async()=>{await click('bind');await say('@afei');assert.equal(cfg().c[id].mode,'manual')});
await test('template',async()=>{await click('newf');await say('签名\n尾部');await click('newb');await say('入口\n蓝 A https://t.me/afei | 绿 B https://t.me/afei');assert.equal(Object.keys(cfg().t).length,2)});
const [f,b]=Object.keys(cfg().t);
await test('manual',async()=>{await channel(1);assert.equal(edits.length,0)});
await test('auto + duplicate delivery',async()=>{await click('set:'+f+':f:'+id);await click('set:'+b+':b:'+id);await click('mode:'+id+':auto');await Promise.all([channel(2),channel(2)]);assert.equal(edits.length,1);assert.equal(edits[0].text,'原文\n\n尾部');assert.equal(edits[0].reply_markup.inline_keyboard[0][1].style,'success')});
await test('media group',async()=>{await channel(3,{media_group_id:'a'});assert.equal(edits.length,1)});
await test('private link',()=>assert.equal(link('https://t.me/c/123/23',cfg().c).n,23));
await test('bad link',()=>assert.throws(()=>link('https://t.me/other/12',cfg().c)));
await test('unsafe url',()=>assert.throws(()=>buttons(['蓝 A javascript:bad'])));
await test('batch + double click',async()=>{await say('https://t.me/afei/6 https://t.me/afei/7');await click('set:'+b+':b:'+id+':6');const a=find('确认应用');await Promise.all([click(a),click(a)]);assert.deepEqual(edits.slice(1).map(x=>x.message_id),[6,7])});
await test('ask',async()=>{await click('mode:'+id+':ask');await channel(8);assert.ok(find('确认应用'))});
await test('stale confirm',async()=>{let old=find('确认应用');await click('default:'+id+':8');let n=edits.length;await click(old);assert.equal(edits.length,n)});
await test('permission lost',async()=>{allowed=false;try{await assert.rejects(apply({id,n:8,b},cfg()))}finally{allowed=true;assert.equal(await ctx.route(id),0);await ctx.claim(id)}});
const body={caption:false,t:'内容',r:[],e:[],preview:{}};
await test('forwarded unknown buttons',async()=>await assert.rejects(apply({id,n:10,forwarded:true,body,f},cfg())));
await test('message size',async()=>await assert.rejects(apply({id,n:10,body:{...body,t:'x'.repeat(4096)},f},cfg())));
await test('normal word ending',async()=>{await apply({id,n:15,body:{...body,t:'这不是尾部'},f},cfg());assert.equal(edits.at(-1).text,'这不是尾部\n\n尾部')});
await test('backup restore',async()=>{await click('out');const pieces=out.filter(x=>x.text.startsWith('AF1-'));assert.ok(pieces.length);await click('in');for(const p of pieces)await say(p.text);await click(find('确认覆盖'));assert.equal(cfg().c[id].mode,'manual')});
await test('caption + format',async()=>{await apply({id,n:17,body:{...body,caption:true,e:[{offset:0,length:1,type:'bold'}]},f},cfg());assert.equal(edits.at(-1).caption_entities[0].type,'bold')});
await test('repeat footer',async()=>{await apply({id,n:17,body:{...body,t:'内容\n\n尾部'},f},cfg());assert.equal(edits.at(-1).text,'内容\n\n尾部')});
await test('remove tracked footer',async()=>{await apply({id,n:17,body:{...body,t:'内容\n\n尾部'},f:'-'},cfg());assert.equal(edits.at(-1).text,'内容')});
await test('unknown footer protected',async()=>await assert.rejects(apply({id,n:99,body,f:'-'},cfg())));
await test('existing buttons',async()=>{await click('mode:'+id+':auto');let n=edits.length;await channel(19,{reply_markup:{inline_keyboard:[[{text:'a',url:'https://t.me/afei'}]]}});assert.equal(edits.length,n);assert.ok(find('确认应用'))});
await test('config changed after preview',async()=>{await click('default:'+id+':19');let a=find('确认应用');await click('mode:'+id+':manual');let n=edits.length;await click(a);assert.equal(edits.length,n)});
await test('wrong restore order',async()=>{await click('in');await say('AF1-2-END[{}]');assert.match(last().text,/顺序错误/);await say('/start')});
await test('forwarding and explicitly replacing',async()=>{await say('历史',{forward_origin:{type:'channel',chat:{id},message_id:29}});await click('set:'+f+':f:'+id+':29');await click('set:'+b+':b:'+id+':29');await click(find('确认应用'));assert.equal(edits.at(-1).text,'历史\n\n尾部')});
await test('unauthorized callback',async()=>{let n=out.length;await cb({id:'secret',from:{id:4},data:'out',message:{chat}});assert.equal(out.length,n)});
await test('multiple pieces',async()=>{const v=cfg();v.t[f].text='资源😀'.repeat(900);const start=out.length;await click('out');const parts=out.slice(start).filter(x=>x.text.startsWith('AF1-'));assert.ok(parts.length>1);await click('in');for(const p of parts)await say(p.text);await click(find('确认覆盖'));assert.equal(cfg().t[f].text,v.t[f].text)});
await test('screenshot',()=>{
 const rows=buttons(['绿 📞 联系阿飞 - t.me/afei751 | 🌐 afei751.com','蓝 🔗 阿飞整理的50个搜索机器人https://t.me/afei751a/50','红 💎 电报教程及相关业务https://t.me/afei751','绿 👉首页|新频道|交流群|FAQ|资料库|教程t.me/afei751'])
 assert.equal(rows[0][1].url,'https://afei751.com');assert.equal(rows[3][0].text,'👉首页|新频道|交流群|FAQ|资料库|教程');assert.equal(rows[1][0].url,'https://t.me/afei751a/50')
});
await test('public domain',()=>assert.equal(buttons(['官网 - afei751.com'])[0][0].url,'https://afei751.com'));
await test('diagnostic',()=>assert.throws(()=>buttons(['蓝 只有文字']),/第2行/));
await test('publish',async()=>{await say('/start');await click(find('✍️ 立即发帖'));await click('dest:'+id);await say('新帖');await click(find('确认发布'));assert.equal(out.at(-2).chat_id,id)});
await test('cancel publication',async()=>{await click('dest:'+id);await say('取消帖');const a=find('确认发布');await click('home');const n=out.filter(x=>x.chat_id===id).length;await click(a);assert.equal(out.filter(x=>x.chat_id===id).length,n)});
await test('photo',async()=>{cfg().c[id].f='';api.sendPhoto=async m=>out.push(m);await click('dest:'+id);await say('',{photo:[{file_id:'p'}],caption:'说明'});await click(find('确认发布'));assert.equal(out.at(-2).photo,'p')});
await test('rewrite with remove #6',async()=>{
 await say('',{forward_origin:{type:'channel',chat:{id},message_id:6},caption:'SDFDS\n\n这是阿飞的测试',photo:[{}]});
 await click('set:-:f:'+id+':6');await click('set:'+b+':b:'+id+':6');await click('body:'+id+':6');await say('新正文');await click(find('确认应用'));assert.equal(edits.at(-1).caption,'新正文')
})
const {iconLines,request}=ctx;
const {match,substitute}=(await mod('lib/mass')).create(ctx);
const glyph='绿 📞 联系 - t.me/afei751 | 蓝 💎 资源 - afei751.com';
const line=iconLines({text:glyph,entities:['📞','💎'].map((s,i)=>({offset:glyph.indexOf(s),length:2,type:'custom_emoji',custom_emoji_id:'50000000000000000'+i}))},0)
await test('animated icon fields',()=>{const r=buttons(line)[0];assert.equal(r[0].text,'联系');assert.equal(r[1].icon_custom_emoji_id,'500000000000000001')});
await test('icon capture from menu',async()=>{await click('newb');await say('动态\n'+glyph,{entities:[{offset:5,length:2,type:'custom_emoji',custom_emoji_id:'1234'}]});assert.equal(buttons(Object.values(cfg().t).find(t=>t.name==='动态').lines)[0][0].icon_custom_emoji_id,'1234')});
await test('icon fallback',async()=>{api.trySend=async a=>{if(a.reply_markup.inline_keyboard[0][0].icon_custom_emoji_id)throw {code:400};return 'ok'};assert.equal(await request('trySend',{reply_markup:{inline_keyboard:buttons(line)}}),'ok')});
await test('bulk emoji offset',()=>assert.equal(substitute('🚀a🚀b',[{offset:5,length:1,type:'bold'}],'🚀','飞').entities[0].offset,3))
await test('same photo',()=>assert.ok(match({photo:[{file_unique_id:'q'}]},{sample:'q',mode:'photo'})));
await test('size limit',()=>assert.throws(()=>match({document:{file_name:'abc.pdf',file_size:25000000}},{mode:'file',a:'abc',b:'def'})));
const stamp=Math.floor(Date.now()/1000)
api.forwardMessage=async a=>({text:'旧内容',forward_origin:{type:'channel',chat:{id},message_id:a.message_id,date:stamp}})
await test('batch through menu',async()=>{await click('mass');await click('massStart:text');await say('旧\n新');await say('https://t.me/afei/12');await click(find('指定无按钮（清空原按钮）'));await click(find('确认修改'));assert.equal(edits.at(-1).text,'新内容')})
let removed=0;api.deleteMessage=async()=>removed++

await test('two owners on same backing store',async()=>{
 const a=context(1),b=context(2);
/*
 fs.cpSync(root+'/lib',dir,{recursive:true});
 const f=dir+'/base.js';
 fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace('const owner=1','const owner=2'));
 const a=await mod('lib/base'),b=await mod('second/base');
 */assert.equal(b.owner,2);
 for(const key of ['config','mass','publication','draft:-100123:6','post:-100123:6','parts','restore','input','ownerBusy','revision']){
 const before=await a.get(key);assert.equal(await b.get(key),null);
 await b.kv.set(key,'second');assert.deepEqual(await a.get(key),before);await b.kv.delete(key);assert.deepEqual(await a.get(key),before)
 }
})
await test('other private chat cannot export',async()=>{const n=out.length;await cb({id:'other',from:user,message:{chat:{id:2,type:'private'}},data:'out'});assert.equal(n,out.length)})
await test('foreign backup blocked',async()=>{await click('in');await say('AF1-1-END[{"ownerId":"2","c":{},"v":1,"t":{}}]');assert.match(last().text,/其他管理员/);await say('/start')})
await test('revoked access: no draft',async()=>{cfg().c[id].mode='ask';allowed=false;try{await channel(777);assert.ok(!db.has('u:1:draft:'+id+':777'))}finally{allowed=true;assert.equal(await ctx.route(id),0);await ctx.claim(id)}})
await test('all writes scoped',()=>assert.ok([...db.keys()].filter(k=>k.startsWith('u:')).every(k=>k.startsWith('u:1:'))))
await test('cloud home',async()=>{await say('/start');assert.ok(find('模板中心'));assert.ok(find('批量修改'));assert.doesNotMatch(JSON.stringify(last()),/电脑|handoff/);await click('center');assert.ok(find('新建按钮'))})
await test('legacy menu disabled',async()=>{const n=edits.length;for(const a of ['handoff','massStart:drop','massStart:erase','massConfirm:2'])await click(a);assert.equal(removed,0);assert.equal(edits.length,n)})
await test('legacy jobs disabled',async()=>{for(const mode of ['drop','erase']){db.set('u:1:mass',{mode,rev:'6',hits:[{n:9}],v:cfg().version,id});await click('massGo:6');assert.match(last().text,/任务失效/)}assert.equal(removed,0)})
await test('batch options',async()=>{await click('mass');assert.deepEqual(last().reply_markup.inline_keyboard.flat().map(b=>b.callback_data),['massStart:text','massStart:file','massStart:photo','home'])})
await test('photo correction and stale button',async()=>{
 await click('dest:'+id);await say('',{photo:[{file_id:'P123'}],caption:'修改前'});const stale=find('确认发布');await click(find('修改文字'));await say('修正');const send=find('确认发布');const n=out.filter(v=>v.chat_id===id).length;await click(stale);assert.equal(out.filter(v=>v.chat_id===id).length,n);await click(send);const m=out.at(-2);assert.equal(m.photo,'P123');assert.equal(m.caption,'修正');assert.ok(m.reply_markup)
})
await test('abort modified source',async()=>{const before=edits.length;await click('massStart:text');await say('旧\n新');await say('https://t.me/afei/12');await click(find('指定无按钮（清空原按钮）'));const a=find('确认修改');const old=api.forwardMessage;api.forwardMessage=async x=>({...await old(x),text:'旧已改'});await click(a);assert.equal(edits.length,before);assert.match(last().text,/原帖有变化/);api.forwardMessage=old})
await test('template removal needs confirmation',async()=>{const t=Object.keys(cfg().t).at(-1);await click('del:'+t);assert.ok(find('确认删除模板'));await click('templates');assert.ok(cfg().t[t])})
await test('help',async()=>{await say('/help');assert.ok(find('添加频道'))})
await test('no channel deletion calls',()=>{for(const f of fs.readdirSync('tgcloud/lib'))assert.doesNotMatch(fs.readFileSync('tgcloud/lib/'+f,'utf8'),/deleteMessages?|History\.cmd|AF5:|删整帖|48小时/)})
const dm=(uid,text,extra={})=>msg({message_id:++seq,from:{id:uid},chat:{id:uid,type:'private'},text,...extra});
const tap=(uid,data)=>cb({id:String(++seq),from:{id:uid},data,message:{chat:{id:uid,type:'private'},reply_markup:{inline_keyboard:[[{callback_data:data}]]}}});
const privateLast=uid=>out.filter(m=>m.chat_id===uid).at(-1);
const button=(uid,label)=>privateLast(uid).reply_markup.inline_keyboard.flat().find(b=>b.text===label).callback_data;
const own=new Map([[-100123,1],[-100202,2],[-100303,3]]);
const second=-100202;
api.getChat=async({chat_id})=>({id:Number(chat_id),type:'channel',title:'频道'+chat_id,username:'test'+String(chat_id).slice(4)});
const rights=new Map();api.getChatMember=async({chat_id,user_id})=>user_id===own.get(chat_id)?{status:'creator'}:user_id===9?{status:'administrator',can_edit_messages:true,can_post_messages:true}:rights.get(chat_id+':'+user_id)||{status:'member'};
async function bind(uid,n){await tap(uid,'bind');await dm(uid,String(n))}
const config=uid=>db.get('u:'+uid+':config');
await test('invite only',async()=>{await dm(2,'/start');assert.match(privateLast(2).text,/尚未开放/);await dm(2,'/allow 2');assert.equal(db.has('acl:2'),false);await dm(1,'/cancel');await dm(1,'/allow 2');assert.equal(db.get('acl:2'),'allow')});
await test('no operator bypass',async()=>{await bind(1,second);assert.ok(!cfg().c[second]);assert.match(privateLast(1).text,/权限/)});
await test('ordinary member cannot bind',async()=>{await bind(2,id);assert.ok(!config(2));assert.equal(await ctx.route(id),1)});
await test('bind second owner',async()=>{await bind(2,second);assert.equal(await ctx.route(second),null);assert.deepEqual(Object.keys(config(2).c),['-100202'])});
await test('parallel edits',async()=>{await Promise.all([tap(2,'newf'),tap(1,'newf')]);await Promise.all([dm(2,'签名\n第二私有模板'),dm(1,'签名\n第一私有模板')]);for(const i of [1,2])assert.ok(!JSON.stringify(config(i)).includes(i===1?'第二私有模板':'第一私有模板'))});
await test('separate backups',async()=>{const n=out.length;await Promise.all([tap(1,'out'),tap(2,'out')]);for(const i of [1,2]){const t=out.slice(n).filter(m=>m.chat_id===i).map(m=>m.text).join('');assert.ok(t.includes(i===1?'第一私有模板':'第二私有模板'));assert.ok(!t.includes(i===1?'第二私有模板':'第一私有模板'))}});
await test('parallel publications',async()=>{await Promise.all([tap(1,'dest:'+id),tap(2,'dest:'+second)]);await Promise.all([dm(1,'post-A'),dm(2,'post-B')]);await Promise.all([tap(1,button(1,'确认发布')),tap(2,button(2,'确认发布'))]);assert.equal(privateLast(id).text,'post-A');assert.equal(privateLast(second).text,'post-B')});
await test('routing by channel not sender',async()=>{await tap(2,'mode:'+second+':ask');const n=out.length;await channel(801,{chat:{id:second,type:'channel'},from:{id:1}});assert.deepEqual(out.slice(n).map(x=>x.chat_id),[2]);assert.ok(db.has('u:2:draft:'+second+':801'))});
await test('private ACL changes',async()=>{await dm(1,'/deny 2');const n=out.length;await channel(802,{chat:{id:second,type:'channel'}});await tap(2,'out');assert.equal(out.length,n);await dm(1,'/open YES');await dm(2,'/start');assert.match(privateLast(2).text,/尚未开放/);await dm(3,'/start');assert.ok(button(3,'添加频道'));await dm(1,'/close');await dm(3,'/start');assert.ok(button(3,'添加频道'));assert.equal(db.get('acl:3'),'allow');await dm(1,'/allow 2')});
await test('rate limits independent',async()=>{db.set('rate:2:m'+Math.floor(Date.now()/60000),60);await dm(2,'/start');assert.match(privateLast(2).text,/频繁/);await dm(1,'/start');assert.ok(button(1,'添加频道'))});
await test('transfer before confirm',async()=>{await tap(2,'dest:'+second);await dm(2,'绝不能发');const a=button(2,'确认发布');own.set(second,3);const n=out.length;await tap(2,a);assert.ok(!out.slice(n).some(x=>x.chat_id===second));assert.equal(await ctx.route(second),0)});
await test('new owner without previous templates',async()=>{await dm(1,'/allow 3');await bind(3,second);assert.deepEqual(config(3).t,{});assert.equal(config(3).c[second].mode,'manual');await tap(3,'mode:'+second+':ask');await tap(2,'remove:'+second);assert.equal(await ctx.route(second),3)});
await test('tampered restore cannot take channel',async()=>{await tap(2,'in');await dm(2,'AF1-1-END[{"v":1,"ownerId":"2","c":{"-100123":{"title":"bad","mode":"auto"}},"t":{}}]');await tap(2,button(2,'确认覆盖'));await tap(2,'rebind:'+id);assert.equal(await ctx.route(id),1);await tap(2,'dest:'+id);await dm(2,'foreign');await tap(2,button(2,'确认发布'));assert.notEqual(privateLast(id).text,'foreign')});
await test('reject forged callback',async()=>{const n=out.length;await cb({id:'nope',from:{id:2},message:{chat:{type:'private',id:2},reply_markup:{inline_keyboard:[[{callback_data:'home'}]]}},data:'out'});assert.equal(out.length,n)});
await test('clear only current user',async()=>{const before=structuredClone(config(1));await tap(2,'wipe');await dm(2,'清除 1');assert.ok(config(2));await dm(2,'清除 2');assert.ok(!config(2));assert.deepEqual(cfg(),before);assert.equal(await ctx.route(id),1);assert.equal(await ctx.route(second),3)});

await test('forwarded admin command blocked',async()=>{await dm(1,'/open YES',{forward_origin:{type:'user'}});assert.equal(db.get('access'),'invite')});
await test('admin command does not fire during composition',async()=>{await tap(1,'dest:'+id);await dm(1,'/open YES');assert.equal(db.get('access'),'invite');await dm(1,'/cancel')});
await test('public requires explicit confirmation',async()=>{await dm(1,'/open');assert.equal(db.get('access'),'invite')});
await test('legacy channel works without binding',async()=>{db.delete('channel:'+id);await tap(1,'panel:'+id);assert.ok(button(1,'在此频道发帖'));assert.equal(await ctx.route(id),null)});
await test('lost role cannot enable auto',async()=>{own.set(id,2);await tap(1,'mode:'+id+':auto');assert.ok(!await ctx.route(id));own.set(id,1)});
const shared=-100404;own.set(shared,1);
const editor={user:{id:3},status:'administrator',can_edit_messages:true};
rights.set(shared+':3',editor);
api.getChatAdministrators=async()=>[{user:{id:1},status:'creator'},editor];
const ev={chat:{id:shared,type:'channel'},new_chat_member:{status:'administrator',can_edit_messages:true,can_post_messages:true,user:{id:9,is_bot:true}}};
await test('discover two admins independently',async()=>{
 await (await mod('handlers/my_chat_member')).default(ev);
 for(const uid of [1,3]){await dm(uid,'/start');assert.ok(config(uid).c[shared])}
 assert.notDeepEqual(config(1).t,config(3).t)
});
await test('editor can edit but cannot publish',async()=>{await context(3).verify(shared);await assert.rejects(context(3).verify(shared,false,true))});
await test('publisher cannot edit',async()=>{rights.set(shared+':2',{status:'administrator',can_post_messages:true});await context(2).verify(shared,false,true);await assert.rejects(context(2).verify(shared))});
await test('one automatic rule per channel',async()=>{await tap(1,'mode:'+shared+':ask');await tap(3,'mode:'+shared+':auto');assert.equal(await ctx.route(shared),1)});
await test('revocation clears automatic rule',async()=>{await (await mod('handlers/chat_member')).default({...ev,new_chat_member:{user:{id:1},status:'member'}});assert.equal(await ctx.route(shared),0)});
await test('link without prior binding',async()=>{own.set(-100505,3);await dm(3,'/start');await dm(3,'https://t.me/c/505/10');assert.ok(db.has('u:3:draft:-100505:10'))});
const src=-100505,dst=-100606,press=label=>tap(3,button(3,label)),posted=[];
own.set(dst,3);await bind(3,dst);
let rpBody='原文';
api.forwardMessage=async a=>{
 if(a.chat_id!==3)posted.push(a);
 return {message_id:77,text:rpBody,forward_origin:{type:'channel',chat:{id:a.from_chat_id},message_id:a.message_id}}
};
api.sendMessage=async a=>{out.push(a);if(a.chat_id<0)posted.push(a);return {message_id:88,text:a.text}};
const startRP=async()=>{await dm(3,'/start');await press('♻️ 帖子重发');await press('🔗 指定重发');await dm(3,'https://t.me/c/505/10')};
await test('copy cross channel and reject duplicate',async()=>{
 await startRP();await press('选择目标频道（多选）');await press('⬜ 频道'+dst);await press('下一步（1）');await press('查看预览');
 assert.equal(posted.length,0);const code=button(3,'确认发布 1 条');await tap(3,code);await tap(3,code);assert.equal(posted.length,1);assert.equal(posted[0].chat_id,dst);assert.equal(posted[0].text,rpBody)
});
await test('forward original',async()=>{await startRP();await press('保留来源');await press('查看预览');await press('确认发布 1 条');assert.equal(posted.at(-1).from_chat_id,src)});
await test('skip changed post',async()=>{await startRP();await press('查看预览');rpBody='新版';await press('确认发布 1 条');assert.equal(posted.length,2);assert.match(privateLast(3).text,/跳过/)});
await test('check permission again',async()=>{await startRP();await press('查看预览');own.delete(src);try{await press('确认发布 1 条');assert.equal(posted.length,2);assert.match(privateLast(3).text,/权限/)}finally{own.set(src,3)}});
const randomRP=async()=>{await dm(3,'/start');await press('♻️ 帖子重发');await press('🎲 随机重发');await press('频道'+src)};
await test('range refresh and stale preview',async()=>{await randomRP();await press('指定历史范围');await dm(3,'https://t.me/c/505/20 https://t.me/c/505/1');await press('3 条');await press('查看预览');const old=button(3,'确认发布 3 条'),nums=()=>db.get('u:3:rp').items.map(i=>i.n),prev=nums();await press('换一批');assert.equal(new Set(prev.concat(nums())).size,6);await tap(3,old);assert.equal(posted.length,2)});
await test('recent index ignores duplicates and albums',async()=>{const {record}=await mod('lib/repost');for(const n of [1,1,2,3])await record({chat:{id:src},message_id:n,text:'a',media_group_id:n===3?'album':null});await randomRP();await press('从近期记录抽取');await press('5 条');await press('查看预览');assert.equal(db.get('u:3:rp').items.length,2);await dm(3,'/cancel');assert.ok(!db.has('u:3:rp'))});
await test('photo caption with footer and button',async()=>{
 const orig=api.forwardMessage;
 api.forwardMessage=async a=>({...await orig(a),text:undefined,photo:[{file_id:'pic',file_unique_id:'photo1'}],caption:'说明'});
 api.sendPhoto=async a=>{if(a.chat_id<0)posted.push(a);return {message_id:99}};
 config(3).t[800]={kind:'f',name:'签名',text:'阿飞',entities:[{offset:0,length:2,type:'bold'}]};
 config(3).t[801]={kind:'b',name:'入口',lines:['主页 - t.me/afei751']};
 await startRP();await press('尾部 · 无');await press('签名');await press('按钮 · 无');await press('入口');await press('查看预览');await press('确认发布 1 条');
 const a=posted.at(-1);assert.equal(a.photo,'pic');assert.equal(a.caption,'说明\n\n阿飞');assert.equal(a.caption_entities[0].offset,4);assert.equal(a.reply_markup.inline_keyboard[0][0].url,'https://t.me/afei751')
});
const savedChat=api.getChat;
let received;
api.getChat=async a=>{
 received=a.chat_id;
 if(received==='@lostchannel')throw Error('Bad Request: chat not found');
 if(received==='@SampleA')return {...await savedChat({chat_id:src}),username:'SampleA'};
 return {...await savedChat(a),username:undefined}
};
await test('public post URL parsed as username',async()=>{
 await tap(3,'bind');await dm(3,'https://t.me/SampleA/8');assert.equal(received,'@SampleA');assert.equal(config(3).c[src].u,'SampleA')
});
await test('private post URL parsed as numeric ID',async()=>{
 await tap(3,'bind');await dm(3,'https://t.me/c/606/9?single');assert.equal(received,dst);assert.equal(config(3).c[dst].u,'')
});
await test('invite rejected, unknown channel retry and forward',async()=>{
 await tap(3,'bind');await dm(3,'https://t.me/+abcdef');assert.match(privateLast(3).text,/邀请链接/);
 await dm(3,'https://t.me/lostchannel/4');assert.match(privateLast(3).text,/找不到频道/);
 await dm(3,'',{forward_origin:{type:'channel',chat:{id:dst}}});assert.equal(received,dst);assert.ok(!db.has('u:3:input'))
});
const selectTwo=async()=>{
 await tap(3,'publish');
 await press('⬜ 频道'+src);await press('⬜ 频道'+dst);
 await press('✅ 频道'+src);assert.deepEqual(db.get('u:3:pubsel').ids,[String(dst)]);
 await press('⬜ 频道'+src);await press('下一步（2）');await dm(3,'多选发帖');
};
await test('select, toggle, recompose, post once to each and report private link',async()=>{
 const n=posted.length;await selectTwo();await press('重新选内容');await dm(3,'重新选内容后');
 assert.equal(posted.length,n);const confirm=button(3,'确认发布');await tap(3,confirm);
 assert.deepEqual(posted.slice(n).map(a=>a.chat_id),[dst,src]);assert.equal(posted[n].text,'重新选内容后');assert.match(privateLast(3).text,/t.me\/c\/606\/88/);
 await tap(3,confirm);assert.equal(posted.length,n+2)
});
await test('recheck each destination, skip revoked channel',async()=>{
 const n=posted.length;await selectTwo();own.delete(dst);
 try{await press('确认发布');assert.deepEqual(posted.slice(n).map(a=>a.chat_id),[src]);assert.match(privateLast(3).text,/跳过/)}finally{own.set(dst,3)}
});
await test('cancel invalidates selection',async()=>{
 await tap(3,'publish');await press('⬜ 频道'+src);const code=button(3,'下一步（1）');await dm(3,'/cancel');await tap(3,code);assert.ok(!db.has('u:3:input'))
});
await test('update original keyboard in place',async()=>{
 await tap(3,'publish');const data=button(3,'⬜ 频道'+src);
 await cb({id:String(++seq),from:{id:3},data,message:{message_id:121,chat:{id:3,type:'private'},reply_markup:privateLast(3).reply_markup}});
 assert.equal(edits.at(-1).message_id,121);assert.match(edits.at(-1).text,/已选 1/)
});
await test('closed signup preserves private registrations',async()=>{
 await dm(1,'/start');await dm(1,'/open YES');await dm(71,'/start');await dm(72,'/id');await dm(1,'/close');
 await dm(71,'/start');assert.ok(button(71,'添加频道'));await dm(72,'/start');assert.match(privateLast(72).text,/尚未开放/);assert.ok(!db.has('acl:72'))
});
await test('denial survives reopening and data migration',async()=>{
 await dm(1,'/deny 71');await dm(1,'/open YES');await dm(71,'/start');assert.match(privateLast(71).text,/尚未开放/);
 await dm(1,'/close');db.delete('migration:012');await dm(1,'/start');assert.equal(db.get('acl:71'),'deny');await dm(1,'/allow 71');await dm(71,'/start');assert.ok(button(71,'添加频道'))
});
await test('legacy records restored in pages, hints not enrolled',async()=>{
 db.delete('migration:012');for(let i=100;i<163;i++)db.set('u:'+i+':handled:m5',1);
 db.set('u:164:config',{c:{},t:{}});db.set('acl:161','deny');db.set('hint:165:-100555',1);
 await dm(1,'/start');for(let i=0;i<12&&db.get('migration:012')!=='done';i++)await dm(1,'/stats');
 assert.equal(db.get('migration:012'),'done');assert.equal(db.get('acl:161'),'deny');
 for(const uid of [100,162,164])assert.equal(db.get('acl:'+uid),'allow');
 await dm(165,'/start');assert.ok(!db.has('acl:165'));assert.match(privateLast(165).text,/尚未开放/)
});
await test('legacy login while closed without operator interaction',async()=>{
 db.set('u:166:revision',4);await dm(166,'/start');assert.equal(db.get('acl:166'),'allow');assert.ok(button(166,'添加频道'))
});
await test('only owner can run or see administration commands',async()=>{
 for(const cmd of ['/access','/stats','/open YES','/close','/allow 999','/deny 71']){
 await dm(71,cmd);assert.match(privateLast(71).text,/仅机器人所有者/)
 }
 assert.equal(db.get('access'),'invite');assert.ok(!db.has('acl:999'));assert.equal(db.get('acl:71'),'allow');
 await tap(71,'help');assert.doesNotMatch(privateLast(71).text,/\/access|\/allow|\/stats/);
 await tap(1,'help');assert.match(privateLast(1).text,/\/open YES/);await dm(1,'/access');assert.match(privateLast(1).text,/已关闭新注册/)
});
await test('stats exclude disabled and owner',async()=>{
 await dm(1,'/stats');const count=[...db].filter(([k,v])=>/^acl:\d+$/.test(k)&&v==='allow'&&k!=='acl:1').length;
 assert.ok(privateLast(1).text.includes('：'+count+' 人'))
});
// Fault injection: hold Telegram delivery open without timers, exercise actual handlers.
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise}};
const hasControl=(a,cmd)=>a.reply_markup?.inline_keyboard.flat().some(b=>b.callback_data?.startsWith(cmd));
const direct=async body=>{await tap(3,'dest:'+dst);await dm(3,body)};
await test('one preview message includes controls; channel receives only intended buttons',async()=>{
 const ch=config(3).c[dst];ch.f='800';ch.b='801';
 await tap(3,'dest:'+dst);const n=out.length;await dm(3,'同一条预览');
 assert.equal(out.length,n+1);assert.equal(last().text,'同一条预览\n\n阿飞');
 assert.equal(last().reply_markup.inline_keyboard[0][0].url,'https://t.me/afei751');assert.ok(hasControl(last(),'sendpub:'));
 const target=last().reply_markup.inline_keyboard.flat().find(b=>b.callback_data?.startsWith('pubtargets:'));
 const confirm=button(3,'确认发布');await tap(3,target.callback_data);assert.match(last().text,/606/);
 await tap(3,confirm);assert.equal(posted.at(-1).reply_markup.inline_keyboard.length,1);
 assert.ok(!hasControl(posted.at(-1),'sendpub:'));delete ch.f;delete ch.b;
});
await test('slow preview delivery does not block immediate confirmation',async()=>{
 const orig=api.sendMessage,started=gate(),done=gate(),n=posted.length;
 api.sendMessage=async a=>{const r=await orig(a);if(a.chat_id===3&&a.text==='慢预览'){started.resolve();await done.promise}return r};
 const first=direct('慢预览');
 try{
 await Promise.race([started.promise,first]);assert.ok(hasControl(last(),'sendpub:'));assert.equal(db.get('busy:3'),0);
 await press('确认发布');assert.equal(posted.length,n+1);
 }finally{done.resolve();await first;api.sendMessage=orig}
});
await test('Telegram 429 keeps draft and /preview restores same revision',async()=>{
 const orig=api.sendMessage,n=posted.length;
 api.sendMessage=async a=>{if(a.text==='限流演示')throw Object.assign(Error('flood'),{code:429,parameters:{retry_after:6}});return orig(a)};
 try{await direct('限流演示')}finally{api.sendMessage=orig}
 assert.match(last().text,/6 秒/);assert.ok(!hasControl(last(),'sendpub:'));const r=db.get('u:3:publication').rev;
 await dm(3,'/preview');assert.equal(button(3,'确认发布'),'sendpub:'+r);assert.equal(posted.length,n);await press('确认发布');
 await dm(3,'/preview');assert.ok(!hasControl(last(),'sendpub:'));assert.equal(posted.length,n+1)
});
await test('photo preview combines media with controls; plain channel post excludes controls',async()=>{
 const orig=api.sendPhoto;
 try{
 api.sendPhoto=async a=>{if(a.chat_id>0)out.push(a);else posted.push(a);return {message_id:1234}};
 await tap(3,'dest:'+dst);const n=out.length;await dm(3,'',{photo:[{file_id:'image'}],caption:'测试图片'});
 assert.equal(out.length,n+1);assert.equal(last().photo,'image');await press('确认发布');assert.equal(posted.at(-1).photo,'image');assert.ok(!posted.at(-1).reply_markup)
 }finally{api.sendPhoto=orig}
});
await test('expired running lease recovered, active one respected; read-only recovery works under lock',async()=>{
 await direct('草稿保护');const key='busy:3',token='v3:'+(Date.now()+14000)+':m777';
 const n=posted.length;db.set(key,token);
 await dm(3,'测试');assert.match(last().text,/未接收/);assert.equal(db.get(key),token);
 await dm(3,'/status');assert.match(last().text,/操作锁/);
 await dm(3,'/preview');assert.equal(last().text,'草稿保护');const code=button(3,'确认发布');
 await tap(3,code);assert.equal(posted.length,n);assert.equal(db.get(key),token);
 db.set(key,'v3:'+(Date.now()-10)+':m777');await tap(3,code);assert.equal(posted.length,n+1)
});
await test('old lock expiry race null after zero retries correctly',async()=>{
 const orig=kv.compareAndSwap;let hit=0;
 kv.compareAndSwap=async(k,x,y,o)=>{if(k==='busy:3'&&x===0&&hit++===0)db.delete(k);return orig(k,x,y,o)};
 try{db.set('busy:3',0);await tap(3,'dest:'+src);assert.equal(db.get('u:3:input'),'compose:'+src);assert.ok(hit)}finally{kv.compareAndSwap=orig}
});
await test('unlock transient failure retried and never clears successor',async()=>{
 const orig=kv.compareAndSwap;let failures=0;
 kv.compareAndSwap=async(k,x,y,o)=>{if(k==='busy:3'&&y===0&&failures++===0)throw Error('lost');return orig(k,x,y,o)};
 try{await direct('释放重试');assert.ok(failures>=2);assert.equal(db.get('busy:3'),0);
 kv.compareAndSwap=async(k,x,y,o)=>{if(k==='busy:3'&&y===0)db.set(k,'successor');return orig(k,x,y,o)};
 await dm(3,'/help');assert.equal(db.get('busy:3'),'successor')
 }finally{kv.compareAndSwap=orig;db.delete('busy:3')}
});
await test('delayed multi-channel delivery: duplicate confirm blocked, status remains available',async()=>{
 await selectTwo();const n=posted.length,code=button(3,'确认发布'),orig=api.sendMessage,started=gate(),done=gate();
 api.sendMessage=async a=>{if(a.chat_id===dst&&a.text==='多选发帖'){started.resolve();await done.promise}return orig(a)};
 const job=tap(3,code);
 try{await Promise.race([started.promise,job]);assert.equal(db.get('busy:3'),0);
 await dm(3,'/status');assert.match(last().text,/请勿重发/);await tap(3,code);assert.equal(posted.length,n);
 await direct('下一个草稿')
 }finally{done.resolve();await job;api.sendMessage=orig}
 assert.equal(posted.length,n+2);await dm(3,'/status');assert.match(last().text,/发布成功 2\/2/);
 await dm(3,'/preview');assert.equal(last().text,'下一个草稿')
});
await test('concurrent confirmations only publish once',async()=>{
 await direct('一次就好');const code=button(3,'确认发布'),n=posted.length;
 await Promise.all([tap(3,code),tap(3,code),tap(3,code)]);assert.equal(posted.length,n+1)
});
await test('read-only draft recovery respects ACL and per-account scope',async()=>{
 await direct('私有草稿');await dm(71,'/preview');assert.doesNotMatch(last().text,/私有草稿/);
 await dm(1,'/deny 3');const n=out.length;await dm(3,'/preview');await dm(3,'/status');assert.equal(out.length,n);await dm(1,'/allow 3');
 await dm(3,'/cancel');await dm(3,'/preview');assert.ok(!hasControl(last(),'sendpub:'))
});
await test('callback ack lag cannot lock an already delivered prompt',async()=>{
 const orig=api.answerCallbackQuery,origSend=api.sendMessage;
 const waiting=gate(),done=gate();
 api.answerCallbackQuery=async()=>done.promise;
 api.sendMessage=async a=>{const result=await origSend(a);if(a.chat_id===3)waiting.resolve();return result};
 const job=tap(3,'dest:'+dst);
 let timer;
 try{
 await Promise.race([waiting.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ack blocked prompt')),1500)})]);
 assert.equal(db.get('busy:3'),0);await dm(3,'确认回调延迟');assert.ok(button(3,'确认发布'))
 }finally{clearTimeout(timer);done.resolve();await job;api.answerCallbackQuery=orig;api.sendMessage=origSend}
});
await test('recovered preview cannot reissue confirmation after original was submitted',async()=>{
 await direct('恢复旧预览');const saved=button(3,'确认发布'),n=posted.length;
 await dm(3,'/preview');const other=button(3,'确认发布');assert.equal(saved,other);
 await tap(3,other);await tap(3,saved);assert.equal(posted.length,n+1)
});
await test('in-flight old release cannot overwrite a newer draft',async()=>{
 await direct('旧内容');const old=button(3,'确认发布');
 await tap(3,'dest:'+dst);await tap(3,old);await dm(3,'新内容');
 assert.equal(last().text,'新内容');assert.ok(button(3,'确认发布'))
});
// Repost fan-out: use the same public/private target pair and actual callbacks.
const third=-100707;own.set(third,3);await bind(3,third);
const picker='选择目标频道（多选）',multiConfirm='确认发布到 2 个频道';
const chooseRP=async()=>{
 await press(picker);await press('⬜ 频道'+dst);await press('⬜ 频道'+third);
 await press('下一步（2）')
};
const rpLinks=async()=>{
 await dm(3,'/start');await press('♻️ 帖子重发');await press('🔗 指定重发');
 await dm(3,'https://t.me/c/505/11 https://t.me/c/505/12 https://t.me/c/505/11')
};
const resetForward=async a=>{
 if(a.chat_id<0)posted.push(a);
 return {message_id:713,text:'正文'+a.message_id,forward_origin:{type:'channel',chat:{id:a.from_chat_id},message_id:a.message_id}}
};
api.forwardMessage=resetForward;
await test('repost picker starts empty, deselect, retain, stale buttons ignored',async()=>{
 await startRP();await press(picker);
 assert.ok(!privateLast(3).reply_markup.inline_keyboard.flat().some(b=>b.text.startsWith('下一步')));
 const add=button(3,'⬜ 频道'+dst);await tap(3,add);await tap(3,add);
 assert.deepEqual(db.get('u:3:rp').selection,[String(dst)]);
 await press('⬜ 频道'+src);await press('✅ 频道'+src);await press('下一步（1）');
 await press(picker);assert.ok(button(3,'✅ 频道'+dst));await press('返回设置');
 await tap(3,add);assert.deepEqual(db.get('u:3:rp').targets,[String(dst)]);assert.match(last().text,/过期/)
});
await test('repost toggles update existing Telegram message',async()=>{
 await startRP();await press(picker);const data=button(3,'⬜ 频道'+dst);
 await cb({id:String(++seq),from:{id:3},data,message:{chat:{id:3,type:'private'},message_id:123,reply_markup:privateLast(3).reply_markup}});
 assert.equal(edits.at(-1).message_id,123);assert.match(edits.at(-1).text,/已选 1/);
 assert.ok(edits.at(-1).reply_markup.inline_keyboard.flat().some(b=>b.text==='✅ 频道'+dst))
});
await test('specified copy identical content and templates; two destinations, no accidental source',async()=>{
 const n=posted.length;let reads=0;
 api.forwardMessage=async a=>{if(a.chat_id===3)reads++;return resetForward(a)};
 try{
 await rpLinks();await chooseRP();await press('尾部 · 无');await press('签名');await press('按钮 · 无');await press('入口');await press('查看预览');
 assert.match(last().text,/2 条 × 2 个频道 = 4 次发布/);assert.equal(posted.length,n);
 const code=button(3,multiConfirm);await Promise.all([tap(3,code),tap(3,code)]);
 assert.equal(reads,4);assert.match(last().text,/重发成功 4\/4/);
 const batch=posted.slice(n);assert.deepEqual(batch.map(a=>a.chat_id),[dst,dst,third,third]);
 assert.deepEqual(batch.map(a=>a.text),['正文11\n\n阿飞','正文12\n\n阿飞','正文11\n\n阿飞','正文12\n\n阿飞']);
 assert.ok(batch.every(a=>a.reply_markup.inline_keyboard[0][0].url==='https://t.me/afei751'));
 await tap(3,code);assert.equal(posted.length,n+4);
 await dm(3,'/status');assert.match(last().text,/重发成功 4\/4/)
 }finally{api.forwardMessage=resetForward}
});
await test('random forwards use identical numbers, preserve targets on reroll and reject stale confirmation',async()=>{
 const n=posted.length;await randomRP();await press('指定历史范围');
 await dm(3,'https://t.me/c/505/1 https://t.me/c/505/50');await press('3 条');await chooseRP();await press('保留来源');await press('查看预览');
 const old=button(3,multiConfirm);await press('换一批');
 const nums=db.get('u:3:rp').items.map(i=>i.n),current=button(3,multiConfirm);
 await tap(3,old);assert.equal(posted.length,n);await tap(3,current);
 assert.deepEqual(posted.slice(n).map(a=>a.message_id),[...nums,...nums]);
 assert.deepEqual(posted.slice(n).map(a=>a.chat_id),[dst,dst,dst,third,third,third]);
 assert.ok(posted.slice(n).every(a=>a.from_chat_id===src));
});
await test('repost skip destination revoked after preview; others receive batch',async()=>{
 const n=posted.length;await rpLinks();await chooseRP();await press('查看预览');own.delete(dst);
 try{await press(multiConfirm);assert.deepEqual(posted.slice(n).map(a=>a.chat_id),[third,third]);assert.match(last().text,/跳过/);assert.match(last().text,/2\/4/)}
 finally{own.set(dst,3)}
});
await test('withdrawn origin permission blocks entire batch',async()=>{
 const n=posted.length;await startRP();await chooseRP();await press('查看预览');own.delete(src);
 try{await press(multiConfirm);assert.equal(posted.length,n);assert.match(last().text,/权限/)}finally{own.set(src,3)}
});
await test('repost changed original omitted in every destination',async()=>{
 const n=posted.length;await rpLinks();await chooseRP();await press('查看预览');
 api.forwardMessage=async a=>({...await resetForward(a),text:a.message_id===11?'已修改':'正文12'});
 try{await press(multiConfirm);assert.deepEqual(posted.slice(n).map(a=>a.text),['正文12','正文12']);assert.match(last().text,/跳过：#11/)}finally{api.forwardMessage=resetForward}
});
await test('repost delivery error isolated to first destination',async()=>{
 const n=posted.length;await rpLinks();await chooseRP();await press('查看预览');
 const original=api.sendMessage;api.sendMessage=async a=>{if(a.chat_id===dst)throw Error('delivery error');return original(a)};
 try{await press(multiConfirm);assert.deepEqual(posted.slice(n).map(a=>a.chat_id),[third,third]);assert.match(last().text,/未确认/)}finally{api.sendMessage=original}
});
await test('repost 429 stops remaining sends with no automatic retry',async()=>{
 const n=posted.length;await rpLinks();await chooseRP();await press('查看预览');
 const original=api.sendMessage;api.sendMessage=async a=>{if(a.chat_id===dst)throw Object.assign(Error('flood'),{code:429,parameters:{retry_after:8}});return original(a)};
 try{await press(multiConfirm);assert.equal(posted.length,n);assert.match(last().text,/请等 8 秒/)}finally{api.sendMessage=original}
});
await test('cancel multi repost makes old send button unusable',async()=>{
 const n=posted.length;await startRP();await chooseRP();await press('查看预览');const code=button(3,multiConfirm);await dm(3,'/cancel');await tap(3,code);assert.equal(posted.length,n)
});
const bigUser=71;
const many=Array.from({length:50},(_,i)=>String(-1009000-i));
const manyConfig={v:1,c:Object.fromEntries(many.map((k,i)=>[k,{title:'目标'+i,mode:'manual',u:''}])),t:{},version:8};
for(const k of many)own.set(Number(k),bigUser);
db.set('u:71:config',manyConfig);
const pick71=label=>tap(bigUser,button(bigUser,label));
const multi71=()=>db.get('u:71:pubsel').ids;
const res71=()=>db.get('u:71:rp').selection;
const start71=async()=>{await tap(71,'rp');await pick71('🔗 指定重发');await dm(71,'https://t.me/c/9000/12');await pick71('选择目标频道（多选）')};
await test('50 channel publisher: select all across pages and deselect individual or clear',async()=>{
 await tap(71,'publish');assert.match(last().text,/已选 0\/50/);
 await pick71('全选');assert.deepEqual(multi71(),many);
 await pick71('下一页');await pick71('✅ 目标11');assert.equal(multi71().length,49);
 await pick71('上一页');assert.equal(multi71().includes(many[11]),false);
 await pick71('取消全选');assert.deepEqual(multi71(),[]);
 assert.ok(!hasControl(last(),'nextpub:'));await pick71('全选');
 const old=button(71,'取消全选');await pick71('下一步（50）');await tap(71,old);
 assert.equal(multi71().length,50);await dm(71,'50 频道测试');
 assert.ok(button(71,'确认发布'));assert.deepEqual(db.get('u:71:publication').ids,many)
});
await test('50 channel publish once, one summary and one identity lookup',async()=>{
 const n=posted.length,before=out.length,old=api.getMe;let calls=0;
 api.getMe=async()=>{calls++;return old()};
 try{await pick71('确认发布');assert.equal(calls,1);assert.deepEqual(posted.slice(n).map(a=>a.chat_id),many.map(Number));
 const results=out.slice(before).filter(a=>a.chat_id===71);assert.equal(results.length,1);assert.match(last().text,/50\/50/)}
 finally{api.getMe=old}
});
await test('50 channel repost all pages, clear, all except source',async()=>{
 await start71();assert.ok(!hasControl(last(),'rp:next'));await pick71('全选');assert.deepEqual(res71(),many);
 assert.match(last().text,/将发回原频道/);await pick71('下一页');await pick71('取消全选');assert.deepEqual(res71(),[]);
 await pick71('全选其他频道');assert.deepEqual(res71(),many.slice(1));
 await pick71('✅ 目标15');assert.equal(res71().length,48);await pick71('上一页');
 await pick71('下一步（48）');assert.match(last().text,/48 次发布/);await pick71('查看预览');
 const n=posted.length;await pick71('确认发布到 48 个频道');
 assert.deepEqual(posted.slice(n).map(a=>a.chat_id),many.filter((_,i)=>i!==0&&i!==15).map(Number));
 assert.match(last().text,/48\/48/)
});
await test('previous targets opt-in, independent per flow and user, omit unbound IDs',async()=>{
 await tap(71,'publish');assert.deepEqual(multi71(),[]);await pick71('沿用上次（50）');assert.deepEqual(multi71(),many);
 await start71();assert.deepEqual(res71(),[]);await pick71('沿用上次（48）');assert.equal(res71().length,48);
 const ch=manyConfig.c[many[5]];delete manyConfig.c[many[5]];
 try{
 await tap(71,'publish');await pick71('沿用上次（49）');assert.ok(!multi71().includes(many[5]));
 await start71();await pick71('沿用上次（47）');assert.ok(!res71().includes(many[5]));
 await tap(3,'publish');assert.doesNotMatch(last().text,/目标49/);assert.ok(!db.get('u:3:pubsel').last.includes(many[5]))
 }finally{manyConfig.c[many[5]]=ch}
});
await test('rapid repeated all and clear update private panel without extra messages',async()=>{
 await tap(71,'publish');let panel=last();const n=out.length;
 for(const label of ['全选','全选','取消全选','取消全选']){
 const data=panel.reply_markup.inline_keyboard.flat().find(b=>b.text===label).callback_data;
 await cb({id:String(++seq),from:{id:71},data,message:{message_id:650,chat:{type:'private',id:71},reply_markup:panel.reply_markup}});
 panel=edits.at(-1);assert.equal(panel.message_id,650)
 }
 assert.equal(out.length,n);assert.deepEqual(multi71(),[])
});
await test('random repost all except source from shared picker',async()=>{
 await randomRP();await press('指定历史范围');await dm(3,'https://t.me/c/505/1 https://t.me/c/505/50');await press('2 条');await press(picker);
 await press('全选');await press('取消全选');await press('全选其他频道');
 assert.deepEqual(db.get('u:3:rp').selection,Object.keys(config(3).c).filter(k=>k!==String(src)));
 await dm(3,'/cancel')
});
await test('long duplicate names fit Telegram message and callback sizes',async()=>{
 const p=context(71),c=Object.fromEntries(many.map(k=>[k,{title:'频道名字'.repeat(30)}]));
 const state={ids:[]},mk=op=>p.btn(op,'rp:choose:123:'+op);
 const {rows}=await p.picker(c,state,'all',(label,op)=>p.btn(label,'rp:choose:123:'+op),mk,[],many[0]);
 assert.equal(new Set(p.channelNames(c,many)).size,50);
 assert.ok(p.channelNames(c,many).join('、').length<3400);assert.ok(rows.flat().every(b=>Buffer.byteLength(b.callback_data)<=64));
});
await test('unchanged panel is silent; private message missing falls back to send',async()=>{
 const original=api.editMessageText,ctx71=context(71),m={message:{message_id:7,chat:{type:'private',id:71}}},n=out.length;
 try{
 api.editMessageText=async()=>{throw Error('message is not modified')};await ctx71.panel(m,'未变',[]);assert.equal(out.length,n);
 api.editMessageText=async()=>{throw Error('message to edit not found')};await ctx71.panel(m,'重新显示',[]);assert.equal(out.length,n+1)
 }finally{api.editMessageText=original}
});
console.log(total,'tests')
