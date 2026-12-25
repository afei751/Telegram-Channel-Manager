import {record} from './repost.js';
import {api,kv as storage} from 'sdk';
export function create(ctx,finish=async()=>{},ensureLease=()=>{}){
const {owner,kv,get,btn,send,check,buttons,verify,link,content,request}=ctx;
const media=['photo','document','video','audio','animation','voice'];
async function publish(cmd,x,y,z,m,d,wait,snapshot){
 const names=ids=>ctx.channelNames(d.c,ids).join('、');
 const version=d.version||0;
 if(['publish','choosepub','nextpub'].includes(cmd)){
 const all=Object.keys(d.c);
 if(!all.length)return send('请先添加频道',[[btn('添加频道','bind'),btn('返回','home')]]);
 const sel=cmd==='publish'?{ids:[],last:await ctx.previous('pub'),v:version,r:String(await kv.incr('revision'))}:await get('pubsel');
 check(sel&&sel.v===version&&(cmd==='publish'||sel.r===x),'选择已过期，请重新点立即发帖');
 if(cmd==='nextpub'){
 check(sel.ids.length,'请至少勾选一个频道');
 const frozen={ids:sel.ids,v:version,r:String(await kv.incr('revision'))};
 await kv.set('pubsel',frozen,{ttl:1800});
 await kv.delete('publication');
 return wait('compose:multi:'+frozen.r,'发往 '+sel.ids.length+' 个频道：'+names(sel.ids)+'。发送一条内容，不支持相册。'+(sel.ids.length>1?'多选默认不加尾部和按钮，预览时可统一设置。':''))
 }
 const {title,rows}=await ctx.picker(d.c,sel,cmd==='choosepub'?y:'',
 (label,op)=>btn(label,'choosepub:'+sel.r+':'+op),label=>btn(label,'nextpub:'+sel.r),
 [btn('添加频道','bind'),btn('返回','home')]);
 ensureLease();
 await kv.set('pubsel',sel,{ttl:1800});
 if(cmd==='choosepub')return ctx.panel(m,title,rows);
 await finish();return send(title,rows)
 }
 if(cmd==='dest'){await kv.delete('pubsel');check(d.c[x],'请重新选择频道');await kv.delete('publication');return wait('compose:'+x,'发往 '+d.c[x].title+'。发送一条文字、单张图片、视频、音频或文件，可带说明。请勿发送相册。')}
 let p=snapshot||(cmd==='compose'?null:await get('publication'));
 if(cmd==='compose'){
 const type=media.find(k=>m[k]);
 check(!m.media_group_id&&(type||m.text),'不支持相册或此消息类型');
 const sel=x==='multi'?await get('pubsel'):null;
 if(x==='multi')check(sel&&sel.r===y&&sel.v===version,'所选频道已过期，请重新选择');
 const ids=sel?sel.ids:[x];
 check(ids.length&&ids.every(id=>d.c[id]),'频道已变化，请重新选择');
 const c=ids.length===1?d.c[ids[0]]:{};
 p={ids,id:ids[0],type:type||'text',file:type==='photo'?m.photo.at(-1).file_id:type?m[type].file_id:'',text:m.text||m.caption||'',e:m.entities||m.caption_entities||[],f:c.f||'',b:c.b||'',v:d.version||0};

 }else check(p&&p.rev===x&&p.v===(d.version||0),'草稿已失效，请重新发帖');
 if(cmd!=='resume')ensureLease();
 const targets=p.ids||[p.id];
 check(targets.every(id=>d.c[id]),'目标频道已变化，请重新发帖');
 if(cmd==='pubtargets'){
 await finish();
 return send('预览 #'+p.rev+' · 共 '+targets.length+' 个目标频道\n'+targets.map(id=>d.c[id].title.slice(0,42)+' ('+id+')').join('\n'));
 }
 if(cmd==='redopub'){
 const r=String(await kv.incr('revision'));
 await kv.set('pubsel',{ids:targets,v:version,r},{ttl:1800});await kv.delete('publication');
 return wait('compose:multi:'+r,'重新发送内容至 '+names(targets))
 }
 if(cmd==='pubedit')return wait('pubtext:'+p.rev,'发送新的文字或媒体说明，保留原媒体和所选模板。');
 if(cmd==='pubtext'){check(m.text&&!m.forward_origin,'请直接输入文字');p.text=m.text;p.e=m.entities||[]}
 if(cmd==='pickpub'){
 const rows=Object.keys(d.t).filter(i=>d.t[i].kind===y).map(i=>[btn(d.t[i].name,'pubset:'+x+':'+y+':'+i)]);
 await finish();return send('选择本帖模板',rows.concat([[btn('不添加','pubset:'+x+':'+y+':0')],[btn('返回预览','pubback:'+x)]]))
 }
 if(cmd==='pubset'){check(['f','b'].includes(y));p[y]=z==='0'?'':z;}
 const f=d.t[p.f],b=d.t[p.b],sep=p.text?'\n\n':'';
 const offset=p.text.length+sep.length;
 const text=p.text+(f?sep+f.text:''),entities=p.e.concat(f?f.entities.map(e=>({...e,offset:e.offset+offset})):[]);
 const ok=text.length<=(p.type==='text'?4096:1024);
 async function deliver(chat_id,controls=[]){
 const rows=(b?buttons(b.lines):[]).concat(controls);
 const args={chat_id,...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})};
 if(p.type==='text')return request('sendMessage',{...args,text,entities});
 return request('send'+p.type[0].toUpperCase()+p.type.slice(1),{...args,[p.type]:p.file,caption:text,caption_entities:entities})
 }
 if(cmd==='sendpub'){
 check(ok,'内容过长');
 check(await kv.add('sent:'+x,1,{ttl:86400}),'已经提交，请查看频道');
 const status=async (text,initial=false)=>{
 const key='u:'+owner+':lastPub';
 const value=JSON.stringify({r:x,text});
 if(initial)await kv.set('lastPub',value,{ttl:86400});
 else{
 const previous=await get('lastPub');
 if(previous&&JSON.parse(previous).r===x)await storage.compareAndSwap(key,previous,value,{ttl:86400})
 }
 };
 await ctx.rememberTargets('pub',targets);
 await status('已提交 '+targets.length+' 个频道，结果待核对，请勿重发。',true).catch(()=>{});
 await kv.delete('publication');
 await finish();
 const report=[];
 let okCount=0;
 for(const id of targets){
 const label=d.c[id].title;
 try{await verify(Number(id),false,true)}catch(e){report.push('跳过 '+label+' · '+String(e.message).slice(0,65));continue}
 try{
 const result=await deliver(Number(id));
 okCount++;
 const url='https://t.me/'+(d.c[id].u||'c/'+id.slice(4))+'/'+result.message_id;
 report.push('已发布到 '+label+' '+url);
 if(f&&result.message_id)await kv.set('post:'+id+':'+result.message_id,{suffix:sep+f.text}).catch(()=>{});
 await record({...result,chat:{id:Number(id)}}).catch(()=>{})
 }catch(e){report.push('未确认 '+label+' · 请先检查频道。'+String(e.message).slice(0,65))}
 }
 await status('发布成功 '+okCount+'/'+targets.length+'，请以频道实际内容为准。').catch(()=>{});
 return ctx.reportPages('发布成功 '+okCount+'/'+targets.length,report,[[btn('继续发帖','publish'),btn('首页','home')]])
 }
 const r=cmd==='resume'?p.rev:String(await kv.incr('revision'));
 if(cmd!=='resume'){
  p.rev=r;
  ensureLease();
  await kv.set('publication',p,{ttl:1800});
  if(cmd==='compose'||cmd==='pubtext')await kv.delete('input');
  if(cmd==='compose'&&x==='multi')await kv.delete('pubsel')
 }
 // No more changes to private state after this point. Never hold a lock
 // across Telegram preview delivery, including file sends and 429s.
 await finish();
 const title=names(targets);
 const headline='预览 · '+targets.length+' 个频道 · '+(title.length>24?'点此查看全部目标':title);
 const controls=[
 [btn(headline,'pubtargets:'+r)],
 [btn('尾部 · '+(f?.name||'无'),'pickpub:'+r+':f'),btn('按钮 · '+(b?.name||'无'),'pickpub:'+r+':b')],
 [btn('修改文字','pubedit:'+r),btn('重新选内容','redopub:'+r)],
 ...(ok?[[{...btn('确认发布','sendpub:'+r),style:'success'}]]:[]),[btn('取消','home')]];
 if(!ok)return send('内容过长，请取消尾部或重发',controls);
 try{return await deliver(owner,controls)}
 catch(e){
 const delay=Number(e.parameters?.retry_after);
 const hint=delay>0?'请等 '+delay+' 秒后':'请稍后';
 return send('预览发送失败，草稿已保存，未向频道发布。'+hint+'发 /preview 恢复。'+(e.code?'（'+e.code+'）':''),[controls[1],controls[2],controls.at(-1)])
 }

}
return {publish}
}
