import {api,kv as storage} from 'sdk';
export const owner=0; // 改成自己的 Telegram 数字 ID
export function context(userId){
const owner=userId;
const scope='u:'+owner+':';
const kv={
 get:(k,...a)=>storage.get(scope+k,...a),
 set:(k,...a)=>storage.set(scope+k,...a),
 add:(k,...a)=>storage.add(scope+k,...a),
 delete:k=>storage.delete(scope+k),
 incr:(k,...a)=>storage.incr(scope+k,...a)
};
const get=k=>kv.get(k,{consistent:true});
const btn=(text,callback_data)=>({text,callback_data});
const send=(text,rows=[],extra={})=>request("sendMessage",{
 chat_id:owner,text,link_preview_options:{is_disabled:true},...(rows.length?{reply_markup:{inline_keyboard:rows}}:{}),...extra
});
const home=(d)=>send('阿飞 · 频道助手'+(d?'  |  '+Object.keys(d.c).length+' 个频道 · '+Object.keys(d.t).length+' 套模板':'')+(d&&!Object.keys(d.c).length?'\n把机器人设为频道管理员。未自动出现？直接转发一篇频道原帖。':''),[
 [{...btn('✍️ 立即发帖','publish'),style:'primary'},btn('♻️ 帖子重发','rp')],
 [btn('添加频道','bind'),btn('我的频道','list')],
 [btn('模板中心','center'),btn('修改旧帖','history')],
 [btn('批量修改','mass'),btn('备份与恢复','backup')],
 [btn('使用帮助','help'),btn('我的数据','account')]
]);
function check(ok,msg='输入无效，请重新操作'){if(!ok)throw Error(msg)}
function buttons(lines){
 check(lines.length>0&&lines.length<=6,'请填写 1–6 行按钮');
 return lines.map((line,i)=>{
 const cells=line.replace(/｜/g,'|').split(/\s+\|\s+|\|(?=\s*(?:蓝|绿|红|默认)\s)/);
 check(cells.length<=3,'第'+(i+2)+'行超过3个按钮');
 return cells.map((cell,j)=>{
 const fail='第'+(i+2)+'行第'+(j+1)+'个按钮，请用「绿 📞 联系我 - t.me/afei751」';
 let s=cell.trim(),style;
 const c=s.match(/^(蓝|绿|红|默认)(?=\s|[^\u4e00-\u9fff])/);
 if(c){style=({蓝:'primary',绿:'success',红:'danger'})[c[1]];s=s.slice(c[0].length).trim()}
 const m=s.match(/^(.+?)(https?:\/\/[^\s|]+|t\.me\/[^\s|]+)$/i)||s.match(/^(.+?)(?:\s*[-—–]\s*|\s+)((?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#][^\s|]*)?|@[\w]+)$/i);
 check(m,fail);
 let text=m[1].trim().replace(/[-—–]$/,'').trim();
 let url=m[2].replace(/^@/,'t.me/');
 if(!/^https?:\/\//i.test(url))url='https://'+url;
 check(text&&text.length<=64&&!text.includes('://')&&/^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#][^\s|]*)?$/i.test(url),fail);
 const icon=text.match(/\{tg:(\d{1,24}):([^{}]+)\}/);
 if(icon){text=text.replace(icon[0],'').trim();check(text&&!text.includes('{tg:'),'每个按钮限一个自定义表情，旁边需要文字')}
 return {text,url,...(icon?{icon_custom_emoji_id:icon[1]}:{}),...(style?{style}:{})}
 })
 })
}
const routeKey=id=>'channel:'+id;
const route=id=>storage.get(routeKey(id),{consistent:true});
async function release(id){
 await storage.compareAndSwap(routeKey(id),owner,0);
}
const has=(member,field)=>member.status==='creator'||(member.status==='administrator'&&member[field]===true);
let botIdentity; // Scoped to this Telegram update; permissions are always queried per channel.
async function verify(id,binding=false,post=false){
 const chat=await api.getChat({chat_id:id});
 check(chat.type==='channel'&&/^-100[1-9]\d*$/.test(String(chat.id))&&Number.isSafeInteger(chat.id)&&(binding||String(chat.id)===String(id)),'找不到对应频道');
 const me=botIdentity||(botIdentity=await api.getMe({}));
 const bot=await api.getChatMember({chat_id:chat.id,user_id:me.id});
 const user=await api.getChatMember({chat_id:chat.id,user_id:owner});
 const edit=has(user,'can_edit_messages')&&has(bot,'can_edit_messages');
 const publish=has(user,'can_post_messages')&&has(bot,'can_post_messages');
 if(!edit)await release(chat.id);
 check(binding?edit||publish:post?publish:edit,binding?'你和机器人需同时拥有发布或编辑权限':post?'你和机器人都要有发布权限':'你和机器人都要有编辑权限');
 return {...chat,creator:user.status==='creator',edit,publish}
}
async function claim(id){
 const prior=await route(id);
 const ch=await verify(Number(id));
 if(prior===owner)return;
 if(prior&&!ch.creator){
 const old=await api.getChatMember({chat_id:Number(id),user_id:prior});
 const stopped=await storage.get('acl:'+prior,{consistent:true})==='deny';
 const mode=(await storage.get('u:'+prior+':config',{consistent:true}))?.c?.[id]?.mode;
 check(!['ask','auto'].includes(mode)||stopped||!has(old,'can_edit_messages'),'该频道已有其他管理员负责自动处理。你仍可手动发帖、改帖。可由原管理员暂停，或由频道所有者接管。')
 }
 const result=await storage.compareAndSwap(routeKey(id),prior,owner);
 check(result.ok||result.value===owner,'设置已变化，请重试')
}
function link(s,c){
 const m=s.trim().match(/^https:\/\/t\.me\/(c\/\d+|[\w]+)\/([1-9]\d*)(?:\?single)?$/i);
 check(m,'请发频道原帖链接');
 const id=Object.keys(c).find(i=>(m[1].startsWith('c/')?i==='-100'+m[1].slice(2):c[i].u&&c[i].u.toLowerCase()===m[1].toLowerCase()));
 check(id,'频道未绑定或用户名已变更，请重新绑定');
 return {id,n:Number(m[2])}
}
function content(m){
 const caption=!!(m.photo||m.video||m.document||m.audio||m.animation||m.voice);
 check(!m.media_group_id&&!m.forward_origin&&(caption||m.text),'跳过相册、转发及特殊消息');
 return {caption,t:m.text||m.caption||'',e:m.entities||m.caption_entities||[],r:m.reply_markup?.inline_keyboard||[],above:!!m.show_caption_above_media,preview:m.link_preview_options||{}}
}

function iconLines(m,n){
 let t=m.text.slice(n);
 for(const e of (m.entities||[]).filter(e=>e.type==='custom_emoji'&&e.offset>=n).sort((a,b)=>b.offset-a.offset)){
 const i=e.offset-n;
 t=t.slice(0,i)+'{tg:'+e.custom_emoji_id+':'+t.slice(i,i+e.length)+'}'+t.slice(i+e.length)
 }
 return t.split('\n')
}
async function request(method,args){
 try{return await api[method](args)}
 catch(e){
 const rows=args.reply_markup?.inline_keyboard;
 if(!rows?.some(r=>r.some(b=>b.icon_custom_emoji_id))||Number(e.code??e.error_code)!==400)throw e;
 const simple=rows.map(row=>row.map(({icon_custom_emoji_id,...button})=>button));
 const result=await api[method]({...args,reply_markup:{inline_keyboard:simple}});
 if(method!=='sendMessage'||args.chat_id!==owner)try{await api.sendMessage({chat_id:owner,text:'Telegram 拒绝了自定义按钮图标，已改用文字按钮。'})}catch{}
 return result
 }
}

// Only edit private control panels. Never edit a channel or a user's source message.
async function panel(m,title,rows){
 const item=m?.message;
 if(item?.message_id&&item.chat?.type==='private'&&item.chat.id===owner&&!item.caption){
 try{return await api.editMessageText({chat_id:owner,message_id:item.message_id,text:title,
 link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:rows}})}
 catch(e){
 if(/message is not modified/i.test(e.description||e.message))return;
 if(Number(e.code??e.error_code)===429)throw e
 }
 }
 return send(title,rows)
}
const shortName=(s,n=45)=>s.length>n?s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')+'…':s;
function channelNames(c,ids){
 const counts=new Map();
 for(const ch of Object.values(c)){
 const t=shortName(ch.title);
 counts.set(t,(counts.get(t)||0)+1)
 }
 return ids.map(id=>{
 const t=shortName(c[id].title);
 return t+(counts.get(t)>1?' ('+id+')':'')
 })
}
async function picker(c,sel,op,make,next,footer,source){
 const all=Object.keys(c),valid=id=>all.includes(id);
 const size=10,pages=Math.ceil(all.length/size);
 let page=sel.page||0,ids=sel.ids.filter(valid);
 const last=(sel.last||[]).filter(valid);
 if(op==='all')ids=all.slice();
 else if(op==='clear')ids=[];
 else if(op==='others'&&source)ids=all.filter(id=>id!==source);
 else if(op==='last'){check(last.length,'上次选择的频道已解绑');ids=last.slice()}
 else if(op?.startsWith('page'))page=Number(op.slice(4));
 else if(op){
 const id=op.slice(1);
 check(valid(id)&&['+','-'].includes(op[0]),'菜单已更新，请重新打开频道选择');
 ids=op[0]==='+'?[...new Set([...ids,id])]:ids.filter(i=>i!==id)
 }
 check(Number.isInteger(page)&&page>=0&&page<pages,'页码已过期');
 sel.page=page;sel.ids=ids;
 const rows=[[make('全选','all'),make('取消全选','clear')]];
 const shortcuts=[];
 if(source&&all.length>1)shortcuts.push(make('全选其他频道','others'));
 if(last.length)shortcuts.push(make('沿用上次（'+last.length+'）','last'));
 if(shortcuts.length)rows.push(shortcuts);
 if(ids.length)rows.push([{...next('下一步（'+ids.length+'）'),style:'primary'}]);
 const shown=all.slice(page*size,page*size+size),names=channelNames(c,shown);
 shown.forEach((id,i)=>{
 const on=ids.includes(id);
 rows.push([make((on?'✅ ':'⬜ ')+names[i],(on?'-':'+')+id)])
 });
 if(pages>1){
 const nav=[];
 if(page>0)nav.push(make('上一页','page'+(page-1)));
 if(page+1<pages)nav.push(make('下一页','page'+(page+1)));
 rows.push(nav)
 }
 rows.push(footer);
 const title=(source?'选择目标频道':'选择发帖频道')+' · 已选 '+ids.length+'/'+all.length+
 (pages>1?' · 第 '+(page+1)+'/'+pages+' 页\n全选和取消全选对所有页生效':'')+
 (source?'\n来源：'+c[source].title+'（'+(ids.includes(source)?'已选中，将发回原频道':'未选中')+'）':'');
 return {title,rows}
}
async function previous(kind){
 const ids=await get('targets:'+kind).catch(()=>null);
 return Array.isArray(ids)?ids:[]
}
const rememberTargets=(kind,ids)=>kv.set('targets:'+kind,ids,{ttl:2592000}).catch(()=>{});
async function reportPages(summary,lines,footer){
 const chunks=[summary];
 for(const line of lines){
 if(chunks.at(-1).length+line.length>3850)chunks.push('发布结果（续）');
 chunks[chunks.length-1]+='\n'+line
 }
 for(let i=0;i<chunks.length;i++)await send(chunks[i],i===chunks.length-1?footer:[])
}
return {panel,picker,previous,rememberTargets,channelNames,reportPages,owner,kv,get,btn,send,home,check,buttons,verify,link,content,iconLines,request,claim,release,route}
}
