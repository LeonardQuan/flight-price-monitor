const {test}=require('node:test')
const assert=require('node:assert/strict')
const {selectFlights,plan,lowDays}=require('./flight.cjs')
const {cities}=require('./routes.json')
const airport=Object.keys(cities)[0]
const flight=(price,time,code='CA1234')=>[price,code,'航司',time,'20:00']
test('排除西部航空，保留时间边界，全天与白天分别取低价',()=>{
  const result=selectFlights([flight(100,'10:00','PN1234'),flight(150,'08:59'),flight(200,'18:00'),flight(160,'18:01')])
  assert.equal(result[2],150)
  assert.equal(result[7],200)
  assert.equal(selectFlights([flight(200,'09:00')])[7],200)
  assert.equal(selectFlights([flight(200,'08:00')])[7],'')
})
const row=(day,price)=>['2027-01-'+day,cities[airport],airport,'已报价',1,...flight(price,'10:00'),'','',...flight(price,'10:00')]
test('同价日期合并时保留空档',()=>{
  const s=lowDays(['01','02','04'].map(d=>row(d,200)),5,'全天')
  assert.match(s,/01\/01–01\/02、01\/04/)
})
test('首次汇总，连续上涨，去重及历史新低',()=>{
  let state={}
  function cycle(price){
    const next=plan([row('09',price)],state,'2027-01-01 08:00:00')
    state=next.state
    return next.messages.join('')
  }
  assert.match(cycle(200),/30天直飞/)
  assert.equal(cycle(215),'')
  assert.match(cycle(230),/连续涨价/)
  assert.equal(cycle(245),'')
  assert.match(cycle(180),/历史新低/)
})
