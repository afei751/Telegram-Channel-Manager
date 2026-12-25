import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {createInterface} from 'node:readline/promises'
const ask=async q=>{
 const r=createInterface({input:process.stdin,output:process.stdout})
 try{return (await r.question(q)).trim()}finally{r.close()}
}
const run=(...args)=>{
 const p=spawnSync(process.execPath,args,{stdio:'inherit'})
 if(p.status!==0)throw Error('上一步失败，已停止。请保留不含密钥的错误提示。')
}
const executable=process.cwd()+'/node_modules/@tgcloud/cli/bin/tgcloud.js'
const cli=(...args)=>run(executable,...args)
async function deploy(){
 if(process.env.TGCLOUD_TOKEN)throw Error('请先移除当前终端的 TGCLOUD_TOKEN，避免部署到错误目标。')
 console.log('v0.10.5 频道管理员版。先导出备份。保留旧版开放设置。首次默认关闭注册，升级后发 /status 核对版本，保留旧草稿请先发 /preview。')
 run('tests/run.mjs')
 console.log('仅用于已开启 Serverless 的独立空机器人，或更新本项目。不要连接已有其他业务的机器人。')
 const file='tgcloud/lib/base.js',s=readFileSync(file,'utf8')
 const id=await ask('输入运营者本人的 Telegram 数字 ID，填 0 则先部署只查询 ID 的锁定版：')
 if(!/^(0|[1-9][0-9]{0,15})$/.test(id)||!Number.isSafeInteger(+id)||!s.match(/const owner=\d+;/))throw Error('ID 或配置格式无效')
 const dir='.local/deploy/'+id
 for(const folder of ['lib','handlers'])mkdirSync(dir+'/tgcloud/'+folder,{recursive:true})
 for(const name of ['tgcloud.jsonc','tgcloud/schema.js','tgcloud/lib/repost.js','tgcloud/lib/main.js','tgcloud/lib/posts.js','tgcloud/lib/mass.js','tgcloud/lib/publish.js','tgcloud/handlers/message.js','tgcloud/handlers/channel_post.js','tgcloud/handlers/my_chat_member.js','tgcloud/handlers/chat_member.js','tgcloud/handlers/callback_query.js'])copyFileSync(name,dir+'/'+name)
 process.chdir(dir)
 // Pin the CLI root before login, even inside an existing Telegram project.
 mkdirSync('.tgcloud',{recursive:true})
 const {findProjectRoot}=await import('./node_modules/@tgcloud/cli/src/core/project-root.js')
 const verifyRoot=()=>{
   if(findProjectRoot()!==process.cwd()||readFileSync(file,'utf8').match(/export const owner=(\d+);/)?.[1]!==id)throw Error('部署目录或运营者 ID 不一致，停止上传。')
 }

 writeFileSync(file,s.replace(/const owner=\d+;/,'const owner='+id+';'))
 console.log('在官方 CLI 提示中输入 BotFather → Serverless → CLI Access 的凭证。请勿使用 Bot API Token。')
 verifyRoot()
 console.log('部署目录已锁定，运营者 ID '+id)
 if(process.argv.includes('--check-only')){cli('status');console.log('仅检查部署副本，未登录或上传');return}
 cli('login')
 cli('status')
 console.log('核对上方 app ID、变更文件以及本人 ID：'+id+'。若已有无关模块或不确定目标，请退出。')
 if(await ask('输入 YES 上传并同步 Webhook，其他输入退出：')!=='YES')return
 verifyRoot()
 cli('push','tgcloud/lib/base.js','tgcloud/lib/posts.js','tgcloud/lib/publish.js','tgcloud/lib/mass.js','tgcloud/lib/repost.js','tgcloud/lib/main.js','tgcloud/handlers/message.js','tgcloud/handlers/channel_post.js','tgcloud/handlers/my_chat_member.js','tgcloud/handlers/chat_member.js','tgcloud/handlers/callback_query.js')
 for(const args of [['webhook','sync'],['webhook']]){
 for(let i=0;i<4;i++){
   await new Promise(resolve=>setTimeout(resolve,1800))
   const r=spawnSync(process.execPath,[executable,...args],{encoding:'utf8',stdio:['inherit','pipe','pipe']})
   const out=(r.stdout||'')+(r.stderr||'')
   console.log(out)
   if(r.status===0)break
   const match=out.match(/retry after\s+(\d+)/i)
   if(!match||i===3||Number(match[1])>90)throw Error('代码已上传。稍后在相应的 .local/deploy/本人ID 目录中执行 npx tgcloud webhook sync。')
   await new Promise(resolve=>setTimeout(resolve,Number(match[1])*1000))
  }
 }
  cli('fetch')
 const remote=readFileSync('.tgcloud/remote/lib/base.js','utf8')
 if(remote.match(/export const owner=(\d+);/)?.[1]!==id)throw Error('已上传，但云端运营者 ID 核对失败。请勿开放使用。')
 console.log('云端运营者 ID 已核对：'+id)
 console.log(id==='0'?'私聊发送 /id，获取数字后再次运行，输入本人 ID。':'先发 /status 核对版本。恢复未提交草稿请发 /preview，发 /start 会清除当前草稿。')
}
deploy().catch(e=>{console.error(e.message);process.exitCode=1})
