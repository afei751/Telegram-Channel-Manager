import {api} from 'sdk';
export function create(ctx){
const {owner,kv,get,btn,send,check,buttons,verify,link,content,request}=ctx;
const key=p=>'post:'+p.id+':'+p.n;
async function menu(p,d){
 const k=p.id+':'+p.n;
 p.rev=String(await kv.incr('revision'));
 p.version=d.version||0;
 await kv.set('draft:'+k,p,{ttl:86400});
 const name=x=>x==='-'?'移除':d.t[x]?.name||'保持不变';
 const rows=(p.body?['f','b']:['b']).map(a=>[btn(a==='f'?'选择尾部':'选择按钮','pick:'+a+':'+k),btn(p.forwarded&&a==='b'?'明确无按钮':'保持','set:0:'+a+':'+k),btn('移除','set:-:'+a+':'+k)]);
 rows.push([btn('频道默认','default:'+k),btn('预览','preview:'+k)],[btn('确认应用','apply:'+k+':'+p.rev),btn('跳过','skip:'+k)]);
 if(p.body) rows.push([btn('重写正文','body:'+k)]);
 return send(d.c[p.id].title+' · #'+(p.batch||[p.n]).join('、#')+'\n尾部：'+(p.rewrite&&!p.f?'仅新正文':name(p.f))+'\n按钮：'+name(p.b)+(p.body?'':'\n仅链接模式可替换整组按钮。改正文请直接转发原帖。')+(p.forwarded?'\n转发可能丢失按钮，改正文前选按钮模板或点“明确无按钮”，后者会清空原按钮。':'')+'\n选择按钮模板会覆盖原按钮。以最新面板为准。',rows)
}
async function apply(p,d,preview=false){
 const addr={chat_id:Number(p.id),message_id:p.n};
 const a=p.body;
 const f=d.t[p.f],b=d.t[p.b];
 check(!p.f||p.f==='-'||f?.kind==='f','尾部模板已失效');
 check(!p.b||p.b==='-'||b?.kind==='b','按钮模板已失效');
 const rows=b?buttons(b.lines):p.b?[]:a?.r||[];
 const reply_markup={inline_keyboard:rows};
 const edit=!!(p.f||p.rewrite);
 check(!edit||a,'请转发原帖以读取正文');
 check(!edit||!p.forwarded||p.b||p.noButtons,'转发无法核实原按钮，请指定按钮或明确无按钮');
 let t=a?.t||'',e=a?.e||[];
 if(edit){
 const old=await get(key(p));
 if(!p.rewrite&&p.f&&old?.suffix&&(old.suffix.startsWith('\n\n')?t.endsWith(old.suffix):t===old.suffix)){
 t=t.slice(0,-old.suffix.length);e=e.filter(x=>x.offset+x.length<=t.length)
 }else if(!p.rewrite&&p.f==='-')throw Error('未识别本机器人添加的尾部，已停止');
 const suffix=f&&!(t===f.text||t.endsWith('\n\n'+f.text))?(t?'\n\n':'')+f.text:'';
 const offset=t.length+suffix.length-(f?.text.length||0);
 if(suffix)e=e.concat(f.entities.map(x=>({...x,offset:x.offset+offset})));
 t+=suffix;
 check(t.length<=(a.caption?1024:4096),'合并后超长，请改用仅按钮');
 if(suffix||p.f==='-'||p.rewrite)p.next={suffix}
 }
 if(preview)return send((t||'仅预览按钮，原帖媒体不显示').slice(0,4096),rows,t?{entities:e}:{});
 await verify(Number(p.id));
 check(edit||p.b,'请先选择模板');
 let result;
 if(!edit)result=await request('editMessageReplyMarkup',{...addr,reply_markup});
 else if(a.caption)result=await request('editMessageCaption',{...addr,caption:t,caption_entities:e,show_caption_above_media:a.above,reply_markup});
 else result=await request('editMessageText',{...addr,text:t,entities:e,link_preview_options:a.preview,reply_markup});
 if(p.next)await kv.set(key(p),p.next);
 return result
}
async function receive(m,d){
 const id=String(m.chat.id),c=d.c[id];
 if(!c||!['auto','ask'].includes(c.mode)||m.media_group_id||m.forward_origin)return;
 await verify(Number(id));if(await ctx.route(id)!==owner)return;
 if(!await kv.add('seen:'+id+':'+m.message_id,1,{ttl:172800}))return;
 const p={id,n:m.message_id,body:content(m)};
 if(c.mode==='ask')return menu(p,d);
 if(!c.f&&!c.b)return;
 if(p.body.r.length)return menu(p,d);
 try{return await apply({...p,verified:true,auto:true,f:c.f,b:c.b},d)}
 catch(e){await send(c.title+' #'+p.n+' 自动处理未完成：'+e.message);return menu(p,d)}
}

return {apply,menu,receive}
}
