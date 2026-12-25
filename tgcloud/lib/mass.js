import {api,InputFile} from 'sdk';
export function create(ctx){
const {owner,kv,get,btn,send,check,buttons,verify,link,content,request}=ctx;
const labels={text:'正文/说明替换',file:'文件改名',photo:'按样图换图'};
const save=p=>kv.set('mass',p,{ttl:900});
function substitute(t,entities,a,b){
 check(a&&a!==b,'原文不能为空或与新文相同');
 const spots=[];for(let i=t.indexOf(a);i>=0;i=t.indexOf(a,i+a.length))spots.push(i);
 const shift=b.length-a.length;
 const fmt=entities.map(e=>{
 const l=e.offset,r=l+e.length;
 check(!spots.some(i=>(l>i&&l<i+a.length)||(r>i&&r<i+a.length)),'匹配跨格式边界');
 return {...e,offset:l+shift*spots.filter(i=>i+a.length<=l).length,length:e.length+shift*spots.filter(i=>i>=l&&i+a.length<=r).length}
 }).filter(e=>e.length>0);
 return {text:t.split(a).join(b),entities:fmt}
}
function match(m,p){
 const t=m.text||m.caption||'',name=m.document?.file_name||'',photo=m.photo?.at(-1);
 if(m.media_group_id)return null;
 if(p.mode==='file'){
 if(!name.includes(p.a))return null;
 const next=name.split(p.a).join(p.b);
 check(next.trim()&&next.length<=120&&!/[\\/:*?"<>|\x00-\x1f]/.test(next)&&next.split('.').at(-1)===name.split('.').at(-1),'文件名或扩展名无效');
 check(m.document.file_size>0&&m.document.file_size<=20*1024*1024,'文件大小未知或超过20MB');
 return {desc:name+' → '+next,name:next}
 }
 if(p.mode==='text'){
 if(!t.includes(p.a))return null;
 const q=substitute(t,m.entities||m.caption_entities||[],p.a,p.b);
 check(q.text.trim()&&q.text.length<=(m.text?4096:1024),'结果为空或超长');
 return {desc:q.text.slice(0,100),...q}
 }
 if(p.mode==='photo'&&photo&&photo.file_unique_id===p.sample)return {desc:labels[p.mode]};
 return null
}
async function read(id,n){
 const m=await api.forwardMessage({chat_id:owner,from_chat_id:Number(id),message_id:n,disable_notification:true});
 check(m.forward_origin?.type==='channel'&&String(m.forward_origin.chat.id)===id&&m.forward_origin.message_id===n,'无法确认来源');
 return m
}
function stamp(m){
 return JSON.stringify([m.text,m.caption,m.entities,m.caption_entities,m.document?.file_unique_id,m.document?.file_name,m.photo?.at(-1)?.file_unique_id,m.forward_origin.date])
}
async function execute(m,p,n,d){
 const q=match(m,p);check(q,'条件已改变');
 const addr={chat_id:Number(p.id),message_id:n};
 const reply_markup={inline_keyboard:p.button==='0'?[]:buttons(d.t[p.button].lines)};
 const caption=m.caption||'',caption_entities=m.caption_entities||[];
 if(p.mode==='text')return m.text?request('editMessageText',{...addr,reply_markup,text:q.text,entities:q.entities,link_preview_options:m.link_preview_options||{}}):request('editMessageCaption',{...addr,reply_markup,caption:q.text,caption_entities:q.entities,show_caption_above_media:!!m.show_caption_above_media});
 const media=p.mode==='file'?{type:'document',media:new InputFile(await api.getFileContent(m.document.file_id),q.name,{type:m.document.mime_type||'application/octet-stream'})}:{type:'photo',media:p.newPhoto,show_caption_above_media:!!m.show_caption_above_media,has_spoiler:!!m.has_media_spoiler};
 return request('editMessageMedia',{...addr,reply_markup,media:{...media,caption,caption_entities}})
}
async function links(p,wait){
 await save(p);
 return wait('massLinks','发送同一频道 1–5 条原帖链接，空格或换行分隔。仅单条原帖，勿选相册。机器人会在预览和执行时各转发一份到这里核对。受保护内容无法读取。')
}
async function review(p,d){
 p.rev=String(await kv.incr('revision'));await save(p);
 const rows=Object.keys(d.t).filter(i=>d.t[i].kind==='b').map(i=>[btn(d.t[i].name,'massBtn:'+p.rev+'-'+i)]);
 rows.push([btn('指定无按钮（清空原按钮）','massBtn:'+p.rev+'-0')]);
 if(p.button)rows.push([{...btn('确认修改','massGo:'+p.rev),style:'primary'}]);
 rows.push([btn('取消','home')]);
 return send(d.c[p.id].title+' · '+labels[p.mode]+'\n'+p.report.join('\n')+('\n转发未必带原按钮，请为这批帖子统一指定按钮，将覆盖原按钮。当前：'+(p.button==='0'?'清空':d.t[p.button]?.name||'待选')),rows)
}
async function mass(cmd,x,m,d,wait,fromLinks){
 const text=m.text||'';
 if(cmd==='mass'){
 await kv.delete('mass');
 return send('批量修改 · 选择同一频道 1–5 条普通原帖。执行前会预览，所有命中帖需统一指定按钮。',Object.keys(labels).map(k=>[btn(labels[k],'massStart:'+k)]).concat([[btn('首页','home')]]))
 }
 if(cmd==='massStart'){
 check(Object.hasOwn(labels,x),'菜单已更新，请发 /start');await save({mode:x,v:d.version||0});
 return wait('massRule',x==='photo'?'直接转发样图。只匹配相同 Telegram 照片 ID。':'第一行原文，第二行新文。只发一行表示移除该文字。')
 }
 const p=await get('mass');check(p&&Object.hasOwn(labels,p.mode)&&p.v===(d.version||0),'任务失效，请重新选择');
 if(cmd==='massRule'){
 if(p.mode==='photo'){
 check(m.photo,'请发照片');p.sample=m.photo.at(-1).file_unique_id;
 await save(p);return wait('massPhoto','请发送新的替换图片')
 }else{
 const [a,b='',...extra]=text.split('\n');check(a.trim()&&!extra.length&&a!==b,'输入格式无效');p.a=a;p.b=b
 }
 return links(p,wait)
 }
 if(cmd==='massPhoto'){check(m.photo,'请发送图片');p.newPhoto=m.photo.at(-1).file_id;return links(p,wait)}
 if(cmd==='massLinks'){
 const a=await fromLinks(text);p.v=d.version||0;
 check(a.length<=5&&a.every(q=>q.id===a[0].id),'限同频道5条链接');
 p.id=a[0].id;await verify(Number(p.id));p.hits=[];p.report=[];
 await kv.delete('input');
 for(const n of new Set(a.map(i=>i.n))){
 try{await verify(Number(p.id));const current=await read(p.id,n),q=match(current,p);
 if(q)p.hits.push({n,stamp:stamp(current)});
 p.report.push('#'+n+' '+(q?q.desc:'未命中或不支持'))
 }catch(e){p.report.push('#'+n+' 跳过 '+e.message.slice(0,90))}
 }
 check(p.hits.length,p.report.join('\n'));return review(p,d)
 }
 if(cmd==='massBtn'){
 const [r,i]=x.split('-');check(r===p.rev&&(i==='0'||d.t[i]?.kind==='b'),'面板已过期');p.button=i;return review(p,d)
 }
 check(p.hits?.length&&x===p.rev,'面板已过期');
 check(cmd==='massGo'&&p.button);
 await verify(Number(p.id));check(await kv.add('done:'+p.rev,1,{ttl:1800}),'请勿重复提交');
 await kv.delete('input');await kv.delete('mass');
 const log=[];
 for(const h of p.hits){
 try{await verify(Number(p.id));const current=await read(p.id,h.n);check(stamp(current)===h.stamp,'原帖有变化');await verify(Number(p.id));await execute(current,p,h.n,d);log.push('#'+h.n+' 已完成')}
 catch(e){log.push('#'+h.n+' 未完成 '+e.message.slice(0,100))}
 }
 return send(log.join('\n'),[[btn('首页','home')]])
}
return {mass,match,substitute}
}
