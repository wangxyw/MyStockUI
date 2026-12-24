import { formatAlertHistoryMetrics } from './alertHistoryMetrics';
/**
 * 交易执行层 — Core A + Short E 策略执行工作台
 *
 * 数据来源: /api/trade_execution
 * 策略依据: trade_execution_strategy_v1_1_2026_06_27.md
 */
import { Button, Pagination, Tag } from 'antd';
import React, { useEffect, useState } from 'react';
import { get, post } from '../lib';
import FocusJourney from './FocusJourney';
import './tradeExecution.css';
import { StockChartsButton } from './StockChartsButton';

interface TradeCandidate {
  review?: { comparable:boolean; prior_touch:boolean; basis_close: number | null; basis_window: string | null; latest_close: number | null;
    latest_date: string | null; observed: string | null };
  id: number;
  symbol: string;
  name: string;
  datestr: string;
  alert_date: string;
  days_since_alert: number | null;
  entry_window_basis?: string;
  entry_window_basis_label?: string;
  entry_window_basis_date?: string;
  entry_window_day_count?: number | null;
  pullback_trigger_date?: string | null;
  pullback_wait_days?: number | null;
  pullback_trigger_ret_pct?: number | null;
  final_price: number;
  alert_price: number | null;
  execution_price: number | null;
  execution_price_date: string | null;
  tp_price: number | null;
  sl_price: number | null;
  move_since_alert_pct: number | null;
  entry_risk_state: string | null;
  execution_note: string | null;
  execution_status: 'executable' | 'expired' | 'blocked' | 'invalid_date' | string;
  execution_status_label: string | null;
  execution_status_reason: string | null;
  is_current_executable: boolean;
  strategy_result_status: 'tp' | 'sl' | 'time' | 'open' | 'no_price' | string;
  strategy_result_label: string | null;
  strategy_result_date: string | null;
  strategy_result_ret_pct: number | null;
  strategy_result_hold_days: number | null;
  strategy_max_ret_pct: number | null;
  strategy_min_ret_pct: number | null;
  d30_result_status: 'tp' | 'sl' | 'time' | 'open' | 'no_price' | string;
  d30_result_label: string | null;
  d30_result_date: string | null;
  d30_result_ret_pct: number | null;
  d30_result_hold_days: number | null;
  d30_max_ret_pct: number | null;
  d30_min_ret_pct: number | null;
  alert_decision: string;
  max_240_pct: number | null;
  min_240_pct: number | null;
  post_alert_decision: string;
  trade_action: string;
  strategy_layer: 'core_a' | 'short_e' | string;
  strategy_code: string;
  strategy_name: string;
  entry_window_days: number;
  tp_pct: number;
  sl_pct: number;
  max_hold_days: number;
  replay_metric_scope: string;
  replay_sample_n: number;
  replay_win_pct: number;
  tp_hit_pct: number;
  sl_hit_pct: number;
  time_exit_pct: number;
  replay_avg_ret_pct: number;
  replay_avg_hold_days: number;
  replay_efficiency_20d: number;
  market_regime: string;
  current_market_regime: string;
  signal_market_regime: string;
  market_window_signal?: string | null;
  market_window_title?: string | null;
  market_window_desc?: string | null;
  market_window_date?: string | null;
  trade_reason: string;
  recent_pressure_suspended?: boolean;
}

const REGIME_LABELS: Record<string, string> = {
  hot_expand: '热市 · 报扩',
  neutral: '中性',
  weak_contract: '弱市 · 收缩',
};

const STRATEGY_ORDER: Record<string, number> = {
  E1_TP5H5: 1,
  E4_TP10H20: 2,
  CORE_A_TP30H90: 10,
};

const STATUS_ORDER: Record<string, number> = {
  executable: 1,
  suspended: 2,
  expired: 3,
  blocked: 4,
  invalid_date: 5,
};

function sortCandidates(list: TradeCandidate[]): TradeCandidate[] {
  const triggerTime = (candidate: TradeCandidate) => {
    const rawDate =
      candidate.entry_window_basis_date ||
      candidate.pullback_trigger_date ||
      candidate.alert_date ||
      candidate.datestr ||
      '';
    const time = new Date(rawDate).getTime();
    return Number.isNaN(time) ? 0 : time;
  };

  return [...list].sort((a, b) => {
    const ad = triggerTime(a);
    const bd = triggerTime(b);
    if (ad !== bd) return bd - ad;
    const sa = STATUS_ORDER[a.execution_status] ?? 9;
    const sb = STATUS_ORDER[b.execution_status] ?? 9;
    if (sa !== sb) return sa - sb;
    const pa = STRATEGY_ORDER[a.strategy_code] ?? 99;
    const pb = STRATEGY_ORDER[b.strategy_code] ?? 99;
    if (pa !== pb) return pa - pb;
    const da = a.entry_window_day_count ?? a.days_since_alert ?? 99;
    const db = b.entry_window_day_count ?? b.days_since_alert ?? 99;
    if (da !== db) return da - db;
    return (b.replay_efficiency_20d || 0) - (a.replay_efficiency_20d || 0);
  });
}

function fmtNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

function fmtPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

async function fetchBatchIndustry(symbols: string[]): Promise<Map<string, string>> {
  if (!symbols.length) return new Map();
  try {
    const stocksParam = symbols.map((s) => `'${s}'`).join(',');
    const response = await post(`/api/boards_of_stock?stocks=${stocksParam}`, {});
    const industryMap = new Map<string, string>();
    (response as any[]).forEach((item) => {
      if ((item.business_type === 'sw1_hy' || item.business_type === 'swhy') && item.symbol) {
        if (!industryMap.has(item.symbol)) {
          industryMap.set(item.symbol, item.name);
        }
      }
    });
    return industryMap;
  } catch (error) {
    console.error('批量获取行业信息失败', error);
    return new Map();
  }
}

const windows = ['BAD_GUARD', 'NEUTRAL_WAIT', 'GOOD_ALLOW'];
const windowName = (v?: string | null) => ['风险防守','中性等待','偏强放行'][windows.indexOf(v || '')] || '待核';
const money = (v?: number | null) => v != null && v > 0 ? '¥' + fmtNum(v) : '未知';
const shift = (date:string, days:number) => {
  const t = Date.parse(date);
  return Number.isFinite(t) && Number.isInteger(days) ? new Date(t + days * 86400000).toISOString().slice(0,10) : '';
};
type Env = { reference_window?:string; expected_date?:string; reference_date?:string; window_signal?:string; window_date?:string;
  window_scope?:string; temp?:string; alarm_dir?:string; trail_low_pos_pct?:number; trail_negative_pct?:number;
  trail_m_expand_pct?:number; window_desc?:string };
function current(e:Env) {
  return e.expected_date && e.window_date === e.expected_date && e.window_scope === 'POINT_IN_TIME'
    ? windows.indexOf(e.window_signal || '') : -1;
}

export function assess(c:TradeCandidate,e:Env) {
  const r=c.review, date=c.entry_window_basis_date || c.alert_date;
  const end=shift(date,c.entry_window_days);
  const base=r?.basis_close, price=r?.latest_close;
  const target=base && base>0 ? Math.round(base*(100+c.tp_pct))/100 : null;
  const stop=base && base>0 ? Math.round(base*(100+c.sl_pct))/100 : null;
  const valid=r?.comparable && !!price && price>0 && !!target && !!stop && stop>0 && target>stop;
  const inside=valid && price!>stop! && price!<target!;
  const plan = {date,end,target,stop,
    move:valid ? (price!/base!-1)*100 : null,
    reward:inside ? (target!/price!-1)*100 : null,
    risk:inside ? (stop!/price!-1)*100 : null,
    ratio:inside ? (target!-price!)/(price!-stop!) : null,
    boundary:valid && !inside ? (price!>=target!?'已达或超过原止盈价':'已达或低于原止损价') : ''};
  const result=(group:'now'|'wait'|'past',label:string,reason:string,color:string) =>
    ({...plan,group,label,reason,color});
  const reason=c.execution_status_reason || '';
  if(c.execution_status==='blocked') return result('past','已排除',reason || '后市规则排除','blue');
  if(c.execution_status==='expired') return result('past','已失效',reason || '超过入场期限','default');
  if(c.execution_status==='closed') return result('past','策略已结束',reason,'default');
  const pending=(why:string)=>result('wait','数据待核',why,'orange');
  if(!end || !e.reference_date || e.reference_date!==e.expected_date || date>e.reference_date ||
     c.execution_status==='invalid_date') return pending('策略参考日与应有收盘日未对齐，请核对日期');
  if(end<e.reference_date) return result('past','已失效','超过原计划期限','default');
  if(c.execution_status==='suspended') return result('wait','暂缓执行',reason || '策略暂停','green');
  if(c.execution_status!=='executable' || c.strategy_layer==='pullback_entry' || c.trade_action==='候选验证')
    return result('wait','等待确认',reason || '仅观察，未获正式放行','gold');
  if(!valid || r?.latest_date!==e.expected_date) return pending('价格路径不连续或缺少同日有效收盘价');
  if(current(e)<0 || !windows.includes(r?.basis_window || '')) return pending('缺少当前或入场基准日的精确窗口');
  if(plan.boundary || r?.prior_touch)
    return result('wait','计划待复核',plan.boundary || '此前收盘已触及原止盈或止损线，请复核入场依据','orange');
  if(current(e)===0 || r?.basis_window==='BAD_GUARD') return result('wait','暂缓复核','风险窗口，请先核对市场环境','green');
  if(current(e)===1) return result('wait','等待确认','当前窗口中性，原策略仍在入场期内','gold');
  if(c.trade_action==='谨慎可买') return result('now','谨慎执行',reason,'orange');
  if(c.trade_action!=='可买') return pending('原规则未给出明确动作');
  return result('now','符合执行条件',reason,'red');
}

function Plan({c,e,industry}:{c:TradeCandidate;e:Env;industry?:string}) {
  const [show,setShow]=useState(false);
  const p=assess(c,e), r=c.review;
  const a=windows.indexOf(r?.basis_window || ''), b=current(e);
  const change=a<0 || b<0 ? '变化待核' : b>a?'改善':b<a?'恶化':'维持';
  const remaining=p.end && e.reference_date ? Math.round((Date.parse(p.end)-Date.parse(e.reference_date))/86400000) : null;
  const tone=(v?:number|null)=>v==null || v===0?'':v>0?'te-up':'te-down';
  const facts=[
    ['报警收盘',money(c.alert_price)],['入场基准',money(r?.basis_close)],
    ['最新收盘',money(r?.latest_close)],['较基准',fmtPct(p.move,2),tone(p.move)],
    ['原止盈 '+fmtPct(c.tp_pct),money(p.target),'te-up'],['原止损 '+fmtPct(c.sl_pct),money(p.stop),'te-down'],
    ['剩余上行',fmtPct(p.reward,2),tone(p.reward)],['至止损',fmtPct(p.risk,2),tone(p.risk)],['盈亏比',fmtNum(p.ratio),'te-ratio'],
    ['规则回放 H'+c.max_hold_days,c.strategy_result_label || '未知',tone(c.strategy_result_ret_pct)],
    ['回放收益',fmtPct(c.strategy_result_ret_pct,2),tone(c.strategy_result_ret_pct)],
    ['30日参考',fmtPct(c.d30_result_ret_pct,2),tone(c.d30_result_ret_pct)]
  ];
  return <article className="te-card" data-tone={p.color}>
    <div className="te-line"><strong>{c.name} · {c.symbol}</strong><Tag color="blue">{industry || '行业待核'}</Tag>
      <Tag color={c.strategy_layer==='short_e'?'volcano':'gold'}>{c.strategy_name}</Tag>
      <Tag color={p.color}>{p.label}</Tag><span>最长持有 {c.max_hold_days} 个交易日</span>
      <StockChartsButton symbol={c.symbol} name={c.name} datestr={c.alert_date} size="small"/>
      <span className="te-reason">{formatAlertHistoryMetrics(p.reason)}</span>
    </div>
    <div className="te-line te-track">
      <span>报警 {c.alert_date}</span><span>→ {c.entry_window_basis==='trigger_date'?'回撤触发':'入场起算'} {p.date}</span>
      <span>→ 截止 {p.end || '未知'}（含）</span>
      {remaining!=null && remaining>=0 && p.group!=='past' && <b>{remaining===0?'截止日':'还剩 '+remaining+' 个自然日'}</b>}
      <span>最近观察 {r?.observed || '未知'}</span><span>收盘价日期 {r?.latest_date || '未知'}</span>
      <span>起算日 {windowName(r?.basis_window)} → 当前 {windowName(windows[b])} · <b className={a>=0 && b>=0?tone(b-a):''}>{change}</b></span>
      {c.pullback_wait_days!=null && <span>回撤等待 {c.pullback_wait_days} 个交易日 · {fmtPct(c.pullback_trigger_ret_pct,2)}</span>}
      <span className="te-warn">{p.boundary || (!r?.comparable && '价格路径缺失或存在断点，暂停测算剩余空间。')}</span></div>
    <div className="te-grid">{facts.map(([title,value,color])=><div key={title}>{title}<strong className={color}>{value}</strong></div>)}</div>
    <div className="te-line te-foot">
      <Button size="small" onClick={()=>setShow(!show)} aria-expanded={show}>{show?'收起报警历程':'报警历程与回撤修复'}</Button>
      <span>{c.strategy_code} · {formatAlertHistoryMetrics(c.alert_decision || '')}</span>
      <details><summary>规则依据与历史回放</summary>
      <p>报警环境 {REGIME_LABELS[c.signal_market_regime] || '未知'}　原规则动作「{c.trade_action}」仅供追溯　{c.trade_reason?.replace('后市无障碍','未记录后市画像')}</p>
      <p>后市画像　{formatAlertHistoryMetrics(c.post_alert_decision || '未知')}</p>
      <p>基准收盘回放 H{c.max_hold_days}　{c.strategy_result_label} {fmtPct(c.strategy_result_ret_pct,2)}　{c.strategy_result_date}　区间最高 / 最低 {fmtPct(c.strategy_max_ret_pct)} / {fmtPct(c.strategy_min_ret_pct)}</p>
      <p>30 日参考　{c.d30_result_label} {fmtPct(c.d30_result_ret_pct,2)}　最高 / 最低 {fmtPct(c.d30_max_ret_pct)} / {fmtPct(c.d30_min_ret_pct)}</p>
      <p>长期回看 240 日　最高 / 最低 {fmtPct(c.max_240_pct)} / {fmtPct(c.min_240_pct)}</p>
      </details>
    </div>
    {show && <FocusJourney book="record1" symbol={c.symbol} date={c.alert_date}/>}
  </article>;
}

function MarketContext({date}:{date?:string}) {
  const [text,setText]=useState('读取全市场状态…');
  useEffect(()=>{
    const controller=new AbortController();
    if(!date) {setText('日期待核');return;}
    fetch('/api/market_regime_trend',{signal:controller.signal}).then(res=>res.json()).then(data=>{
      if(controller.signal.aborted)return;
      const v=data.rows?.filter((row:any)=>row.date<=date).pop();
      if(!v) return setText('全市场状态待核');
      const anomaly:Record<string,string>={new:'新出现',active:'持续',cleared:'解除',quiet:'未触发'};
      setText(v.date+' · '+[v.background==null?'背景未定':['下行背景','中性背景','上行背景'][v.background+1],
        v.swing==null?'波段未定':['波段下行','波段盘整','波段上行'][v.swing+1],
        '个股普跌 '+(anomaly[v.anomaly] || '待核')].join(' · '));
    }).catch(()=>{if(!controller.signal.aborted)setText('全市场状态暂不可用');});
    return ()=>controller.abort();
  },[date]);
  return <a href="/da_trends" target="_blank" rel="noreferrer">{text} ↗</a>;
}

const HISTORY_PAGE_SIZE = 100;

export default function TradeExecutionView({recordType='record1'}:{recordType?:string}) {
  const [rows,setRows]=useState<TradeCandidate[]>([]);
  const [env,setEnv]=useState<Env>({});
  const [industries,setIndustries]=useState(new Map<string,string>());
  const [state,setState]=useState('loading');
  const [refresh,setRefresh]=useState(0);
  const [history,setHistory]=useState(true);
  const [filter,setFilter]=useState('');
  const [page,setPage]=useState(1);
  const historyTop=React.useRef<HTMLElement>(null);
  useEffect(()=>{
    if(recordType!=='record1') return;
    let alive=true;
    setState('loading');
    get('/api/trade_execution?record_type=record1').then((data:any)=>{
      if(!alive)return;
      if(!Array.isArray(data?.candidates)) throw Error('invalid data');
      const list=sortCandidates(data.candidates);
      setRows(list); setEnv(data.market_env || {}); setState('ready');
      fetchBatchIndustry([...new Set(list.map(c=>c.symbol))]).then(map=>{if(alive)setIndustries(map);});
    }).catch(()=>{if(alive)setState('failed');});
    return ()=>{alive=false;};
  },[recordType,refresh]);
  if(recordType!=='record1') return <p>Record2 暂未纳入正式交易执行。</p>;
  if(state==='loading')return <p>正在核对执行记录和市场窗口…</p>;
  const retry=<Button size="small" onClick={()=>setRefresh(refresh+1)}>刷新数据</Button>;
  if(state==='failed')return <p>执行记录读取失败，请重试。 {retry}</p>;
  const groups:{now:TradeCandidate[];wait:TradeCandidate[];past:TradeCandidate[]}={now:[],wait:[],past:[]};
  rows.forEach(c=>groups[assess(c,env).group].push(c));
  const count=(status:string)=>rows.filter(c=>c.execution_status===status).length;
  const show=(c:TradeCandidate)=><Plan key={c.strategy_code+'-'+c.id} c={c} e={env} industry={industries.get(c.symbol)}/>;
  const selected=groups.past.filter(c=>(c.symbol+c.name).toLowerCase().includes(filter.trim().toLowerCase()));
  const currentPage=Math.min(page,Math.max(1,Math.ceil(selected.length/HISTORY_PAGE_SIZE)));
  const offset=(currentPage-1)*HISTORY_PAGE_SIZE;
  const pageRows=selected.slice(offset,offset+HISTORY_PAGE_SIZE);
  const pager=selected.length>HISTORY_PAGE_SIZE && (
    <Pagination size="small" current={currentPage} pageSize={HISTORY_PAGE_SIZE}
      total={selected.length} showSizeChanger={false}
      showTotal={(total,range)=>range.join('–')+' / '+total+' 条'}
      onChange={next=>{
        setPage(next);
        historyTop.current?.scrollIntoView({block:'start'});
      }}/>
  );
  const m=current(env);
  const efficiencies=groups.now.map(c=>c.replay_efficiency_20d).filter(v=>v!=null && Number.isFinite(+v));
  const efficiency=efficiencies.length ? efficiencies.reduce((sum,v)=>sum+Number(v),0)/efficiencies.length : null;
  return <main className="te">
    <section className="te-top">
      <div className="te-line te-stats">
        <div>策略记录<strong className="te-orange">{rows.length}</strong>短效 {rows.filter(c=>c.strategy_layer==='short_e').length} · 核心 {rows.filter(c=>c.strategy_layer==='core_a').length}</div>
        <div>当前符合条件<strong className="te-up">{groups.now.length}</strong>等待与待核 {groups.wait.length} · 历史 {groups.past.length}</div>
        <div>规则回放<strong>止盈 {countOutcome('tp')} · 止损 {countOutcome('sl')}</strong>到期 {countOutcome('time')} · 跟踪中 {countOutcome('open')}</div>
        <div>同日 M 窗口<strong className={m<0?'te-orange':m===2?'te-up':m===0?'te-down':''}>{windowName(windows[m])}</strong>{env.expected_date || '日期待核'}</div>
        <div className="te-context">
          <strong>Record1 · 交易执行　{env.temp || '未知'} · {env.alarm_dir || '未知'}</strong>
          <span>策略参考日 {env.reference_date || '未知'}　全市场重建参考 </span><MarketContext date={env.expected_date} key={refresh}/>
          <div><Tag color="red">符合条件</Tag><Tag color="orange">谨慎 / 待核</Tag><Tag color="green">暂缓</Tag><Tag>已失效</Tag><Tag color="blue">已排除</Tag></div>
        </div>
        {retry}
      </div>
      {m<0?<div className="te-warn">应有收盘日缺少可核实的 M 窗口，不作中性或放行判断。</div>:
        <p>精确日期 PIT · {env.window_date}　低位 {fmtPct(env.trail_low_pos_pct)}　负面 {fmtPct(env.trail_negative_pct)}　报扩 {fmtPct(env.trail_m_expand_pct)}　{env.window_desc}</p>}
      {env.reference_date!==env.expected_date && <div className="te-warn">策略参考日与应有收盘日未对齐。{env.reference_date} 窗口为{windowName(env.reference_window)}，仅供历史参考。</div>}
      <p>中性或风险窗口提示等待。入场期按自然日，剩余空间按最新收盘与原目标估算，未计费用。规则回放含未执行记录，30 日止盈 {rows.filter(c=>c.d30_result_status==='tp').length} 条，无账户成交回执。</p>
    </section>
    {!!groups.now.length && <h3>当前符合执行条件 · {groups.now.length}</h3>}
    {efficiency!=null && <p>当前候选的历史平均效率（20 天折算） {fmtPct(efficiency,2)}</p>}
    {groups.now.map(show)}
    {!!groups.wait.length && <h3>等待确认与暂缓 · {groups.wait.length}</h3>}
    {groups.wait.map(show)}
    {!rows.length && <p>当前没有正式策略记录。</p>}
    <section className="te-history" ref={historyTop}>
      <div className="te-line">
      <Button type="link" aria-expanded={history} onClick={()=>setHistory(!history)}>{history?'收起':'展开'}历史复盘 · {groups.past.length} 条</Button>
      <span>已过期 {count('expired')} · 已排除 {count('blocked')}</span>
      {history && <>
        <input aria-label="搜索历史股票" placeholder="输入股票名称或代码" value={filter} onChange={event=>{setFilter(event.target.value);setPage(1);}}/>
        <span>按触发日倒序 · 每页 100 条</span>
        {pager || <span>匹配 {selected.length} 条</span>}
      </>}
      </div>
      {history && pageRows.map(show)}
      {history && pager && <div style={{display:'flex',justifyContent:'flex-end',paddingBottom:12}}>{pager}</div>}
    </section>
  </main>;
  function countOutcome(status:string) {return rows.filter(c=>c.strategy_result_status===status).length;}
}
