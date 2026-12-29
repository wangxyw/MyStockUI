import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Collapse, ConfigProvider, DatePicker, Empty, Input, Radio, Select, Space, Spin, Table, Tabs, Tag, Tooltip } from 'antd';
import { ReloadOutlined, TrophyOutlined } from '@ant-design/icons';
import moment from 'moment';
import datePickerZhCN from 'antd/es/date-picker/locale/zh_CN';
import { get } from '../lib';
import './aiCompetition.css';
import { selectionSources, sharedSelections } from './aiCompetitionShared';

const periodLabels: Record<string, string> = { day: '统计归属日期', month: '统计归属月份', quarter: '统计归属季度', year: '统计归属年份' };
const periodFormats: Record<string, string> = { month: 'YYYY年MM月', quarter: 'YYYY年第Q季度', year: 'YYYY年' };
const periodPickerLocale = { ...datePickerZhCN, lang: { ...datePickerZhCN.lang, monthFormat: 'M月', quarterFormat: '[第]Q[季度]' } };

const labels: Record<string, string> = { TP: '止盈', SL: '止损', TIME: '到期退出', OPEN: '跟踪中', PENDING_ENTRY: '待下一交易日', EXPIRED_UNFILLED: '限价未成交', EXPIRED_NO_PRICE: '有效日无行情', NO_ENTRY_PRICE: '无入场行情', NO_OPEN_PRICE: '缺少开盘价', INCOMPLETE_OHLC: '路径数据缺失', MISSING_TERMS: '条件缺失', UNSIZABLE: '不足一手', UNSUPPORTED_MODEL: '模型待接入' };
const reasons: Record<string, string> = { NOT_ARMED_WINDOW: '窗口未开', NOT_ARMED_CASH: '资金不足', NOT_ARMED_CAPACITY: '仓位已满', NOT_ARMED_EXISTING_SOURCE_OR_SYMBOL: '已有来源/持仓', HISTORICAL_EXECUTION_UNKNOWN: '缺少执行证据', ARMED: '已挂条件单', QUALIFIED: '符合条件，未挂单', FILLED: '已买入', EXPIRED_UNFILLED: '条件单过期' };
const format = (v: any, digits = 2) => v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(digits);
const percent = (v: any) => v === null || v === undefined ? '—' : `${Number(v) > 0 ? '+' : ''}${format(v)}%`;
const ReturnValue = ({ value }: { value: any }) => <span className={value > 0 ? 'ai-positive' : value < 0 ? 'ai-negative' : ''}>{percent(value)}</span>;
const OutcomeCell = ({ result }: { result: any }) => <Tooltip title={result.reason}>
  <div><Tag color={result.status === 'TP' ? 'red' : result.status === 'SL' ? 'green' : result.status === 'OPEN' ? 'blue' : 'default'}>{labels[result.status] || result.status}</Tag>
    <ReturnValue value={result.netReturnPct ?? result.markReturnPct} /></div>
  <div className="ai-sub">{result.exitDate || result.entryDate || '尚未入场'}{result.holdDays !== null ? ` · ${result.holdDays}交易日` : ''}{result.status === 'OPEN' ? ' · 浮动' : ''}</div>
</Tooltip>;

const selectionValue = (value?: string | null) => value?.trim() || '未知';

const SelectionFacts = ({ candidate }: { candidate: {
  alertDate?: string | null; alertDateScope?: string; decisionDate?: string | null; ruleId?: string | null;
} }) => {
  const alertDate = selectionValue(candidate.alertDate);
  return <>
    原报警日 {alertDate}{alertDate !== '未知' && candidate.alertDateScope === 'CURRENT_SOURCE_LOOKUP' && '（当前源补查）'}
    {' · '}选股日 {selectionValue(candidate.decisionDate)}
    {' · '}规则 {selectionValue(candidate.ruleId)}
  </>;
};

const matureHistorySources: Record<string, string> = {
  OBSERVED: '当日日结留存', RECONSTRUCTED: '历史重建', RECORDED_LEDGER: '旧流水', UNKNOWN: '来源未知',
};

const MatureHistoryDetail = ({ history }: { history?: {
  sampleCount: number; decisionDays: number; firstDecisionDate: string | null; lastDecisionDate: string | null;
  sources: Record<string, number>;
} }) => {
  const label = '选股日前成熟历史';
  if (!history) return <p className="ai-sub">{label} · 暂不可用</p>;
  if (!history.sampleCount) return <p className="ai-sub">{label} · 当时无成熟样本</p>;
  const dates = history.firstDecisionDate === history.lastDecisionDate
    ? history.firstDecisionDate : `${history.firstDecisionDate} 至 ${history.lastDecisionDate}`;
  const sources = Object.entries(history.sources)
    .map(([source, count]) => `${matureHistorySources[source] || '来源未知'} ${count} 笔`).join('、');
  return (
    <p className="ai-sub">
      <strong>{label}</strong> · {history.sampleCount} 笔 · 选股日期 {dates}（{history.decisionDays} 日） · 来源 {sources}
    </p>
  );
};

const SourceBadges = ({ stock, date }: { stock?: { members: Parameters<typeof selectionSources>[0] }; date?: string }) => {
  const { qualityTeams, hasFacai, otherTeams } = selectionSources(stock?.members || [], date);
  return (
    <Space size={[0, 4]} wrap>
      {qualityTeams.length > 0 && <Tag color="blue">
        {qualityTeams.length === 2 ? 'Codex、Kimi · 同源质量框架' : `${qualityTeams[0]} · 质量框架`}
      </Tag>}
      {hasFacai && <Tag color="gold">facai · CHIP / DMI 规则</Tag>}
      {otherTeams.map(team => <Tag key={team}>{team === 'Deepseek' ? 'facai' : team} · 来源未归类</Tag>)}
    </Space>
  );
};

const yuan = (value: number | null) => value == null ? '未知' :
  '¥' + value.toLocaleString('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2});

export function executionText(r: any) {
  if (r.captureScope === 'SHADOW_ONLY' || r.status === 'SHADOW_ONLY') return '仅观察 · 不参与交易';
  const a = r.actual;
  if (a.buyDate) return (a.sellDate ? '已买入并平仓' : '已买入') + ' · ' + a.buyDate +
    (a.buyPrice != null ? ' @ ' + yuan(a.buyPrice) : '') + (a.shares ? ' × ' + a.shares + ' 股' : '');
  if (r.status === 'NOT_ARMED_WINDOW') {
    const window = r.reason === 'WINDOW_BAD_GUARD' || r.marketWindow === 'BAD_GUARD' ? '坏窗口防守' :
      r.reason === 'WINDOW_NEUTRAL_WAIT' || r.marketWindow === 'NEUTRAL_WAIT' ? '中性等待' : '窗口未开';
    return '未挂单 · ' + window;
  }
  if (['ARMED','PLACED','PENDING'].includes(r.status)) return '已挂单 · 待核成交';
  if (r.status === 'FILLED') return '订单标记成交 · 缺买入流水';
  if (r.status === 'EXPIRED_NO_PRICE') return '已过期 · 无行情';
  if (r.status === 'EXPIRED_UNFILLED') return '已过期 · 未成交';
  if (r.status?.startsWith('CANCELED')) return '已撤单 · ' + (r.reason || '原因未知');
  if (r.status?.startsWith('NOT_ARMED_')) return '未挂单 · ' + (reasons[r.status] || r.reason || '原因未知');
  return r.status === 'QUALIFIED' ? '符合条件 · 后续执行未知' : '执行未知';
}

function Opportunity({teams,date,asOf}:{teams:any[];date:string;asOf:string}) {
  const [open,setOpen] = useState(false);
  return <div className="window-review" data-testid="opportunity">
    <Button type="link" size="small" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'收起':'展开'}窗口拦截与机会成本复盘 · {date}</Button>
    {open && <>
      <p className="ai-note">事后模拟至 {asOf} · 仅统计窗口未放行且未买入的记录。假设次日开盘买入，第 20 个交易日收盘卖出，扣往返 0.20 个百分点。未按原条件单或资金限额执行，非账户损益。</p>
      {teams.map(t=>{
        const rows=t.list.filter((r:any)=>r.windowReplay && !r.actual.buyDate);
        const known=rows.filter((r:any)=>Number.isFinite(r.windowReplay.net));
        const wins=known.filter((r:any)=>r.windowReplay.net>0).length;
        const losses=known.filter((r:any)=>r.windowReplay.net<0).length;
        const mean=known.length && known.length===rows.length ? known.reduce((n:number,r:any)=>n+r.windowReplay.net,0)/rows.length : null;
        return rows.length ? <details key={t.id}>
          <summary><b>{t.label}</b>　拦截 {rows.length} · 可核 {known.length} · 错过盈利 {wins} · 避开亏损 {losses}　批次均值 {mean==null?'待核':<ReturnValue value={mean}/>}
          {rows.some((r:any)=>r.captureScope==='RECONSTRUCTED') && ' · 含历史重建'}</summary>
          <Table size="small" rowKey="id" dataSource={rows} pagination={{pageSize:10,hideOnSinglePage:true,showSizeChanger:false}} scroll={{x:720}}
            columns={[
              {title:'股票',render:(_,r:any)=>r.name+' '+r.symbol},
              {title:'规则',dataIndex:'ruleId'},
              {title:'拦截原因',render:(_,r:any)=>executionText(r)},
              {title:'模拟区间',render:(_,r:any)=>r.windowReplay.entry ? r.windowReplay.entry+' 至 '+r.windowReplay.exit : r.windowReplay.state},
              {title:'模拟净收益',render:(_,r:any)=>r.windowReplay.net==null?'未知':<ReturnValue value={r.windowReplay.net}/>}
            ]}/>
        </details> : <div key={t.id}>{t.label} · {t.account?.covered?'无窗口拦截':'无可核拦截记录'}</div>;
      })}
      <small>按队内已记录候选等权，未满期、缺价或进出单价不记零，整批完整才显示均值。各队可能同源，不合并计票。</small>
    </>}
  </div>;
}

function DailyDecisions({ data }: {data:any}) {
  const [selected,setSelected] = useState('');
  const [blockedOnly,setBlockedOnly] = useState(false);
  const blockedDates = new Set(data.teams.flatMap((t:any)=>t.candidates.filter((r:any)=>r.windowReplay && !r.actual.buyDate).map((r:any)=>r.decisionDate)));
  const days = Array.from(new Set<string>(data.teams.flatMap((t:any) => (t.daily || []).map((v:any)=>v.date)))).filter(d=>!blockedOnly || blockedDates.has(d)).sort().reverse();
  const date = days.includes(selected) ? selected : days[0];
  if (!date) return blockedOnly ? <Button onClick={()=>setBlockedOnly(false)}>无拦截日期 · 返回全部</Button> : null;
  const teams = data.teams.map((team:any) => {
    const account = team.daily?.find((v:any)=>v.date===date);
    const list = team.candidates.filter((v:any)=>v.decisionDate===date)
      .sort((a:any,b:any)=>(a.rank || Infinity)-(b.rank || Infinity));
    const trades = list.filter((v:any)=>v.actual.buyDate);
    const amount = trades.some((v:any)=>v.actual.amount==null) ? null :
      trades.reduce((sum:number,v:any)=>sum+v.actual.amount,0);
    const counts = new Map<string,number>();
    for (const row of list) {
      if (row.actual.buyDate) continue;
      const reason=executionText(row);
      counts.set(reason,(counts.get(reason)||0)+1);
    }
    return {...team,account,list,trades,amount,counts};
  });
  return <section className="ai-section">
    <div className="ai-section-title" style={{flexWrap:'wrap'}}>
      <div style={{flex:1,minWidth:260}}><h2>每日选股决策与资金使用</h2>
        <p>选股日收盘、分配新单前的账户估算 · 成交跟踪至 {data.meta.asOf}</p></div>
      <Space wrap>
        <Button type={blockedOnly?'primary':'default'} onClick={()=>setBlockedOnly(!blockedOnly)}>仅看窗口拦截日</Button>
        <Button disabled={days.indexOf(date)===days.length-1} onClick={()=>setSelected(days[days.indexOf(date)+1])}>前一日</Button>
        <Select aria-label="选股决策日期" showSearch value={date} onChange={setSelected} style={{width:165}}
          options={days.map(d=>({label:d,value:d}))}/>
        <Button disabled={date===days[0]} onClick={()=>setSelected(days[days.indexOf(date)-1])}>后一日</Button>
      </Space>
    </div>
    <Table size="small" rowKey="id" pagination={false} dataSource={teams} scroll={{x:1040}}
      columns={[
        {title:'团队',width:185,render:(_,t:any)=><strong style={{color:({Codex:'#2563eb',Deepseek:'#a65d10',Kimi:'#0f766e'} as Record<string,string>)[t.id]}}>{t.label}</strong>},
        {title:'可用资金',width:172,render:(_,t:any)=><Tooltip title={'账面现金 '+yuan(t.account?.cash)+' · 旧单预留 '+yuan(t.account?.reserved)}><strong>{yuan(t.account?.available)}</strong></Tooltip>},
        {title:'剩余仓位',width:130,render:(_,t:any)=><><strong>{t.account?.slots==null?'未知':t.account.slots+' / '+t.account.cap}</strong><div className="ai-sub">持有 {t.account?.held??'未知'} · 旧单 {t.account?.carried??'未知'}</div></>},
        {title:'候选',width:100,render:(_,t:any)=>t.list.length||t.account?.covered?t.list.length:'未知'},
        {title:'实际买入 / 金额',width:180,render:(_,t:any)=>t.list.length||t.account?.covered?<>{t.trades.length} 笔<div className="ai-sub">{yuan(t.amount)}</div></>:'未知'},
        {title:'未买入与待核原因',render:(_,t:any)=>t.counts.size?Array.from(t.counts as Map<string,number>).map(([text,n])=><div key={text}>{text} × {n}</div>):t.list.length?'已全部买入':t.account?.covered?'当日无候选':'无候选覆盖记录'}
      ]}
      expandable={{columnWidth:40,rowExpandable:(t:any)=>!!t.list.length,expandedRowRender:(t:any)=>
        <Table size="small" rowKey="id" pagination={false} dataSource={t.list} columns={[
          {title:'同队顺位',width:125,render:(_,r:any)=>r.rank>0?<Tooltip title={'原始优先级 '+r.rank}>{1+t.list.filter((v:any)=>v.rank>0&&v.rank<r.rank).length}{t.list.filter((v:any)=>v.rank===r.rank).length>1?'（并列）':''}</Tooltip>:'未知'},
          {title:'股票',render:(_,r:any)=><>{r.name} · {r.symbol}</>},
          {title:'选股规则',dataIndex:'ruleId'},
          {title:'条件限价',render:(_,r:any)=>yuan(r.limitPrice)},
          {title:'实际执行 / 原因',render:(_,r:any)=><Tooltip title={r.reason||'无原始说明'}><span>{executionText(r)}</span></Tooltip>},
          {title:'候选来源',render:(_,r:any)=>r.captureScope==='SHADOW_ONLY'?'仅观察':r.captureScope==='OBSERVED'?'当日快照':r.captureScope==='RECONSTRUCTED'?'历史重建':'订单记录'}
        ]}/>}}/>
    <Opportunity key={date+data.meta.asOf} teams={teams} date={date} asOf={data.meta.asOf}/>
    <p className="ai-note">展开团队查看顺位。按同日已记录候选的原始优先级升序排列，同值并列。可用资金和仓位按当日权益扣除未结旧单估算，非逐单余额。实际买入按选股日归属，金额不含费用。旧流水可能缺候选，独立于下方筛选。</p>
  </section>;
}

export default function AiCompetitionView(): JSX.Element {
  const [data, setData] = useState<any>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [scope, setScope] = useState('competition'), [period, setPeriod] = useState('month'), [periodDate, setPeriodDate] = useState('');
  const [days, setDays] = useState(0), [refresh, setRefresh] = useState(0), [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('all'), [listScope, setListScope] = useState('active'), [evalMode, setEvalMode] = useState('own');
  const [sharedFilter, setSharedFilter] = useState('all');
  const selectionEnd = scope === 'research' && data?.meta.asOf >= '2026-07-20' ? '2026-07-19' : data?.meta.asOf || '';
  const selectionStart = scope === 'competition' ? '2026-07-20' : '';
  const requestedAnchor = periodDate || data?.meta.periodDate || selectionEnd;
  const selectionDate = requestedAnchor > selectionEnd ? selectionEnd : requestedAnchor < selectionStart ? selectionStart : requestedAnchor;
  const changePeriod = (next: string) => { setPeriod(next); if (next !== 'all') setPeriodDate(selectionDate); };
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    const params = new URLSearchParams({ period, scope });
    if (periodDate && period !== 'all') params.set('period_date', periodDate);
    if (days) params.set('days', String(days));
    get(`/api/ai_competition?${params}`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setData(result); setLoading(false); }
    }).catch(err => { if (!controller.signal.aborted) { setError(err.message || '数据暂不可用'); setLoading(false); } });
    return () => controller.abort();
  }, [scope, period, periodDate, days, refresh]);
  const shared = useMemo(() => sharedSelections(data?.teams || [], listScope), [data, listScope]);
  const sharedMap = useMemo(() => new Map(shared.map(stock => [stock.symbol, stock])), [shared]);
  const matchesTeams = (stock: any) => sharedFilter === 'all' ? true : sharedFilter === 'shared' ? stock?.teamCount >= 2 : stock?.teamCount === Number(sharedFilter);
  const filtered = useMemo(() => (data?.teams || []).map((team: any) => ({ ...team, rows: team.candidates.filter((r: any) => {
    const inView = listScope === 'archive' ? !r.visible : listScope === 'all' ? true : r.visible;
    const text = `${r.symbol} ${r.name} ${r.industry} ${r.ruleId}`.toLowerCase();
    const state = r[evalMode].status;
    return inView && matchesTeams(sharedMap.get(r.symbol)) && (!search || text.includes(search.toLowerCase())) && (outcomeFilter === 'all' || outcomeFilter === 'completed' && ['TP', 'SL', 'TIME'].includes(state) || outcomeFilter === 'open' && ['OPEN', 'PENDING_ENTRY'].includes(state) || state === outcomeFilter);
  }) })), [data, search, outcomeFilter, listScope, evalMode, sharedFilter, sharedMap]);
  const matchedSymbols = new Set(filtered.flatMap((team: any) => team.rows.map((r: any) => r.symbol)));
  const sharedRows = shared.filter(stock => matchedSymbols.has(stock.symbol));
  const columns: any[] = [
    { title: '股票 / 选股来源', key: 'stock', width: 245, fixed: 'left', render: (_: any, r: any) => <div><strong>{r.name}</strong><div className="ai-sub">{r.symbol}</div><div><Tag>{r.family}</Tag></div><SourceBadges stock={sharedMap.get(r.symbol)} date={r.decisionDate} /></div> },
    { title: 'Industry', dataIndex: 'industry', width: 100, render: (v: string, r: any) => <Tooltip title={`行业口径：当前映射${r.industryAsOf ? `，记录于${r.industryAsOf}` : ''}`}>{v || '未映射'}</Tooltip> },
    { title: '选股日期 / 收盘价', key: 'decision', width: 155, sorter: (a: any, b: any) => (a.decisionDate || '').localeCompare(b.decisionDate || ''), render: (_: any, r: any) => <><strong>{selectionValue(r.decisionDate)}</strong><div>¥{format(r.decisionPrice)}</div><Tag color={r.captureScope === 'RECONSTRUCTED' ? 'orange' : 'blue'}>{r.captureScope === 'RECONSTRUCTED' ? '历史重建' : r.captureScope === 'OBSERVED' ? '日结捕获' : '已记录候选'}</Tag></> },
    { title: '报警日期 / 收盘价', key: 'alert', width: 135, render: (_: any, r: any) => <Tooltip title={r.alertDateScope === 'CURRENT_SOURCE_LOOKUP' ? '报警日期由当前源补查，未作为历史快照记录' : r.alertDateScope === 'MISSING' ? '缺少可验证的报警日期' : '已记录的报警基准'}><div>{selectionValue(r.alertDate)}<div>¥{format(r.alertPrice)}</div></div></Tooltip> },
    { title: '最新价 / 较报警涨跌', key: 'move', width: 155, sorter: (a: any, b: any) => (a.moveSinceAlertPct ?? -Infinity) - (b.moveSinceAlertPct ?? -Infinity), render: (_: any, r: any) => <><div>¥{format(r.currentPrice)} <ReturnValue value={r.moveSinceAlertPct} /></div><div className="ai-sub">行情 {r.currentPriceDate || '缺失'}</div><div className="ai-sub">较选股 <ReturnValue value={r.moveSinceSelectionPct} /></div></> },
    { title: '执行策略 · TP / SL / H', key: 'terms', width: 180, render: (_: any, r: any) => <><strong>{selectionValue(r.ruleId)}</strong><div>TP {format(r.tp, 0)}% / SL {format(r.sl, 0)}%</div><div className="ai-sub">H {r.horizon ?? '—'}个股交易日 · 限价 ¥{format(r.limitPrice)}</div></> },
    { title: '原策略候选假设', key: 'own', width: 190, render: (_: any, r: any) => <OutcomeCell result={r.own} /> },
    { title: '共同基准 · TP15/SL8/H60', key: 'benchmark', width: 200, render: (_: any, r: any) => <OutcomeCell result={r.benchmark} /> },
    { title: '实际操盘 / 未执行原因', key: 'actual', width: 175, render: (_: any, r: any) => <><Tag color={r.actual.status === 'NOT_BOUGHT' ? 'default' : 'purple'}>{r.actual.status === 'NOT_BOUGHT' ? '无买入回执' : r.actual.status === 'CLOSED' ? '实际已平仓' : '实际持仓'}</Tag>{r.actual.status === 'CLOSED' && <ReturnValue value={r.actual.returnPct} />}<div className="ai-sub">{executionText(r)}</div><Tooltip title={r.reason}><span className="ai-sub">{r.marketWindow === 'GOOD_ALLOW' ? '窗口允许' : r.marketWindow === 'NEUTRAL_WAIT' ? '中性等待' : r.marketWindow === 'BAD_GUARD' ? '坏窗口防守' : r.marketWindow}</span></Tooltip></> },
    {
      title: '已完结假设盈利率',
      key: 'history',
      width: 155,
      render: (_: any, r: any) => (
        <Tooltip title="截至行情日，同队、同策略版本、同规则的候选按原策略假设退出。扣费后净收益为正的笔数除以全部已完结笔数。历史行同样展示截至行情日的汇总。">
          <div>
            <strong>{r.ruleHistory.winPct === null ? '暂无完结' : `${format(r.ruleHistory.winPct, 1)}%`}</strong>
            <div className="ai-sub">已完结 {r.ruleHistory.completed} 笔</div>
            <div className="ai-sub">截至 {data.meta.asOf}</div>
          </div>
        </Tooltip>
      ),
    },
  ];
  const sharedColumns: any[] = [
    { title: '股票 / 最近选股日', key: 'stock', fixed: 'left', width: 150, render: (_: any, r: any) => <><strong>{r.name}</strong><div className="ai-sub">{r.symbol}</div><div className="ai-latest-date">{selectionValue(r.latestDate)}</div></> },
    { title: 'Industry', dataIndex: 'industry', width: 90 },
    {
      title: '选股来源对照', key: 'shared', width: 230,
      render: (_: any, stock: any) => <>
        <SourceBadges stock={stock} />
        <div className="ai-sub">
          {stock.teamCount} 队曾选{stock.sharedDates.length > 0 && ` · 同日入选 ${stock.sharedDates.length} 日`}
        </div>
      </>,
    },
    ...(data?.teams || []).map((team: any) => ({ title: team.label, key: team.id, width: 210, render: (_: any, stock: any) => {
      const member = stock.members.find((m: any) => m.id === team.id), r = member?.latest;
      return r ? <><strong>{selectionValue(r.decisionDate)} · ¥{format(r.decisionPrice)}</strong><div className="ai-sub">{selectionValue(r.ruleId)} · {member.candidates.length}次选择</div><OutcomeCell result={r[evalMode]} /></> : <span className="ai-sub">当前列表范围内未选</span>;
    } })),
  ];
  const rankingColumns = (actual: boolean): any[] => [
    { title: '排名', dataIndex: 'rank', width: 65, render: (v: number | null) => v === null ? '—' : <strong>#{v}</strong> },
    { title: '团队', dataIndex: 'label', width: 170 },
    { title: actual ? '期间净收益率' : '已完结平均净收益', dataIndex: actual ? 'returnPct' : 'avgNetReturnPct', width: 180, render: (v: any) => <ReturnValue value={v} /> },
    ...(actual ? [
      { title: '期间盈亏', dataIndex: 'pnl', render: (v: any) => v === null ? '—' : `¥${format(v)}` },
      { title: '实际买入 / 卖出', key: 'trades', render: (_: any, r: any) => `${r.buyCount} / ${r.sellCount}` },
      { title: '实际平仓胜率', dataIndex: 'winPct', render: (v: any) => v === null ? '暂无平仓' : `${format(v, 1)}%` },
      { title: '对齐账本日期', dataIndex: 'latestDate' },
    ] : [
      { title: '已入场平均表现（含浮动）', dataIndex: 'avgEvaluatedReturnPct', render: (v: any) => <ReturnValue value={v} /> },
      { title: '候选 / 股票 / 完结', key: 'counts', render: (_: any, r: any) => `${r.candidates} / ${r.uniqueStocks} / ${r.completed}` },
      { title: '入场数', dataIndex: 'entered' },
      { title: 'TP / SL / H退出', key: 'outcomes', render: (_: any, r: any) => `${r.tp} / ${r.sl} / ${r.time}` },
      { title: '已完结假设盈利率', dataIndex: 'winPct', render: (v: any) => v === null ? '暂无完结' : `${format(v, 1)}%` },
      { title: '跟踪中 / 完结率', key: 'maturity', render: (_: any, r: any) => `${r.open} / ${r.maturityPct === null ? '—' : `${format(r.maturityPct, 1)}%`}` },
      { title: '未成交 / 缺失 / 待入场', key: 'missing', render: (_: any, r: any) => `${r.expired} / ${r.missing} / ${r.pending}` },
      { title: '平均持有交易日', dataIndex: 'avgHoldDays', render: (v: any) => format(v, 1) },
    ]),
  ];
  return <ConfigProvider getPopupContainer={trigger => trigger?.closest('.ai-competition') as HTMLElement || document.body}><div className="ai-competition">
    <div className="ai-heading"><div><div className="ai-eyebrow">THREE TEAM PAPER COMPETITION</div><h1><TrophyOutlined /> AI 团队模拟竞赛</h1><p>统一查看候选、跟踪结果与实际操盘表现</p></div><Button icon={<ReloadOutlined />} loading={loading} onClick={() => setRefresh(v => v + 1)}>刷新数据</Button></div>
    {loading && data && <Alert type="info" message="正在刷新，暂时展示上一次完成的结果。" style={{ marginBottom: 12 }} />}
    {error && <Alert type="error" showIcon message={error} description={data ? '保留上次结果供查看，当前数据尚未刷新成功。' : '请稍后刷新。'} style={{ marginBottom: 16 }} />}
    <div className="ai-toolbar"><Space wrap>
      <Radio.Group value={scope} onChange={e => { setScope(e.target.value); setPeriod(e.target.value === 'research' ? 'all' : 'month'); setPeriodDate(''); setListScope(e.target.value === 'research' ? 'all' : 'active'); }}><Radio.Button value="competition">正式竞赛期</Radio.Button><Radio.Button value="research">开赛前历史研究</Radio.Button></Radio.Group>
      <span className="ai-sub">列表时效</span><Select value={days} onChange={setDays} style={{ width: 210 }}><Select.Option value={0}>数据建议：{data?.meta.policy.defaultDays || '分析中'}天</Select.Option><Select.Option value={90}>近90天</Select.Option><Select.Option value={180}>近半年（180天）</Select.Option><Select.Option value={365}>近一年（365天）</Select.Option></Select>
      <Tag>行情截止 {data?.meta.asOf || '—'}</Tag>
    </Space></div>
    {loading && !data ? <div className="ai-loading"><Spin size="large" tip="读取三队账本并评估候选…" /></div> : data && <>
      <div className="ai-team-summary">{data.teams.map((team: any, index: number) => <Card key={team.id} className={`ai-team-card ai-team-${index}`}><div className="ai-sub">{team.label}</div><div className="ai-big">{team.allCount}<span>已记录候选</span></div><div className="ai-sub">账本截至 {team.latestDate} · 归档 {team.hiddenOlder}条</div></Card>)}</div>
      {data.meta.scope === 'competition' && <DailyDecisions data={data} />}
      <section className="ai-section"><div className="ai-section-title"><span className="ai-number">01</span><div><h2>候选股票跟踪</h2><p>候选计划、假设结果与实际操作分别展示。列表时效不影响历史统计。</p></div></div>
        <div className="ai-consensus-summary"><span>当前列表范围：</span>{[3, 2, 1].map(count => <Button key={count} type={sharedFilter === String(count) ? 'primary' : 'default'} onClick={() => setSharedFilter(sharedFilter === String(count) ? 'all' : String(count))}>{count === 1 ? '仅1队' : `${count}队曾选`} {shared.filter(stock => stock.teamCount === count).length}只</Button>)}</div>
        <Space wrap className="ai-filters"><Input.Search aria-label="搜索候选股票" placeholder="代码、名称、行业、策略" value={search} onChange={e => setSearch(e.target.value)} style={{ width: 260 }} allowClear />
          <Select aria-label="列表范围" value={listScope} onChange={setListScope} style={{ width: 185 }}><Select.Option value="active">有效期内候选</Select.Option><Select.Option value="archive">归档候选</Select.Option><Select.Option value="all">全部历史候选</Select.Option></Select>
          <Select aria-label="结果筛选口径" value={evalMode} onChange={setEvalMode} style={{ width: 205 }}><Select.Option value="own">按原策略假设筛选</Select.Option><Select.Option value="benchmark">按共同基准筛选</Select.Option></Select>
          <Select aria-label="结果状态" value={outcomeFilter} onChange={setOutcomeFilter} style={{ width: 175 }}><Select.Option value="all">全部结果</Select.Option><Select.Option value="completed">已完结</Select.Option><Select.Option value="open">跟踪 / 待入场</Select.Option><Select.Option value="TP">止盈 TP</Select.Option><Select.Option value="SL">止损 SL</Select.Option><Select.Option value="EXPIRED_UNFILLED">限价未成交</Select.Option></Select>
          <Select aria-label="按入选团队数筛选" value={sharedFilter} onChange={setSharedFilter} style={{ width: 190 }}><Select.Option value="all">全部团队选择</Select.Option><Select.Option value="shared">至少2队曾选</Select.Option><Select.Option value="3">3队曾选</Select.Option><Select.Option value="2">恰好2队曾选</Select.Option><Select.Option value="1">仅1队选择</Select.Option></Select>
        </Space>
        <p className="ai-note">Codex 与 Kimi 的 Q_CHIP、Q_CGAP 共用质量选股框架，facai 使用 CHIP / DMI 筛选。入选团队数按当前列表范围内的股票统计，同日入选按选股日核对。展开可查看各队的每次选股记录。</p>
        <Tabs defaultActiveKey="shared"><Tabs.TabPane key="shared" tab={`选股来源对照 (${sharedRows.length})`}>
          {data.teams.some((team: any) => team.warnings.length) && <Alert type="info" showIcon message="旧历史来自已记录流水，部分门控前候选缺失；来源对照基于已记录候选。" style={{ marginBottom: 12 }} />}
          <Table rowKey="symbol" size="small" loading={loading} columns={sharedColumns} dataSource={sharedRows} scroll={{ x: 1140 }} pagination={{ defaultPageSize: 15, showSizeChanger: true, pageSizeOptions: ['15', '30', '60'], showTotal: n => `共${n}只股票` }} locale={{ emptyText: <Empty description="当前范围暂无候选" /> }} expandable={{ columnWidth: 34, expandedRowRender: (stock: any) => <div className="ai-detail">
            {stock.members.map((member: any) => (
              <div key={member.id} className="ai-consensus-member">
                <strong>{member.label}</strong>
                {member.candidates.map((r: any) => (
                  <div key={r.id}>
                    <p><SelectionFacts candidate={r} /> · ¥{format(r.decisionPrice)} · {labels[r[evalMode].status] || r[evalMode].status} <ReturnValue value={r[evalMode].netReturnPct ?? r[evalMode].markReturnPct} /></p>
                    <MatureHistoryDetail history={r.matureHistory} />
                  </div>
                ))}
              </div>
            ))}
            <p><strong>同日入选：</strong>{stock.sharedDates.length ? stock.sharedDates.map((d: any) => `${d.date}（${d.teams.join(' / ')}）`).join('；') : '当前范围内没有两个团队在同一天选择'}</p>
          </div> }} />
        </Tabs.TabPane>{filtered.map((team: any) => <Tabs.TabPane key={team.id} tab={`${team.label} (${team.rows.length})`}>
          {team.warnings.map((warning: string) => <Alert key={warning} type="info" showIcon message={warning} style={{ marginBottom: 10 }} />)}
          <Table rowKey="id" size="small" loading={loading} columns={columns} dataSource={team.rows} scroll={{ x: 2090 }} pagination={{ defaultPageSize: 15, showSizeChanger: true, pageSizeOptions: ['15', '30', '60'], showTotal: n => `共${n}条候选` }} locale={{ emptyText: <Empty description="当前范围暂无候选" /> }} expandable={{ expandedRowRender: (r: any) => <div className="ai-detail">
            <p><strong>其他团队选择：</strong>{sharedMap.get(r.symbol)?.members.map((m: any) => `${m.label}：${m.candidates.map((c: any) => c.decisionDate).filter((d: string, i: number, a: string[]) => a.indexOf(d) === i).join('、')}`).join('；')}</p>
            <p><SelectionFacts candidate={r} /></p>
            <MatureHistoryDetail history={r.matureHistory} />
            <p><strong>策略版本：</strong>{r.strategyVersion} · <strong>执行模型：</strong>{r.executionModel} · <strong>选股依据：</strong>{selectionValue(r.selectionReason)}</p>
            <p><strong>原策略假设：</strong>{r.own.reason}；入场 {r.own.entryDate || '—'} @ ¥{format(r.own.entryPrice)}，退出 {r.own.exitDate || '—'} @ ¥{format(r.own.exitPrice)}，历时 {r.own.calendarDays ?? '—'}自然日。</p>
            <p><strong>共同基准：</strong>{r.benchmark.reason}；入场 {r.benchmark.entryDate || '—'} @ ¥{format(r.benchmark.entryPrice)}，退出 {r.benchmark.exitDate || '—'} @ ¥{format(r.benchmark.exitPrice)}。</p>
            <p><strong>数据来源：</strong>{r.captureScope} · 捕获时间 {r.capturedAt || '旧账本未记录'} · 选股距今 {r.ageDays}天 · 行业 {r.industryScope}。<strong>原始未执行原因：</strong>{r.reason}</p>
            {r.factors && <p><strong>冻结选股因子：</strong>T_max={r.factors.t_max || '—'} · T_avg={r.factors.t_avg || '—'} · C_gap={r.factors.c_gap || '—'} · 紧凑筹码={r.factors.compact_chip} · 家族历史N={r.factors.family_history_n} · 原始优先级={r.rank || '未知'}</p>}
          </div> }} />
        </Tabs.TabPane>)}</Tabs>
      </section>
      <section className="ai-section"><div className="ai-section-title"><span className="ai-number">02</span><div><h2>收益与选股效率排名</h2><p>实际账户按期间权益变化；候选按选股日期分组，结果跟踪至 {data.meta.asOf}。</p></div></div>
        <Space wrap className="ai-filters"><Radio.Group value={period} onChange={e => changePeriod(e.target.value)}><Radio.Button value="day">日</Radio.Button><Radio.Button value="month">月</Radio.Button><Radio.Button value="quarter">季</Radio.Button><Radio.Button value="year">年</Radio.Button><Radio.Button value="all">全部</Radio.Button></Radio.Group>
          {period !== 'all' && <Space><label htmlFor="ai-ranking-period">{periodLabels[period]}</label>{period === 'day' ? <input id="ai-ranking-period" aria-label="统计归属日期" type="date" value={selectionDate} min={selectionStart || undefined} max={selectionEnd} onChange={e => setPeriodDate(e.target.value)} /> : <DatePicker
            key={period} id="ai-ranking-period" picker={period as 'month' | 'quarter' | 'year'} locale={periodPickerLocale} format={periodFormats[period]} value={moment(selectionDate, 'YYYY-MM-DD')}
            allowClear={false} inputReadOnly style={{ width: period === 'quarter' ? 220 : period === 'year' ? 160 : 190 }}
            disabledDate={date => date.clone().startOf(period as 'month' | 'quarter' | 'year').format('YYYY-MM-DD') > selectionEnd || !!selectionStart && date.clone().endOf(period as 'month' | 'quarter' | 'year').format('YYYY-MM-DD') < selectionStart}
            onChange={date => { if (date) setPeriodDate(date.clone().startOf(period as 'month' | 'quarter' | 'year').format('YYYY-MM-DD')); }}
          />}</Space>}
          <Tag>{data.meta.cohortStart === '1900-01-01' ? '早期历史' : data.meta.cohortStart} ～ {data.meta.cohortEnd}</Tag>
        </Space>
        <Tabs defaultActiveKey="actual"><Tabs.TabPane key="actual" tab="实际操盘 · 账户净收益">
          {data.meta.scope === 'research' ? <Alert type="info" message="开赛前记录属于历史研究，不进入正式账户排名。" /> : <><p className="ai-note">三队统一对齐至 {data.meta.commonAccountDate}；平仓胜率仅统计实际卖出。空仓期间收益为0，同收益并列。</p><Table size="small" rowKey="id" pagination={false} dataSource={data.rankings.actual} columns={rankingColumns(true)} scroll={{ x: 960 }} /></>}
        </Tabs.TabPane><Tabs.TabPane key="own" tab="候选 · 原策略假设"><p className="ai-note">{data.meta.ownBasis} {data.meta.rankingBasis}</p><Table size="small" rowKey="id" pagination={false} dataSource={data.rankings.own} columns={rankingColumns(false)} scroll={{ x: 1260 }} /></Tabs.TabPane>
          <Tabs.TabPane key="benchmark" tab="候选 · 共同基准"><p className="ai-note">选股后下一市场交易日真实开盘买入，TP15% / SL8% / H60个股交易日，T+1可卖；开盘跳空先处理，同日双触及按SL优先。{data.meta.rankingBasis}</p><Table size="small" rowKey="id" pagination={false} dataSource={data.rankings.benchmark} columns={rankingColumns(false)} scroll={{ x: 1260 }} /></Tabs.TabPane></Tabs>
      </section>
      <Collapse ghost><Collapse.Panel key="sources" header="查看候选数据来源与升级约束"><p>候选文件由后端服务器读取，浏览器电脑无需存放候选数据。部署后端时必须提供团队数据目录和现有行情数据库；数据目录通过 AI_SIMULATION_ROOT 配置。</p><p>页面读取各队 state/condition_orders.csv，并用 condition_orders_user_view.csv、portfolio_state.json、equity_curve.csv、trades.csv 对账；存在完整快照时合并 07_data_exports/selection_candidates.csv 和每日覆盖表。行业及价格由行情数据库补充。</p><p>读取协议 v{data.meta.dataContractVersion || '1'}：允许新增列及调整列顺序，必需字段不能删除或改名；快照格式升级须先接入适配器并通过兼容测试。策略版本独立保存，未知执行模型明确显示“模型待接入”。缺文件或格式不兼容会报错，保留上次结果并提示未更新，不伪装为零候选。</p></Collapse.Panel><Collapse.Panel key="method" header="查看统计口径与列表时效依据"><p>{data.meta.feeBasis}</p><p>{data.meta.provenance}</p><p>推荐默认展示 {data.meta.policy.defaultDays}天：{data.meta.policy.explanation}</p><p>原策略 H 采用各队冻结时钟：Codex/Kimi 在H到期后的下一有效行情日收盘退出，Deepseek 在H到期当日收盘退出。共同基准在H60到期当日收盘退出。</p><p>历史重建来自当前源，不能作为当时已留存的证据；候选假设盈利率为截至行情日的事后汇总。净收益为正的笔数计为盈利，未完结、未成交和缺失记录不计入分母。</p></Collapse.Panel></Collapse>
    </>}
  </div></ConfigProvider>;
}
