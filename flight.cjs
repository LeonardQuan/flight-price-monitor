// Node.js 20.12+ and curl. Run: node flight.cjs
const fs = require('node:fs'), path = require('node:path')
const {execFileSync} = require('node:child_process')
const {origin,originName,cities}=require('./routes.json')
if(!originName || !Object.keys(cities).length || Object.keys(cities).length>5 ||
   ![origin,...Object.keys(cities)].every(code=>/^[A-Z]{3}$/.test(code)) || cities[origin])
  throw Error('请检查 routes.json 的出发地和目的地机场三字码')
const now = () => new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace('T',' ')
const start=now().slice(0,10)
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const url=(airport,date)=>'https://www.ly.com/flights/itinerary/oneway/'+origin+'-'+airport+'?date='+date
async function collect(cache) {
  fs.mkdirSync(cache,{recursive:true})
  let failures=0
  for(let d=0;d<30;d++){
    const date=new Date(Date.parse(start)+86400000*d).toISOString().slice(0,10)
    for(const airport of Object.keys(cities)){
      const file=path.join(cache,date+'-'+airport+'.txt')
      if(fs.existsSync(file)) continue
      let html=''
      try{
        html=execFileSync(process.platform==='win32'?'curl.exe':'curl',
          ['-fsS','--max-time','20',url(airport,date)],{encoding:'utf8',maxBuffer:6000000,windowsHide:true})
        if(!html.includes('flightLists:')) throw Error('页面缺少航班数据')
        fs.writeFileSync(file,html)
        failures=0
        console.log(date,airport,html.length)
      }catch(e){
        console.error(date,airport,e.message.slice(0,160))
        if(/error: (403|429|432)/.test(e.message)||++failures>=3) return
      }
      await sleep(1200)
    }
  }
}

// Read primitive values from Nuxt's parameter table. Never execute remote JavaScript.
function selectFlights(flights){
  if(!flights.length) return ['无直飞',0]
  // The public list does not establish baggage entitlement for other fares.
  flights=flights.filter(([price,code,name])=>!/^PN/i.test(code)&&!/新海航|西部航空/.test(name))
  if(!flights.length) return ['筛选后无报价',0]
  flights.sort((a,b)=>a[0]-b[0]||a[3].localeCompare(b[3]))
  const daytime=flights.find(f=>f[3]>='09:00'&&f[3]<='18:00')
  return ['已报价',flights.length,...flights[0],...(daytime||['','','','',''])]
}
function parse(html,date,airport){
  const src=html.split('window.__NUXT__=')[1]?.split('</script>')[0].trim()
  if(!src) throw Error('未找到航班数据')
  const names=src.match(/function\(([^)]*)\)/)[1].split(',')
  const values=src.slice(src.lastIndexOf('}(')+2).replace(/\)\);?$/,'')
    .match(/"(?:\\.|[^"\\])*"|[^,]+/g)
  if(names.length!==values.length) throw Error('字段表不完整')
  const table=new Map(names.map((n,i)=>[n,values[i]]))
  function get(s,key){
    const raw=s.match(new RegExp('(?:^|[,{])'+key+':("(?:\\\\.|[^"\\\\])*"|[^,}]+)'))?.[1]
    if(!raw) throw Error('缺少字段 '+key)
    return JSON.parse(table.get(raw)??raw)
  }
  const [,list,meta]=src.match(/book1:\{flightLists:\[(.*?)\],(date:.*?dataflag:[^}]+)/s)||[]
  if(!meta||get(meta,'Departure')!==origin||get(meta,'Arrival')!==airport||get(meta,'DepartureDate')!==date)
    throw Error('航线或日期不符')
  const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
  if(!list && text.includes('没有对应航班')) return ['页面无航班',0]
  const count=Number(text.match(/（(\d+)个航班）/)?.[1])
  const entries=list.split(/,(?=\{isdepart:)/)
  if(count!==entries.length) throw Error('列表数量不一致')
  const flights=[]
  for(const entry of entries){
    const field=k=>get(entry,k)
    const stop=Number(field('stopNum'))
    if(!Number.isInteger(stop)||stop<0) throw Error('经停次数未知')
    if(stop!==0) continue
    const dep=field('flyOffTime'), arr=field('arrivalTime')
    if(!dep.startsWith(date+' ')||field('originAirportCode')!==origin||field('arriveAirportCode')!==airport)
      throw Error('航段不符')
    const code=field('flightNo'), price=Number(field('lecp'))
    if(!(price>0) || !Number.isFinite(price)) throw Error('无经济舱报价 '+code)
    const line=text.split('选择').find(t=>t.includes(code)&&t.includes(dep.slice(11))&&t.includes(arr.slice(11)))
    // The card can show a cheaper business fare. Verify its price separately.
    const shown=Number(line?.match(/¥\s*(\d+)/)?.[1])
    if(!line||/经停|中转/.test(line)||shown!==Number(field('lcp'))||
       (shown!==price && (!/公务舱|商务舱|头等舱/.test(line)||!String(field('lecd')).includes('经济舱'))))
      throw Error('页面票价或航段待核对 '+code)
    const airline=field('airCompanyName')
    if(/无免费托运|无托运行李额|托运行李(?:额)?\s*[:：]?\s*0\s*(?:kg|公斤)/i.test(line))continue
    flights.push([price,code,airline,dep.slice(11),arr.slice(11)])
  }
  return selectFlights(flights)
}
function report(cache,out){
  const rows=[['日期','目的地','机场','状态','筛选后直飞数','经济舱最低价(元)','航班','航司','起飞','到达','查询时间(北京时间)','同程链接','09:00–18:00最低价(元)','时段航班','时段航司','时段起飞','时段到达']]
  for(let d=0;d<30;d++){
    const date=new Date(Date.parse(start)+86400000*d).toISOString().slice(0,10)
    for(const [airport,name] of Object.entries(cities)){
      const file=path.join(cache,date+'-'+airport+'.txt')
      let data=['未获取'],time=''
      if(fs.existsSync(file)){
        time=new Date(fs.statSync(file).mtimeMs+28800000).toISOString().slice(0,19).replace('T',' ')
        try{data=parse(fs.readFileSync(file,'utf8'),date,airport)}
        catch(e){data=['待核对'];console.error(date,airport,e.message)}
      }
      while(data.length<12)data.push('')
      rows.push([date,name,airport,...data.slice(0,7),time,url(airport,date),...data.slice(7)])
    }
  }
  for(const airport of Object.keys(cities)){
    const r=rows.filter(a=>a[2]===airport)
    console.log(airport,r.reduce((s,a)=>(s[a[3]]=(s[a[3]]||0)+1,s),{}))
  }
  const csv=rows.map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
  fs.writeFileSync(out,'\uFEFF'+csv+'\r\n')
  return rows.slice(1)
}

// node flight.cjs --telegram   每天首轮汇总，之后只发价格提醒
// node flight.cjs --test       仅发送一条测试消息
// node flight.cjs              只查价并导出 CSV
function credentials(){
  const file=path.join(__dirname,'.env')
  if(fs.existsSync(file)) process.loadEnvFile(file)
  const {TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chat}=process.env
  if(!/^\d+:[A-Za-z0-9_-]+$/.test(token||'')||! /^-?[1-9]\d*$/.test(chat||''))
    throw Error('请先在环境变量或脚本同目录的 .env 设置 TELEGRAM_BOT_TOKEN 和数字 TELEGRAM_CHAT_ID')
  return {token,chat}
}
function telegramProxy(){
  const http=require('node:http')
  if(!http.setGlobalProxyFromEnv) return
  if(process.platform==='win32'&&!process.env.HTTPS_PROXY){
    try{
      const settings=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        "$s=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';if($s.ProxyEnable){$s.ProxyServer}"],
        {encoding:'utf8',windowsHide:true,timeout:6000}).trim()
      if(/^(localhost|127\.0\.0\.1):\d+$/.test(settings))process.env.HTTPS_PROXY='http://'+settings
    }catch{}
  }
  if(process.env.HTTPS_PROXY) http.setGlobalProxyFromEnv()
}
async function telegram(token,method,params){
  let response,body
  try{
    response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
      method:'POST',...(params instanceof FormData?{body:params}:
        {headers:{'Content-Type':'application/json'},body:JSON.stringify(params)}),
      signal:AbortSignal.timeout(95000),redirect:'error'
    })
    body=await response.json()
  }catch{
    throw Error('Telegram 连接失败或响应异常，请检查网络和代理。投递状态未知。')
  }
  if(!response.ok||body.ok!==true) throw Error('Telegram 请求失败，HTTP '+response.status+'，请检查令牌和机器人权限')
  return body.result
}
async function send({token,chat},text){
  const msg=await telegram(token,'sendMessage',{chat_id:chat,text,link_preview_options:{is_disabled:true}})
  if(!msg?.message_id) throw Error('未收到消息编号')
  console.log('Telegram 已确认发送，消息编号',msg.message_id)
}
async function pair(){
  const file=path.join(__dirname,'.env')
  if(fs.existsSync(file)) throw Error('已有 .env，未覆盖。请检查原配置。')
  const token=process.env.TELEGRAM_BOT_TOKEN
  if(!/^\d+:[A-Za-z0-9_-]+$/.test(token||'')) throw Error('令牌格式不正确')
  const bot=await telegram(token,'getMe',{})
  if(!bot.is_bot || !bot.username) throw Error('机器人验证失败')
  const code=require('node:crypto').randomBytes(12).toString('hex')
  console.log('请在 3 分钟内打开以下链接，点击 Start（开始），不要转发链接：\nhttps://t.me/'+bot.username+'?start='+code)
  const end=Date.now()+180000
  while(Date.now()<end){
    const updates=await telegram(token,'getUpdates',{timeout:8,limit:100})
    const m=updates.map(u=>u.message).find(m=>m?.chat?.type==='private'&&m.from?.id===m.chat.id&&m.text==='/start '+code)
    if(m){
      fs.writeFileSync(file,'TELEGRAM_BOT_TOKEN='+token+'\nTELEGRAM_CHAT_ID='+m.chat.id+'\n',{flag:'wx',mode:0o600})
      console.log('配对成功，已保存到本地 .env。请勿分享此文件。')
      return
    }
    await sleep(2000)
  }
  throw Error('未收到配对消息，请重新运行')
}
function lowDays(rows,col,label){
  const valid=rows.filter(r=>r[3]==='已报价'&&r[col]>0)
  if(!valid.length)return label+' 暂无报价'
  const min=Math.min(...valid.map(r=>r[col]))
  const lows=valid.filter(r=>r[col]===min).sort((a,b)=>a[0].localeCompare(b[0]))
  const md=d=>d.slice(5).replace('-','/')
  const times=new Map()
  for(const r of lows){
    const time=r[col+3]
    if(!times.has(time))times.set(time,[])
    const ranges=times.get(time),d=r[0],last=ranges.at(-1)
    if(last&&Date.parse(d)-Date.parse(last[1])===86400000)last[1]=d
    else ranges.push([d,d])
  }
  const lines=[label+' ¥'+min+' · '+lows.length+' 天']
  for(const [time,ranges] of times){
    lines.push('  '+time+' 起飞   '+ranges.map(([a,b])=>md(a)+(a===b?'':'–'+md(b))).join('、'))
  }
  return lines.join('\n')
}
function calendar(rows,airport){
  const {createCanvas,GlobalFonts}=require('@napi-rs/canvas')
  const family=['Microsoft YaHei UI','Microsoft YaHei','Noto Sans CJK SC','Noto Sans SC','WenQuanYi Zen Hei','PingFang SC'].find(n=>GlobalFonts.has(n))
  if(!family)throw Error('请安装中文字体 Noto Sans CJK SC')
  const list=rows.filter(r=>r[2]===airport)
  const canvas=createCanvas(1080,2120), c=canvas.getContext('2d')
  const ink='#132d42',muted='#496479',white='#ffffff'
  function rect(x,y,w,h,bg,r=0){
    c.fillStyle=bg;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()
  }
  function text(s,x,y,size,color=ink,bold=false,align='left'){
    c.fillStyle=color;c.textAlign=align;c.textBaseline='middle'
    c.font=(bold?'bold ':'')+size+'px "'+family+'"'
    c.fillText(String(s),x,y)
  }
  const mins=[5,12].map(k=>Math.min(...list.filter(r=>r[k]>0).map(r=>r[k])))
  const palette=[['#c7f2de','#00583e'],['#fff0c9','#784900'],['#ffddd9','#a42f27'],['#eef2f5',muted]]
  rect(0,0,1080,2120,white)
  rect(0,0,1080,176,ink)
  text(originName+' → '+cities[airport],42,58,54,white,true)
  text(origin+'  /  '+airport,1038,58,33,'#82e3c6',true,'right')
  text(list[0][0]+'  至  '+list.at(-1)[0],42,131,30,'#e3eef6')
  text('直飞经济舱  ·  人民币',1038,131,29,white,false,'right')
  text('出发日期',42,221,32,ink,true)
  text('全天最低',434,216,34,ink,true,'center')
  text('09:00–18:00 最低',845,216,34,ink,true,'center')
  for(const x of [434,845])text('票价       起飞时间',x,262,26,muted,false,'center')
  list.forEach((r,i)=>{
    const y=292+i*56, day=new Date(r[0]).getUTCDay()
    const weekend=day===0||day===6
    if(i%2===0)rect(24,y,1032,54,'#f6f9fb',7)
    text(r[0].slice(5).replace('-','/'),42,y+26,31,ink,true)
    text('周'+'日一二三四五六'[day],154,y+26,26,weekend?'#ab481d':muted,weekend)
    ;[5,12].forEach((k,j)=>{
      const x=239+j*411,price=r[k],diff=price-mins[j]
      const [bg,fg]=palette[!price?3:diff===0?0:diff<=100?1:2]
      rect(x,y,392,52,bg,8)
      if(price){
        text('¥'+price,x+102,y+25,34,fg,true,'center')
        text(r[k+3],x+282,y+25,32,fg,false,'center')
      }else{
        const msg=['未获取','待核对'].includes(r[3])?'查询异常':r[3]==='已报价'?'时段无票价':'暂无直飞报价'
        text(msg,x+196,y+26,26,fg,false,'center')
      }
    })
  })
  ;['本列最低','贵 1–100 元','价差大于 100 元'].forEach((label,i)=>{
    const x=[42,310,612][i]
    rect(x,1998,32,32,palette[i][0],6);text(label,x+45,2013,26,ink,true)
  })
  const stamp=list.map(r=>r[10]).sort().at(-1)
  text('同程展示价 · 已排除新海航，其他票价托运额度待核实',42,2076,24,muted)
  text(stamp?stamp.slice(5,16)+' 北京时间':'',1038,2076,24,muted,false,'right')
  return canvas.toBuffer('image/png')
}
async function sendCalendar(auth,rows){
  for(const [code,name] of Object.entries(cities)){
    let photo
    try{
      const {createCanvas,loadImage}=require('@napi-rs/canvas')
      const small=createCanvas(864,1696)
      small.getContext('2d').drawImage(await loadImage(calendar(rows,code)),0,0,864,1696)
      photo=small.toBuffer('image/jpeg',83)
    }catch(e){
      console.error('日历生成失败',e.message)
      const lines=rows.filter(r=>r[2]===code).map(r=>r[0].slice(5)+' '+[5,12].map(k=>
        r[k]?'¥'+r[k]+' '+r[k+3]:['未获取','待核对'].includes(r[3])?'异常':'—').join(' / '))
      await send(auth,name+'｜全天 / 09:00–18:00\n'+lines.join('\n'))
      continue
    }
    const form=new FormData()
    form.set('chat_id',auth.chat)
    form.set('photo',new Blob([photo],{type:'image/jpeg'}),code+'.jpg')
    form.set('caption',originName+' → '+name+' · 每日直飞最低价与起飞时间')
    await sleep(1100)
    const result=await telegram(auth.token,'sendPhoto',form)
    if(!result?.message_id) throw Error('日历未确认发送 '+code)
    console.log('Telegram 已确认日历',code,result.message_id)
  }
}

function plan(rows,previous,stamp){
  // Don't turn a change of carrier filter into a price increase.
  const policy=origin+'-exclude-xinhaihang-pn-v1'
  if(previous.policy!==policy)previous={daily:previous.daily}
  const day=stamp.slice(0,10), daily=previous.daily!==day
  const state={daily:previous.daily,fares:{},policy}
  const summary=['✈ '+originName+'出发 · 30天直飞低价日',rows[0][0]+' 至 '+rows.at(-1)[0],'白天按 09:00–18:00 起飞筛选，含两端']
  const alerts=[]
  for(const [airport,city] of Object.entries(cities)){
    const all=rows.filter(r=>r[2]===airport)
    const valid=all.filter(r=>r[3]==='已报价').sort((a,b)=>a[5]-b[5]||a[0].localeCompare(b[0]))
    const missing=all.filter(r=>['未获取','待核对'].includes(r[3])).length
    summary.push('','【'+city+'】'+valid.length+' 天有报价'+(missing?'，'+missing+' 天查询异常':''))
    summary.push(lowDays(all,5,'全天'),lowDays(all,12,'白天'))
    if(valid.length) summary.push('查询 '+valid[0][0].slice(5)+' 机票 '+valid[0][11])
    for(const [date,,,status,,price] of all){
      const key=airport+'_'+date, old=previous.fares?.[key]||{}
      const sent=old.day===day?{...old.sent}:{}
      const item=state.fares[key]={...old,day,sent}
      if(status!=='已报价'){ delete item.before; item.gap=true; continue }
      item.before=old.gap?undefined:old.last
      item.gap=false
      item.low=Math.min(price,old.low??price)
      item.last=price
      if(old.last==null) continue
      const diff=price-old.last
      let level
      if(price<old.low) level='🟢 历史新低'
      else if(diff>0 && price-old.low>=80 && price>=old.low*1.2) level='🔴 大幅涨价'
      else if(diff>=50) level='🟠 明显涨价'
      else if(!old.gap && diff>0 && old.last>old.before && price-old.before>=30) level='🟡 连续涨价'
      if(level&&!sent[level]){
        alerts.push(level+' '+city+' '+date.slice(5)+'  ¥'+old.last+' → ¥'+price+'（最低 ¥'+item.low+'）')
        sent[level]=true
      }
    }
  }
  const messages=[]
  const footer='\n已排除新海航和西部航空，其他票价的免费托运额度待核实。\n同程经济舱展示价，税费以结算为准 · '+stamp.slice(11,16)+' 北京时间'
  if(daily){
    messages.push(summary.join('\n')+footer)
    state.daily=day
  }
  while(alerts.length) messages.push(originName+'直飞 · 同一出发日比价\n'+alerts.splice(0,40).join('\n')+footer)
  return {messages,state}
}
async function notify(rows,auth){
  const file=path.join(__dirname,'.flight-state.json')
  const previous=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
  const {state,messages}=plan(rows,previous,now())
  if(messages.length&&previous.daily!==state.daily){
    await send(auth,messages.shift())
    await sendCalendar(auth,rows)
  }
  for(const msg of messages) await send(auth,msg)
  fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600})
  fs.renameSync(file+'.tmp',file)
  if(!messages.length && previous.daily===state.daily) console.log('今天已发汇总，本轮无新提醒')
}
module.exports={collect,report,parse,plan,send,selectFlights,calendar,lowDays}

async function main(){
  const mode=process.argv[2]
  if(mode) telegramProxy()
  if(mode==='--pair') return pair()
  if(mode==='--test') return send(credentials(),'✈ '+originName+'直飞机票监控 · Telegram 推送测试')
  if(mode && mode!=='--telegram') throw Error('可用参数 --telegram 或 --test')
  const auth=mode?credentials():null
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ckg-'))
  try{
    await collect(dir)
    const out=path.join(__dirname,'直飞票价-'+now().replace(/[-: ]/g,'')+'.csv')
    const rows=report(dir,out)
    console.log(out)
    if(rows.every(r=>['未获取','待核对'].includes(r[3]))) throw Error('全部查询失败，未更新历史')
    if(auth) await notify(rows,auth)
  }finally{
    for(const f of fs.readdirSync(dir)) if(/^\d{4}-\d\d-\d\d-(HFE|NKG|BZJ)\.txt$/.test(f)) fs.unlinkSync(path.join(dir,f))
    fs.rmdirSync(dir)
  }
}
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1})
