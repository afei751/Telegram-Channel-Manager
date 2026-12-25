import {api,kv as storage} from 'sdk';
const kinds=['photo','animation','video','audio','voice','document'];
const kind=m=>kinds.find(k=>m[k])||(m.text?'text':'');
const key=id=>'recent:'+id;
const recent=async id=>JSON.parse(await storage.get(key(id),{consistent:true})||'[]');
export async function record(m){
 if(!m.message_id||!kind(m)||m.forward_origin||m.has_protected_content||m.media_group_id||m.paid_media)return;
 const k=key(m.chat.id);
 for(let i=0;i<3;i++){
 const old=await storage.get(k,{consistent:true});
 const nums=JSON.parse(old||'[]');if(nums.includes(m.message_id))return;
 const next=[m.message_id,...nums].slice(0,300);
 if((await storage.compareAndSwap(k,old,JSON.stringify(next),{ttl:2592000})).ok)return
 }
}
function sample(p){
 const a=p.pool?.slice()||[],size=a.length||(p.hi-p.lo+1);
 const used=new Set(p.items?.map(i=>i.n)||[]);
 const result=[];
 // Sparse Fisher-Yates for long numeric intervals.
 const swaps=new Map();
 for(let left=size;left>0&&result.length<10;left--){
 const j=Math.floor(Math.random()*left),v=swaps.get(j)??j;
 swaps.set(j,swaps.get(left-1)??(left-1));
 const n=a.length?a[v]:p.lo+v;
 if(!used.has(n))result.push(n)
 }
 return result
}
export async function repost(ctx,d,action,rev,arg,text,wait,m,finish,ensureLease){
 const {get,kv,send,btn,owner,verify,check,link,buttons,request}=ctx;
 const end=[btn('取消','home')],ids=Object.keys(d.c);
 let p=await get('rp');
 if(!action){
 await kv.delete('rp');
 return send('帖子重发 · 仅限已绑定且有权限的频道。读取时会转发到你的私聊。',[
 [btn('🎲 随机重发','rp:random'),btn('🔗 指定重发','rp:links')],end])
 }
 const list=(title,cmd)=>send(ids.length?title:'请先添加频道',ids.map(i=>[btn(d.c[i].title,cmd+i)]).concat([[btn('添加频道','bind')],end]));
 if(action==='random')return list('从哪个频道抽取？','rp:source:');
 if(action==='links')return wait('rp:specified','发送同一频道的 1–5 条帖子链接，空格或换行分隔。');
 const save=async()=>{ensureLease();p.r=String(await kv.incr('revision'));await kv.set('rp',p,{ttl:900})};
 const B=(name,cmd,x='')=>btn(name,'rp:'+cmd+':'+p.r+':'+x);
 const source=async()=>{
 check(d.c[p.src],'来源频道已移除');
 const ch=await verify(Number(p.src),true);
 check(!ch.has_protected_content,'来源频道禁止转发')
 };
 const targets=()=>p.targets||[p.dst];
 const names=()=>ctx.channelNames(d.c,targets()).join('、');
 const summary=n=>'来源：'+d.c[p.src].title+'\n目标（'+targets().length+'）：'+names()+'\n'+n+' 条 × '+targets().length+' 个频道 = '+(n*targets().length)+' 次发布';
 const settings=async()=>{
 delete p.selection;delete p.page;delete p.last;delete p.ready;
 await kv.delete('input');await save();await finish();
 return ctx.panel(m,summary(p.count)+'\n'+(p.forward?'保留转发来源，无法加模板':'复制正文和媒体，不复制原按钮。尾部追加在原文后。'),[
 [B('选择目标频道（多选）','target')],
 [B((p.forward?'':'✓ ')+'复制发布','mode','copy'),B((p.forward?'✓ ':'')+'保留来源','mode','forward')],
 ...p.forward?[]:[[B('尾部 · '+(d.t[p.f]?.name||'无'),'pick','f'),B('按钮 · '+(d.t[p.b]?.name||'无'),'pick','b')]],
 [B('查看预览','preview')],end])
 };
 if(action==='source'||action==='specified'){
 p={v:d.version||0,src:rev,dst:rev};
 if(action==='specified'){
 const links=text.trim().split(/\s+/).map(s=>link(s,d.c));
 p.src=p.dst=links[0].id;
 check(links.length<=5&&links.every(l=>l.id===p.src&&l.n<=2147483647),'请发同频道 1–5 条有效链接');
 p.fixed=[...new Set(links.map(l=>l.n))];p.count=p.fixed.length;
 await source();return settings()
 }
 await source();await save();
 const n=(await recent(p.src)).length;
 return send('近期记录 '+n+' 条。更早的帖子可指定起止链接。',[
 ...(n?[[B('从近期记录抽取','pool')]]:[]),[B('指定历史范围','range')],end])
 }
 check(p&&rev===p.r&&p.v===(d.version||0)&&d.c[p.src]&&targets().length&&targets().every(id=>d.c[id]),'操作过期，请重新打开帖子重发');
 if(action==='range')return wait('rp:bounds:'+rev,'发送该频道的两条帖子链接，空格或换行分隔，范围包含两端。');
 if(action==='pool'||action==='bounds'){
 if(action==='pool')p.pool=await recent(p.src);
 else{
 const a=text.trim().split(/\s+/).map(s=>link(s,d.c));
 check(a.length===2&&a.every(l=>l.id===p.src&&l.n<=2147483647),'需要所选频道的两条链接');
 [p.lo,p.hi]=a.map(l=>l.n).sort((a,b)=>a-b);await kv.delete('input')
 }
 await save();return send('随机抽取几条？每批最多 5 条。',[[1,2,3,4,5].map(i=>B(i+' 条','count',i)),end])
 }
 if(action==='count'){check(/^[1-5]$/.test(arg));p.count=Number(arg);return settings()}
 if(['target','choose','next'].includes(action)){
 if(action==='target'){
 p.selection=p.targets?.slice()||[];
 p.page=0;p.last=await ctx.previous('rp');
 delete p.ready;
 await save()
 }else{
 check(Array.isArray(p.selection),'请重新选择目标频道');
 if(action==='next'){
 check(p.selection.length&&p.selection.every(id=>d.c[id]),'请至少勾选一个目标频道');
 p.targets=[...new Set(p.selection)];
 return settings()
 }
 }
 const sel={ids:p.selection,page:p.page,last:p.last};
 const {title,rows}=await ctx.picker(d.c,sel,action==='choose'?arg:'',
 (label,op)=>B(label,'choose',op),label=>B(label,'next'),[B('返回设置','back'),...end],p.src);
 if(action==='choose'){
 p.selection=sel.ids;p.page=sel.page;
 ensureLease();await kv.set('rp',p,{ttl:900})
 }
 return ctx.panel(m,title,rows)
 }
 if(action==='mode'){p.forward=arg==='forward';return settings()}
 if(action==='pick')return ctx.panel(m,'选择模板',Object.keys(d.t).filter(k=>d.t[k].kind===arg).map(k=>[B(d.t[k].name,arg,k)]).concat([[B('不添加',arg)],end]));
 if(action==='f'||action==='b'){check(!arg||d.t[arg]?.kind===action);p[action]=arg;return settings()}
 if(action==='back')return settings();
 check(['preview','again','send'].includes(action)&&p.count);
 await source();
 const from_chat_id=Number(p.src),destinations=targets();
 const read=async n=>{
 const m=await api.forwardMessage({chat_id:owner,from_chat_id,message_id:n,disable_notification:true});
 const o=m.forward_origin,k=kind(m);
 if(o?.type!=='channel'||o.chat.id!==from_chat_id||o.message_id!==n||!k||m.media_group_id||m.paid_media||m.has_protected_content)return null;
 const file=k==='photo'?m.photo.at(-1):m[k];
 return {n,k,file:file?.file_id,stamp:JSON.stringify([k,file?.file_unique_id,m.text||m.caption||'',m.entities||m.caption_entities||[],!!m.has_media_spoiler,!!m.show_caption_above_media]),spoiler:m.has_media_spoiler,above:m.show_caption_above_media}
 };
 async function deliver(i,chat_id){
 if(p.forward)return api.forwardMessage({chat_id,from_chat_id,message_id:i.n});
 const [,,body,e]=JSON.parse(i.stamp),f=d.t[p.f],b=d.t[p.b],sep=body?'\n\n':'';
 const suffix=f&&!body.endsWith(f.text)?sep+f.text:'';
 const t=body+suffix,entities=e.concat(suffix?f.entities.map(a=>({...a,offset:a.offset+body.length+sep.length})):[]);
 check(t.length<=(i.k==='text'?4096:1024),'追加后超长，请取消尾部');
 const args={chat_id,...b?{reply_markup:{inline_keyboard:buttons(b.lines)}}:{}};
 const result=i.k==='text'?await request('sendMessage',{...args,text:t,entities}):await request('send'+i.k[0].toUpperCase()+i.k.slice(1),{...args,[i.k]:i.file,caption:t,caption_entities:entities,...i.spoiler?{has_spoiler:true}:{},...i.above?{show_caption_above_media:true}:{}});
 if(chat_id!==owner&&suffix&&result.message_id)await kv.set('post:'+chat_id+':'+result.message_id,{suffix}).catch(()=>{});
 return result
 }
 if(action==='send'){
 check(p.ready===rev&&p.items?.length,'请先预览');
 ensureLease();
 check(await kv.add('rp-sent:'+rev,1,{ttl:86400}),'已经提交，请检查频道');
 const total=p.items.length*destinations.length;
 const statusKey='u:'+owner+':lastRp';
 let progress='#'+rev+' 已提交，共 '+total+' 次发布，结果待核对，请勿重发。';
 await ctx.rememberTargets('rp',destinations);
 await kv.set('lastRp',progress,{ttl:86400}).catch(()=>{});
 await kv.delete('rp');
 await finish();
 const fresh=[],skips=[],report=[];
 let ok=0,stop='';
 // One re-read per source post, regardless of the number of destinations.
 for(const item of p.items){
 try{
 const current=await read(item.n);
 if(current?.stamp===item.stamp)fresh.push(current);
 else skips.push('#'+item.n)
 }catch(e){
 if(Number(e.code??e.error_code)===400){skips.push('#'+item.n);continue}
 stop='读取原帖失败，已停止。'+String(e.message).slice(0,90);break
 }
 }
 for(const id of destinations){
 if(stop||!fresh.length)break;
 const label=d.c[id].title+' ('+id+')';
 try{await verify(Number(id),false,true)}
 catch(e){
 report.push(label+' · 跳过：'+String(e.message).slice(0,75));
 if(Number(e.code??e.error_code)===429)stop='Telegram 限流，已停止。';
 continue
 }
 const outcomes=[];
 for(const item of fresh){
 try{
 const result=await deliver(item,Number(id));
 ok++;outcomes.push('#'+item.n+' → #'+result.message_id)
 }catch(e){
 outcomes.push('#'+item.n+' 未确认，请检查该频道。'+String(e.message).slice(0,75));
 if(Number(e.code??e.error_code)===429)stop='Telegram 限流，已停止。'+(e.parameters?.retry_after?'请等 '+e.parameters.retry_after+' 秒。':'');
 break
 }
 }
 report.push(label+' · '+outcomes.join('，'))
 }
 const summaryText='重发成功 '+ok+'/'+total+' · 已处理 '+report.length+'/'+destinations.length+' 个频道'+
 (skips.length?'\n原帖变化或不可用，全部目标跳过：'+skips.join('、'):'')+(stop?'\n'+stop:'');
 await storage.compareAndSwap(statusKey,progress,'#'+rev+' '+summaryText,{ttl:86400}).catch(()=>{});
 return ctx.reportPages(summaryText,report,[[btn('继续重发','rp'),btn('首页','home')]])
 }
 const candidates=p.fixed||(action!=='again'&&p.items?.length?p.items.map(i=>i.n):sample(p));
 if(!candidates.length)return send('没有其他候选帖子，请扩大范围。',[[B('返回设置','back')],end]);
 const items=[];
 for(const n of candidates){
 let i;
 try{i=await read(n)}catch(e){if(Number(e.code??e.error_code)===400)continue;throw e}
 if(i)items.push(i);
 if(items.length>=p.count)break
 }
 if(!items.length)return send('本次没有找到可用单帖，请换范围或检查链接。',[[B('返回设置','back')],end]);
 if(!p.forward){
 await send('以下为复制发布效果 ↓');
 for(const i of items)await deliver(i,owner)
 }
 p.items=JSON.parse(JSON.stringify(items));
 ensureLease();
 check(encodeURIComponent(JSON.stringify(p)).length<57000,'本批内容过长，请减少条数');
 p.ready=String(await kv.incr('revision'));p.r=p.ready;await kv.set('rp',p,{ttl:900});
 await finish();
 return send(summary(items.length)+'\n'+(p.forward?'保留来源':'复制发布')+'\n仅发布 '+items.length+'/'+p.count+' 条：'+items.map(i=>'#'+i.n).join('、')+'\n确认时会再次转发到私聊核对。',[
 [B(destinations.length===1?'确认发布 '+items.length+' 条':'确认发布到 '+destinations.length+' 个频道','send')],...p.fixed?[]:[[B('换一批','again')]],[B('返回设置','back'),...end]])
}
