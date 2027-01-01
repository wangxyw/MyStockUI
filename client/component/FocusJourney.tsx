import React, { useEffect, useState } from 'react';
import ReactEcharts from 'echarts-for-react';
import { Alert, Button, Spin } from 'antd';
import type { journey } from '../../routes/focusJourney';

type Data = ReturnType<typeof journey>;
const fmt = (v:number|null, unit='%', signed=true) => v==null?'未知':(signed && v>0?'+':'')+v.toFixed(2)+unit;
const levels = (a:number|null,b:number|null) => fmt(a,'%',false)+' → '+fmt(b,'%',false);

export default function FocusJourney({book,symbol,date}:{book:'record1'|'record2';symbol:string;date:string}) {
  const [data,setData]=useState<Data>();
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError(''); setData(undefined);
    fetch('/api/focus_journey?'+new URLSearchParams({book,symbol,date}),{signal:controller.signal})
      .then(async response=>{
        const json=await response.json();
        if(!response.ok) {setError(json.error||'行情读取失败');return;}
        if(!controller.signal.aborted) setData(json);
      }).catch(()=>{ if(!controller.signal.aborted) setError('本地行情服务暂不可用'); });
    return ()=>controller.abort();
  },[book,symbol,date,retry]);
  if(error) return <Alert type="warning" message={error} action={<Button size="small" onClick={()=>setRetry(retry+1)}>重试</Button>}/>;
  if(!data) return <Spin tip="读取报警历程…"><div style={{height:100}}/></Spin>;
  const d=data, p=d.points, last=p[p.length-1], base=d.verified?'报警':'关注';
  const marks=p.filter(v=>v.alert && v.stock!==null && v.day!==date);
  const history=!d.verified?'当日无匹配报警':!d.covered?'历史覆盖不足 · 次数未知':
    d.count===1?'近60个交易日首次报警':'近60个交易日第 '+d.count+' 次报警';
  const repeats=p.slice(1).filter(v=>v.alert);
  const recent=repeats[repeats.length-1];
  const relative=recent?.stock!=null && recent.stock>-100 && last.stock!=null
    ? ((100+last.stock)/(100+recent.stock)-1)*100 : null;
  const firstRise=p.findIndex(v=>v.stock!=null && v.stock>10+1e-8);
  const option={
    animation:false,grid:{top:44,bottom:30,left:62,right:32},
    tooltip:{trigger:'axis',formatter:(items:any[])=>{
      if(!items.length)return '';
      const v=p[items[0].dataIndex];
      return v.day+' · D+'+items[0].dataIndex+(v.alert?' · 同库报警':'')+'<br/>个股 '+fmt(v.stock)+'<br/>全市场 '+fmt(v.market);
    }},
    legend:{top:4,data:['个股','全市场等权']},
    xAxis:{type:'category',boundaryGap:false,data:p.map(v=>v.day),axisLabel:{hideOverlap:true,formatter:(s:string)=>s.slice(5)}},
    yAxis:{type:'value',axisLabel:{formatter:'{value}%'},splitLine:{lineStyle:{color:'#e8edf4'}}},
    series:[
      {name:'个股',type:'line',color:'#2367c9',showSymbol:p.length===1,data:p.map(v=>v.stock),
        markPoint:{symbol:'circle',symbolSize:10,label:{show:false},itemStyle:{color:'#db7b0a',borderColor:'#fff',borderWidth:1},
          data:marks.map(v=>({coord:[v.day,v.stock]}))}},
      {name:'全市场等权',type:'line',color:'#698399',lineStyle:{type:'dashed'},showSymbol:false,data:p.map(v=>v.market)}
    ]
  };
  const metrics=[
    [base+'后涨跌',fmt(last.stock)],['相对全市场',fmt(d.excess,' 个百分点')],['最大回撤',fmt(d.draw)],
    ['低点修复',fmt(d.repair)],['距最高收盘',fmt(d.offHigh)],['获利筹码',levels(d.chip,d.lastChip)],
    ['5日均成交额变化',fmt(d.amount)],['5日均换手率',levels(d.turn,d.lastTurn)]
  ];
  return <section style={{position:'sticky',left:16,width:'min(100%, calc(100vw - 96px))',boxSizing:'border-box',background:'#fff',padding:'16px 20px',border:'1px solid #dce5f1',borderRadius:8,whiteSpace:'normal',textAlign:'left'}}>
    <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
      <strong style={{fontSize:16,color:'#18395e'}}>报警历程与走势分析</strong>
      <span>{book==='record1'?'MF1':'MF2'} · {symbol}</span>
      <b style={{color:'#245ea8'}}>{history}</b>
      <span style={{marginLeft:'auto'}}>{date} 至 {last.day} · D+{p.length-1}</span>
    </div>
    <div style={{margin:'12px 0',padding:'9px 12px',background:'#f1f6fc',color:'#354f6e'}}>
      {d.prior ? <>同库上次报警 {d.prior}　相隔 {d.gap} 个交易日　截至本次{base}日　涨跌 {fmt(d.priorReturn)}　低点修复 {fmt(d.priorRepair)}　获利筹码 {levels(d.priorChip,d.chip)}</>:
        '近60个交易日的可查记录中，未找到更早的同库报警。'}
      {!d.verified && ' 本行仅以关注日为走势起点。'}
      {book==='record2' && d.verified && p.length>1 && <div data-testid="repeat-history" style={{marginTop:6,borderTop:'1px solid #dbe6f4',paddingTop:6}}>
        <b style={{color:'#245ea8'}}>本次报警后 · D+{p.length-1} / 60</b>{"　"}
        {recent ? <>再报 {repeats.length} 次　最近 {recent.day}（D+{p.indexOf(recent)}）　图末距再报 {p.length-1-p.indexOf(recent)} 个交易日　较再报日 {fmt(relative)}</> : '暂未见再报'}{"　"}
        {firstRise>0 ? `首次收盘涨超10% 在 D+${firstRise}` : last.stock==null ? '首次涨超10% 未知' : '截至图末收盘涨幅未超10%'}
        <div style={{fontSize:12,color:'#526888'}}>按本地留存记录回看，涨超10%以本次报警日收盘为基准，再报不重置日期。后续走势仅供复盘。</div>
      </div>}
    </div>
    {p.length>1 && <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(165px,1fr))',gap:12}}>
      {metrics.map(([title,value])=><div key={title}><div style={{color:'#62738a',fontSize:12}}>{title}</div><strong style={{fontSize:15,color:'#203a5c'}}>{value}</strong></div>)}
    </div>}
    {p.length>1?<ReactEcharts option={option} notMerge style={{height:240,width:'100%'}}/>:<p>暂无后续收盘行情。起点获利筹码 {fmt(d.chip,'%',false)}，5 日均换手率 {fmt(d.turn,'%',false)}。</p>}
    {(last.stock==null||last.market==null)&&<Alert type="warning" showIcon message="存在缺价、停牌、价格断点或市场覆盖异常，无法连续比较的部分已标为未知。"/>}
    <div style={{fontSize:12,color:'#637389',marginTop:10}}>本地同库留存记录，按交易日去重。以{base}日收盘为零点，最多跟踪60个交易日，橙点为后续同库报警。全市场按日等权复利，回撤与修复按收盘价计算。箭头及成交额变化比较起点与图末。仅供复盘。</div>
  </section>;
}
