import React, { useMemo } from 'react';
import { history, scenario } from './calScenario';
import type { MTempItem } from './data_trends_semantics';

const pct = (x: number) => (x * 100).toFixed(1) + '%';
const signal = (x: number) => x ? '第' + Math.abs(x) + '日转' + (x > 0 ? '强' : '弱') : '维持';
const colors = ['#b54738', '#64748b', '#137565'];

// This point estimate is independent of the transition paths and their interval.
export function estimateRecord1Volume(h: ReturnType<typeof history>, i: number, simulated: number) {
  const recent = h.slice(i - 4, i + 1);
  if (recent.length !== 5 || recent.some(row => !row.valid || row.scope !== h[i].scope)) return simulated;
  const fiveDays = recent.reduce((n, row) => n + row.u[0], 0);
  return 0.5 * simulated + 0.25 * fiveDays + 0.25 * 5 * h[i].u[0];
}

function Pool({ rows, date, id }: { rows: MTempItem[], date: string, id: number }) {
  const h = useMemo(() => history(rows), [rows]);
  const i = h.findIndex(x => x.date === date);
  const result = useMemo(() => scenario(h, i), [h, i]);
  const point = h[i];
  const m = result?.model;
  const counts = m ? [m.up, m.freq[5], m.down] : [];
  const leading = counts.indexOf(Math.max(...counts));
  const strong = counts[leading] > 1000;
  return (
    <section style={{ flex: '1 1 310px', minWidth: 0, padding: '10px 14px', background: '#fff', border: '1px solid #dbe3ec', borderRadius: 8 }}>
      <div style={{ display:'flex', gap:8, alignItems:'baseline', flexWrap:'wrap' }}>
        <strong style={{fontSize:15}}>Record{id}</strong>
        {result && <span>{['风险','中性','偏强'][point.long+1]}窗 · {point.scope==='POINT_IN_TIME'?'PIT 输入':'历史重建'}</span>}
        {m && <strong style={{marginLeft:'auto',color:strong?colors[leading]:'#475569'}}>
          {strong ? leading===1 ? '维持占多数' : (['转强','维持','转弱'][leading]+'占多数 · 中位第'+m.day+'日') : '方向分散'}
        </strong>}
      </div>
      {!result ? <div>当日窗口缺失或样本无法核对，未推演</div> : <>
        <div style={{marginTop:6}}>5 日内到期 <b>{result.expiry[4]}</b> / {point.a[0]} 条 · 仅移出时{signal(result.out)}</div>
        {m ? <>
          <div aria-hidden="true" style={{display:'flex', height:7, borderRadius:6, overflow:'hidden', margin:'10px 0 4px'}}>
            {counts.map((c,k)=><div key={k} style={{width:c/20+'%',background:colors[k]}} />)}
          </div>
          <div style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:4}}>
            {counts.map((c,k)=><span key={k} style={{color:colors[k]}}>{['转强','维持','转弱'][k]} <b>{pct(c/2000)}</b></span>)}
          </div>
          {id === 1 ? (
            <div style={{marginTop:6}}>5 日预计新增 <b>{Math.round(estimateRecord1Volume(h, i, m.volume))}</b> 条 · 独立估计，不参与换档推演</div>
          ) : (
            <div style={{marginTop:6}}>预计新增均值 <b>{Math.round(m.volume)}</b> 条 · 中间 80% 为 {m.low}–{m.high} 条</div>
          )}
          <details style={{marginTop:4}}>
            <summary style={{cursor:'pointer',color:'#24599a'}}>每日首次转换与新增构成 · {result.used} 个历史片段</summary>
            <table style={{width:'100%',textAlign:'right',fontVariantNumeric:'tabular-nums'}}>
              <thead><tr>{['推演日','累计到期','首次转强','首次转弱'].map(t=><th key={t} style={{textAlign:'right'}}>{t}</th>)}</tr></thead>
              <tbody>{result.expiry.map((n,k)=><tr key={k}><td>第 {k+1} 日</td><td>{n}</td><td>{pct(m.freq[6+k]/2000)}</td><td>{pct(m.freq[4-k]/2000)}</td></tr>)}</tbody>
            </table>
            {id === 1 && <div style={{marginTop:6}}>
              换档模拟采用原样本路径，新增均值 {Math.round(m.volume)} 条，中间 80% 为 {m.low}–{m.high} 条。
              独立估计按模拟均值 50%、近 5 日总量 25%、当日量折算 5 日 25% 加权。
            </div>}
            <div>模拟新增中 {m.shares.map((v,k)=>['低位','负面','报扩'][k]+' '+(v===null?'未知':pct(v))).join(' · ')}</div>
            <div>共 {result.available} 个可用片段，抽取相近片段 2,000 次。占比为模拟频率，0% 或 100% 仍有不确定性。</div>
          </details>
        </> : <div>同来源历史片段 {result.available}/15，仅展示到期影响。</div>}
      </>}
    </section>
  );
}

export default function CalScenarioPanel({ date: active, pinned, r1, r2 }: { date:string, pinned:boolean, r1:MTempItem[], r2:MTempItem[] }) {
  const date = useMemo(() => {
    if (!active || pinned) return active;
    const available = (row: MTempItem) => row.datestr <= active && row.trail_data_complete && row.short_data_complete;
    const dates = new Set(r2.filter(available).map(row=>row.datestr));
    return r1.slice().reverse().find(row=>available(row) && dates.has(row.datestr))?.datestr ?? active;
  }, [r1,r2,active,pinned]);
  if (!date) return null;
  return <div data-testid="cal-scenarios" style={{background:'#f5f8fc',borderRadius:10,padding:12,marginBottom:12,color:'#334155',fontSize:13,lineHeight:1.7}}>
    <div style={{marginBottom:7}}><strong style={{fontSize:15}}>窗口转换推演 · {date}</strong>　未来 5 日首次换档 · 周末顺延，未扣节假日 · 仅供观察</div>
    {active!==date && <div style={{marginBottom:6,color:'#8a5300'}}>{active} 两库窗口未齐，以下为最近共同窗口日 {date} 的推演。</div>}
    <div style={{display:'flex',flexWrap:'wrap',gap:10}}>
      <Pool rows={r1} date={date} id={1}/><Pool rows={r2} date={date} id={2}/>
    </div>
    <div style={{marginTop:6}}>按所选日的 CAL20、CAL5 和报警构成匹配历史片段。转强、转弱表示窗口升降档，日期取该方向的中位日。正式状态和策略不变。</div>
    {date>='2026-12-22' && <details><summary style={{cursor:'pointer',color:'#24599a'}}>历史误报与漏报 · 2026-12-22 固定复核</summary>
      常态重建 216 日，Record1 提醒 25 日、误报 5 日、漏掉 6/14 次转换，Record2 提醒 51 日、误报 13 日、漏掉 2/19 次转换。
      PIT 输入回放 36 日，两库均提醒 4 日，分别误报 4 日、1 日，漏掉 1/1、0/2 次。误报含方向错误或五日内未变。
      提醒按转换合计至少 50% 且方向有高低计，重复提醒按日计，转换按事件去重。以上为历史回放，非实时信号。
    </details>}
  </div>;
}
