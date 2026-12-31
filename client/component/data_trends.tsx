import CalScenarioPanel from './CalScenarioPanel';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Button, DatePicker, Select, Space, Card, Row, Col, Spin, message, Statistic, Divider, Tag, Alert } from 'antd';
import { FireOutlined, LineChartOutlined, ReloadOutlined, RobotOutlined } from '@ant-design/icons';
import ReactEcharts from 'echarts-for-react';
import moment from 'moment';
import MarketPessimismPanel from './MarketPessimismPanel';
import LocalMarketRegimePanel, { useLocalMarketRegime } from './LocalMarketRegimePanel';
import {
  MTrendInteraction, MTrendDateAxis, MTrendDateGuide, getMTrendTicks, onMTrendDateKey,
  M_TREND_PLOT_INSETS, M_TREND_PLOT_TOP, getMTrendPlotBottom,
} from './MTrendInteraction';
import {
  TrendData, MTempItem, MarketAnomalyResponse, getSharedTrendDates, alignMTrendRows,
  getMVolMed, getMVolMetric, getMMetricLabel, getMSampleState, getMUnavailableText,
  buildMMetricSegments, getMarketAnomalyStatus, getUDTrendSummary, fetchTrendSource,
  M_TREND_GRID, MTrendRange, decodeMTrendZoom, getMTrendRangeIndices, revealMTrendDate,
} from './data_trends_semantics';

interface AllTrendsData {
  '400s_up': TrendData[];
  '400s_down': TrendData[];
  '100w_up': TrendData[];
  '100w_down': TrendData[];
}

interface AiFocusData {
  datestr: string;
  symbol_count: number;
}

interface HotAlphaSectorItem {
  datestr?: string;
  daily_rank?: number;
  sector_type: string;
  sector_code: string;
  sector_name: string;
  emerging_score: number;
  hot_score: number;
  sector_rank: number;
  alert20: number;
  alert60: number;
  feature_hits?: number;
  ha_hits?: number;
  primary_ha_hits?: number;
  low_sample_hits?: number;
  weak_history_hits?: number;
  med_conf_hits?: number;
  high_conf_hits?: number;
  weak_relevance_hits?: number;
  max_history_sample_n?: number | null;
}

interface HotAlphaStageItem {
  stage_key: string;
  start_date: string | null;
  end_date: string | null;
  sectors: Array<{
    sector_type: string;
    sector_code: string;
    sector_name: string;
    peak_emerging_score: number;
    avg_emerging_score: number;
    peak_hot_score: number;
    best_rank: number;
    avg_rank: number;
    max_alert20: number;
    active_days: number;
    feature_hits?: number;
    primary_ha_hits?: number;
    low_sample_hits?: number;
    weak_history_hits?: number;
    med_conf_hits?: number;
    high_conf_hits?: number;
    weak_relevance_hits?: number;
    max_history_sample_n?: number | null;
  }>;
}

interface HotAlphaSectorTrendData {
  latestDate: string | null;
  startDate?: string | null;
  mode?: string;
  latest: HotAlphaSectorItem[];
  trends: HotAlphaSectorItem[];
  stages?: HotAlphaStageItem[];
}

const M_TREND_PRESETS = [30, 60, 120];
const M_TREND_DEFAULT_PRESET = '18m';

const getMTrendPresetViewport = (dates: string[], preset: string) => {
  const end = Math.max(0, dates.length - 1);
  if (!dates.length || preset === 'all') return { start: 0, end };
  if (preset.endsWith('m')) {
    const from = moment(dates[end], 'YYYY-MM-DD', true).subtract(Number(preset.slice(0, -1)), 'months').format('YYYY-MM-DD');
    return { start: Math.max(0, dates.findIndex(date => date >= from)), end };
  }
  return { start: Math.max(0, end - Number(preset) + 1), end };
};

type FilterDay = {
  date: string; error?: string; state: 'strong' | 'normal' | 'weak';
  low: number; high: number; change: number; percentile: number; drop: number; worstDate: string | null;
  rules: {then: string; revised: string}[];
};
const envStates = {
  strong: ['极端强势', '#bf4548'], normal: ['常态', '#8ca9ca'],
  weak: ['极端弱势', '#248269'], unknown: ['缺数', '#e0e5eb'],
};
function FilterEnvironment({date, dates, ticks, select, refreshing}: {
  date: string; dates: string[]; ticks: ReturnType<typeof getMTrendTicks>; select: (d: string) => void; refreshing: boolean;
}) {
  const [history, setHistory] = useState<Map<string, FilterDay>>();
  const loaded = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (refreshing) return;
    const controller = new AbortController();
    setFailed(false);
    setHistory(undefined);
    fetch('/api/alarm_filter_environment' + (loaded.current ? '?refresh=1' : ''), {signal: controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error();
        const body: {rows: FilterDay[]} = await response.json();
        if (controller.signal.aborted) return;
        loaded.current = true;
        setHistory(new Map(body.rows.map(row => [row.date, row])));
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [refreshing]);
  const item = history?.get(date);
  const pct = (x: number) => x.toFixed(2) + '%';
  return <section className="filter-env" data-testid="filter-env">
    <div className="filter-env-head">
      <strong className="trend-sub">报警过滤环境</strong><b>{date}</b>
      {item?.state && !refreshing && <Tag color={envStates[item.state][1]}>{envStates[item.state][0]}</Tag>}
      <span>{Object.values(envStates).map(([label, color]) => <span key={label}><i style={{background: color}}/>{label}</span>)}</span>
    </div>
    {refreshing || (!history && !failed) ? <Spin size="small"/> : failed ? '加载失败，请点击刷新温度重试' : <>
      <div className="m-trend-date-lane" data-m-date-area role="group" aria-label="报警过滤环境逐日状态"
        style={{...M_TREND_PLOT_INSETS, display: 'flex', height: 15}}>
        {dates.map((d, i) => {
          const v = history?.get(d);
          const [label, color] = envStates[v?.state || 'unknown'];
          const text = d + ' · ' + (v?.state ? label + ' · 近5日 ' + pct(v.change) : v?.error || '无收盘数据');
          return <button className="m-trend-anomaly-day" type="button" key={d} data-date={d} title={text} aria-label={text}
            aria-pressed={d === date} tabIndex={d === date ? 0 : -1} style={{background: color}}
            onClick={() => select(d)} onKeyDown={e => onMTrendDateKey(e, dates, i, select)}/>;
        })}
        <MTrendDateGuide/>
      </div>
      <MTrendDateAxis ticks={ticks}/>
      {!item?.state ? <p>{item?.error || '无当日收盘数据'} · 两池过滤状态未知</p> : <>
        <div className="filter-env-stats">
          {[['近5日复合涨跌',pct(item.change)],['市场分位',pct(item.percentile)],['极弱线 P10',pct(item.low)],
            ['极强线 P90',pct(item.high)],['近5日最大单日跌幅',pct(item.drop)]].map(([label,value],i) =>
            <div key={label}>{label}<b>{value}</b>{i === 4 && item.worstDate && <small>{item.worstDate}</small>}</div>)}
        </div>
        <div className="filter-env-gates">
          {item.rules.map((rule,i) => <div key={i}>
            <b>Record{i+1}</b> {i ? '窄幅波动＋弱反弹' : '低 Beta＋低换手波动'}
            <Tag color={rule.then === '启用' ? 'blue' : 'default'}>{rule.then}</Tag>
            {rule.then !== rule.revised && <small>按 2027-01-01 版回看 · {rule.revised}</small>}
          </div>)}
        </div>
        <div>按选中日规则回算市场开关。启用后仍需至少 6 只有效候选，实际剔除以脚本记录为准。</div>
        <details><summary>分位与保护条件</summary>
          有效成交股票日涨跌幅等权平均。市场分位为此前 252 个五日复合收益中不高于当期的比例。
          低于 P10 为极弱，高于 P90 为极强，等于边界按常态。分界线用未舍入值判断。
          两池自 2026-12-28 起常态启用，极强保护。2027-01-01 起极弱也启用，Record1 在含当日的近 5 个交易日内有单日等权跌幅达到 5% 时仍保护。
        </details>
      </>}
    </>}
  </section>;
}

type PoolCounts = {
  book:string; verified:boolean; total:number; used:number; before:number; now:number;
  lossBefore:number; loss:number; up:number; down:number; repeat:number; lows:number; lowKnown:number;
};
type HealthDay = {date:string; start:string; base:string; pools:PoolCounts[]};

function PoolHealth({date,dates,ticks,select,refreshing}:{
  date:string; dates:string[]; ticks:ReturnType<typeof getMTrendTicks>; select:(date:string)=>void; refreshing:boolean;
}) {
  const [open,setOpen]=useState(false);
  const [history,setHistory]=useState<Map<string,HealthDay>>();
  const [failed,setFailed]=useState(false);
  const start=dates[0], end=dates[dates.length-1];
  useEffect(()=>{
    if (!open || refreshing) return;
    setHistory(undefined);
    setFailed(false);
    const controller=new AbortController();
    const signal=controller.signal;
    const timer=setTimeout(async()=>{
      try {
        const resp=await fetch('/api/pool_health?'+new URLSearchParams({start,date:end}),{signal});
        const body=await resp.json();
        if(!resp.ok || !Array.isArray(body.rows)) throw new Error();
        if(!signal.aborted) setHistory(new Map(body.rows.map((row:HealthDay)=>[row.date,row])));
      } catch { if(!signal.aborted) setFailed(true); }
    },200);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[open,start,end,refreshing]);
  const data=history?.get(date);
  const pct=(n:number,total:number)=>total?(n*100/total).toFixed(1)+'%':'未知';
  const pair=(a:number,b:number,n:number,positive:boolean)=><span style={{color:a===b?'#475569':(b>a)===positive?'#bd2828':'#167051'}}>{pct(a,n)} → {pct(b,n)}</span>;
  return <details data-testid="pool-health" className="health-history" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary><strong className="trend-sub">报警池历史健康度</strong>　{date} · {open?'收起':'展开查看逐日趋势与明细'}</summary>
    {open && (failed ? <div>健康度暂不可用，请收起后重试</div> : !history || refreshing ? <Spin size="small"/> : <>
      <div className="health-key">每日取此前 20 至 5 个交易日的报警，逐日滚动。颜色越深占比越高　<i/> 浮盈　<i/> 亏损 ≥5%　<i/> 日计数未核齐或无可核样本</div>
      {['Record1','Record2'].map((book,k)=><div key={book}>
        <b>{book}</b>
        {(['now','loss'] as const).map(metric=>{
          const name=metric==='now'?'浮盈':'亏≥5%';
          return <div key={metric} className="m-trend-date-lane health-strip" style={M_TREND_PLOT_INSETS}
            data-m-date-area role="group" aria-label={book+' '+name}>
            <span>{name}</span>
            {dates.map((d,i)=>{
              const pool=history.get(d)?.pools[k];
              const value=pool?.verified && pool.used ? pool[metric]/pool.used : null;
              const label=d+' · '+book+' '+name+' '+(value===null?'未核齐或无样本':pct(pool![metric],pool!.used)+'（'+pool![metric]+'/'+pool!.used+'）');
              return <button key={d} type="button" className="m-trend-anomaly-day" data-date={d}
                title={label} aria-label={label} aria-pressed={d===date} tabIndex={d===date?0:-1}
                onClick={()=>select(d)} onKeyDown={e=>onMTrendDateKey(e,dates,i,select)}
                style={{background:value===null?'#dae2eb':`rgba(${metric==='now'?'194,43,47':'12,118,90'},${.08+.92*value})`}}/>;
            })}
            <MTrendDateGuide/>
          </div>;
        })}
      </div>)}
      <MTrendDateAxis ticks={ticks}/>
      {!data ? <div>当日行情或历史交易日不足</div> : <>
      <p style={{margin:'6px 0'}}>报警区间 {data.start} 至 {data.base}，每股取最后一次报警。对比 {data.base} → {date}，按报警日收盘计算浮盈，未扣费。</p>
      <div style={{overflowX:'auto'}}><table className="pool-health-table">
        <thead><tr>{['报警池','可核 / 去重','浮盈占比','亏损 ≥5%','转入 / 转出浮盈','重复创新低'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{data.pools.map(v=><tr key={v.book}>
          <td><b>{v.book==='record1'?'Record1':'Record2'}</b> · {v.verified?'日计数相符':'仅留存样本，覆盖未核齐'}</td>
          {!v.used?<td colSpan={5}>{v.verified&&!v.total?'无报警':'无可核样本，可能已归档或缺价'}</td>:<>
          <td>{v.used} / {v.total}</td><td>{pair(v.before,v.now,v.used,true)}</td><td>{pair(v.lossBefore,v.loss,v.used,false)}</td>
          <td>+{v.up} / −{v.down} 只</td><td>{v.lows?pct(v.repeat,v.lows)+' ('+v.repeat+'/'+v.lows+')':'无可比基数'} · 可核 {v.lowKnown}</td></>}
        </tr>)}</tbody>
      </table></div>
      <small>留存报警与收盘价回算，非当时封存或策略准入。缺价剔除。重复创新低为前 5 日曾创 20 日收盘新低、随后 5 日再创新低的比例。表中红为改善，绿为恶化。</small>
      </>}
    </>)}
  </details>;
}

const SimpleAlarmTrend: React.FC = () => {
  const hotAlphaDefaultStartMonth = '2025-03';
  const [days, setDays] = useState<number>(120);
  const [daysTill, setDaysTill] = useState<string>(moment().format('YYYY-MM-DD'));
  const [loading, setLoading] = useState<boolean>(false);
  const [trendData, setTrendData] = useState<AllTrendsData | null>(null);
  
  // AI Focus Stocks 数据状态
  const [aiFocusData, setAiFocusData] = useState<AiFocusData[]>([]);
  const [aiFocusLoading, setAiFocusLoading] = useState<boolean>(false);

  // Hot Alpha 热点板块趋势
  const [hotAlphaData, setHotAlphaData] = useState<HotAlphaSectorTrendData | null>(null);
  const [hotAlphaLoading, setHotAlphaLoading] = useState<boolean>(false);
  const [hotAlphaStartMonth, setHotAlphaStartMonth] = useState<string>(hotAlphaDefaultStartMonth);
  const [hotAlphaEndMonth, setHotAlphaEndMonth] = useState<string>(moment().format('YYYY-MM'));
  const [hotAlphaTop, setHotAlphaTop] = useState<number>(5);
  const [hotAlphaMode, setHotAlphaMode] = useState<string>('stage');

  // 报警池M与独立全市场状态
  const [mTempR1, setMTempR1] = useState<MTempItem[]>([]);
  const [mTempR2, setMTempR2] = useState<MTempItem[]>([]);
  const [marketAnomaly, setMarketAnomaly] = useState<MarketAnomalyResponse | null>(null);
  const [mView, setMView] = useState<string | MTrendRange>(M_TREND_DEFAULT_PRESET);
  const [mSelectedDate, setMSelectedDate] = useState<string>();
  const [mPlotWidth, setMPlotWidth] = useState(0);
  const mPlot = useRef<HTMLDivElement>(null);
  const localMarketRegime = useLocalMarketRegime();
  const [mTempLoading, setMTempLoading] = useState<boolean>(false);
  const [mDataErrors, setMDataErrors] = useState<{ record1: string | null; record2: string | null; market: string | null }>({ record1: null, record2: null, market: null });

  // 天数选项
  const daysOptions = [
    { value: 30, label: '30天' },
    { value: 60, label: '60天' },
    { value: 90, label: '90天' },
    { value: 120, label: '120天' },
    { value: 150, label: '150天' },
    { value: 180, label: '180天' },
    { value: 360, label: '360天' }
  ];

  const hotAlphaTopOptions = [
    { value: 3, label: 'Top3' },
    { value: 5, label: 'Top5' },
    { value: 8, label: 'Top8' },
    { value: 10, label: 'Top10' },
  ];

  const hotAlphaModeOptions = [
    { value: 'stage', label: '阶段热点' },
    { value: 'daily_top3', label: '每日Top3' },
    { value: 'watchlist', label: '区间热点' },
    { value: 'peak', label: '区间峰值' },
    { value: 'latest', label: '结束日Top' },
  ];

  const shiftHotAlphaWindow = (months: number) => {
    setHotAlphaStartMonth(moment(hotAlphaStartMonth, 'YYYY-MM').add(months, 'months').format('YYYY-MM'));
    setHotAlphaEndMonth(moment(hotAlphaEndMonth, 'YYYY-MM').add(months, 'months').format('YYYY-MM'));
  };

  const setHotAlphaWindowEnd = (month: moment.Moment | null) => {
    const end = month || moment();
    const endMonth = end.format('YYYY-MM');
    setHotAlphaEndMonth(endMonth);
    if (moment(hotAlphaStartMonth, 'YYYY-MM').isAfter(end, 'month')) {
      setHotAlphaStartMonth(endMonth);
    }
  };

  // 获取趋势数据
  const fetchTrendData = useCallback(async () => {
    if (!days || !daysTill) {
      message.warning('请填写完整参数');
      return;
    }

    setLoading(true);
    try {
      const queryParams = new URLSearchParams({
        days: days.toString(),
        daysTill: daysTill
      }).toString();
      
      const url = `/api/alarm_trends?${queryParams}`;
      console.log('Fetching data from:', url);
      
      const response = await fetch(url);
      const data = await response.json();
      
      console.log('Received data:', data);
      
      if (response.ok && data) {
        setTrendData(data);
        message.success('数据加载成功');
      } else {
        setTrendData(null);
        message.error(data?.error || '数据加载失败');
      }
    } catch (error) {
      setTrendData(null);
      console.error('Failed to fetch trend data:', error);
      message.error('数据加载失败，请检查网络连接');
    } finally {
      setLoading(false);
    }
  }, [days, daysTill]);

  // 独立处理三个来源，失败的来源不继续显示上次成功的数据。
  const fetchMTempData = useCallback(async () => {
    setMTempLoading(true);
    try {
      const [r1, r2, anomaly] = await Promise.all([
        fetchTrendSource<MTempItem[]>('/api/m_trend?record_type=record1', Array.isArray),
        fetchTrendSource<MTempItem[]>('/api/m_trend?record_type=record2', Array.isArray),
        fetchTrendSource<MarketAnomalyResponse>('/api/market_anomaly_trend', data => Array.isArray(data?.rows)),
      ]);
      setMTempR1(r1.data || []);
      setMTempR2(r2.data || []);
      setMarketAnomaly(anomaly.data);
      setMDataErrors({ record1: r1.error, record2: r2.error, market: anomaly.error });
    } finally {
      setMTempLoading(false);
    }
  }, []);

  // 获取 AI Focus Stocks 数据（独立，不需要参数）
  const fetchAiFocusData = useCallback(async () => {
    setAiFocusLoading(true);
    try {
      const response = await fetch('/api/ai_focus_stocks_trend');
      const data = await response.json();
      
      console.log('AI Focus data:', data);
      
      if (response.ok && data) {
        setAiFocusData(data);
      } else {
        console.error('AI Focus data fetch failed:', data);
      }
    } catch (error) {
      console.error('Failed to fetch AI Focus data:', error);
    } finally {
      setAiFocusLoading(false);
    }
  }, []);

  const fetchHotAlphaSectorData = useCallback(async () => {
    if (!hotAlphaStartMonth || !hotAlphaEndMonth) {
      message.warning('请选择 Hot Alpha 起止月份');
      return;
    }
    setHotAlphaLoading(true);
    try {
      const startDate = moment(hotAlphaStartMonth, 'YYYY-MM').startOf('month').format('YYYY-MM-DD');
      const endDate = moment(hotAlphaEndMonth, 'YYYY-MM').endOf('month').format('YYYY-MM-DD');
      const queryParams = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
        top: hotAlphaTop.toString(),
        mode: hotAlphaMode,
      }).toString();
      const response = await fetch(`/api/hot_alpha_sector_trend?${queryParams}`);
      const data = await response.json();
      if (response.ok && data) {
        setHotAlphaData(data);
      } else {
        console.error('Hot Alpha sector trend fetch failed:', data);
      }
    } catch (error) {
      console.error('Failed to fetch Hot Alpha sector trend:', error);
    } finally {
      setHotAlphaLoading(false);
    }
  }, [hotAlphaStartMonth, hotAlphaEndMonth, hotAlphaTop, hotAlphaMode]);

  // 初始加载
  useEffect(() => {
    fetchTrendData();
    fetchAiFocusData();
    fetchMTempData();
    fetchHotAlphaSectorData();
  }, []);
  useEffect(() => {
    setMView(M_TREND_DEFAULT_PRESET);
    setMSelectedDate(undefined);
  }, [daysTill]);
  useEffect(() => {
    const plot = mPlot.current;
    if (!plot) return;
    const observer = new ResizeObserver(([entry]) => setMPlotWidth(entry.contentRect.width));
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  const refreshMainTrends = () => {
    fetchTrendData();
    fetchHotAlphaSectorData();
  };

  const getMTempLabel = (item?: MTempItem) => getMSampleState(item) === 'NO_ALERTS' ? '无样本' : getMSampleState(item) === 'MISSING' ? '缺数据' : item?.m_temp_label || item?.temp_label || '未知';
  const getMAlarmDir = (item?: MTempItem) => getMSampleState(item) === 'NO_ALERTS' ? '无样本' : getMSampleState(item) === 'MISSING' ? '缺数据' : item?.m_alarm_dir || item?.alarm_dir || '未知';

  const displayedMTempR1 = mTempR1.filter(row => row.datestr <= daysTill);
  const displayedMTempR2 = mTempR2.filter(row => row.datestr <= daysTill);
  const sharedMDisplayDates = getSharedTrendDates(displayedMTempR1, displayedMTempR2,
    (marketAnomaly?.rows || []).filter(row => row.datestr <= daysTill),
    (localMarketRegime.payload?.rows || []).filter(row => row.date <= daysTill).map(row => ({ datestr: row.date })));
  const alignedMTempR1 = alignMTrendRows(displayedMTempR1, sharedMDisplayDates);
  const alignedMTempR2 = alignMTrendRows(displayedMTempR2, sharedMDisplayDates);
  const mPreset = typeof mView === 'string' ? mView : 'custom';
  const mViewport = typeof mView === 'string' ? getMTrendPresetViewport(sharedMDisplayDates, mView)
    : getMTrendRangeIndices(sharedMDisplayDates, mView) ?? getMTrendPresetViewport(sharedMDisplayDates, M_TREND_DEFAULT_PRESET);
  const visibleMDisplayDates = sharedMDisplayDates.slice(mViewport.start, mViewport.end + 1);
  const mPinnedDate = mSelectedDate && visibleMDisplayDates.includes(mSelectedDate) ? mSelectedDate : undefined;
  const mActiveDate = mPinnedDate ?? visibleMDisplayDates[visibleMDisplayDates.length - 1];
  const anomalyByDate = new Map((marketAnomaly?.rows || []).map(item => [item.datestr, item]));
  const mDateTicks = getMTrendTicks(visibleMDisplayDates, mPlotWidth);
  const mTickDates = new Set(mDateTicks.map(tick => tick.date));

  const updateMRange = (range: MTrendRange) => setMView(previous =>
    typeof previous !== 'string' && previous.first === range.first && previous.last === range.last ? previous : range);
  const selectMDate = (date: string) => {
    setMSelectedDate(date);
    const range = revealMTrendDate(sharedMDisplayDates, mViewport, date);
    if (range) updateMRange(range);
  };

  const getMTempChartOption = (data: MTempItem[]) => {
    if (!data || data.length === 0) return null;
    const dates = data.map(d => d.datestr);
    const counts = data.map(d => d.alarm_count);
    const values = data.map(getMVolMed);
    const numericValues = values.filter((value): value is number => value !== null);
    const dataCount = dates.length;
    const metricSegments = buildMMetricSegments(data);
    const valueAxisMax = Math.max(80, Math.ceil(Math.max(...numericValues, 0) / 10) * 10);
    const tc: Record<string, string> = { '热':'#e74c3c','热偏弱':'#ee8a7d','温':'#f39c12','冷偏暖':'#3498db','极冷':'#95a5a6' };
    const ranges = getMWindowRanges(data);

    // 构建合并后的 markArea data
    const allMarkData: any[] = [];
    if (ranges.attack.length) ranges.attack.forEach((r: any) => {
      allMarkData.push([{ xAxis: r[0].xAxis, itemStyle: { color: 'rgba(255,77,79,0.09)' } }, { xAxis: r[1].xAxis, itemStyle: { color: 'rgba(255,77,79,0.09)' } }]);
    });
    if (ranges.cautious.length) ranges.cautious.forEach((r: any) => {
      allMarkData.push([{ xAxis: r[0].xAxis, itemStyle: { color: 'rgba(22,119,255,0.07)' } }, { xAxis: r[1].xAxis, itemStyle: { color: 'rgba(22,119,255,0.07)' } }]);
    });
    if (ranges.diverge.length) ranges.diverge.forEach((r: any) => {
      allMarkData.push([{ xAxis: r[0].xAxis, itemStyle: { color: 'rgba(212,107,8,0.08)' } }, { xAxis: r[1].xAxis, itemStyle: { color: 'rgba(212,107,8,0.08)' } }]);
    });
    if (ranges.defend.length) ranges.defend.forEach((r: any) => {
      allMarkData.push([{ xAxis: r[0].xAxis, itemStyle: { color: 'rgba(140,140,140,0.05)' } }, { xAxis: r[1].xAxis, itemStyle: { color: 'rgba(140,140,140,0.05)' } }]);
    });
    const hasMarkData = allMarkData.length > 0;

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const i = params[0]?.dataIndex ?? 0;
          const d = data[i]; if (!d) return '';
          const mVol = getMVolMed(d);
          const hasMSample = mVol !== null;
          const tempLabel = getMTempLabel(d);
          const alarmDir = getMAlarmDir(d);
          const c = tc[tempLabel]||'#666';
          const windowStatus = getMWindowStatus(d);
          const detectorStatus = getWindowDetectorStatus(d);
          const shortStatus = getShortWindowMomentumStatus(d);
          const evidenceLabel = d.window_snapshot_scope === 'POINT_IN_TIME' ? 'PIT不可变正式快照' : d.window_snapshot_scope === 'RECONSTRUCTED' ? '历史研究重构（非PIT/非OOS）' : '正式快照缺失';
          const mSampleText = hasMSample
            ? `报警池M(${getMVolMetric(d)}): <b>${mVol.toFixed(1)}</b><br/><span style="color:${c}">●</span> ${tempLabel} ${alarmDir}`
            : `报警池M: <b>${getMUnavailableText(d)}</b>`;
          return `<b>${d.datestr}</b><br/>${mSampleText}<br/>报警: ${d.alarm_count === null ? '数据缺失' : `${d.alarm_count}条`}<br/>M背景: <b style="color:${windowStatus.color}">${windowStatus.title}</b><br/>窗口事实: <b style="color:${detectorStatus.color}">${detectorStatus.signal}</b> ｜ 策略参考: <b style="color:${detectorStatus.color}">${detectorStatus.actionHint}</b><br/>证据来源: <b>${evidenceLabel}</b><br/>报警池组合状态: <b style="color:${shortStatus.color}">${shortStatus.title}</b><br/><span style="color:#666">${detectorStatus.desc}</span><br/><span style="color:#999">近${d.trail_days || 20}天样本 ${d.trail_signal_n ?? '-'} ｜ 低位 ${fmtPct(d.trail_low_pos_pct)} ｜ 负面 ${fmtPct(d.trail_negative_pct)} ｜ 报扩 ${fmtPct(d.trail_m_expand_pct)}</span><br/><span style="color:#999">近${d.short_days || 5}天样本 ${d.short_signal_n ?? '-'} ｜ 低位 ${fmtPct(d.short_low_pos_pct)} ｜ 负面 ${fmtPct(d.short_negative_pct)} ｜ 报扩 ${fmtPct(d.short_m_expand_pct)}</span>`;
        }
      },
      legend: { data: Array.from(new Set(metricSegments.map(segment => getMMetricLabel(segment.metric)))), top: 0, textStyle: { fontSize: 12 } },
      grid: { top: M_TREND_PLOT_TOP, bottom: getMTrendPlotBottom(dataCount > 50), ...M_TREND_GRID },
      xAxis: { type:'category', boundaryGap: true, data:dates, axisLabel:{fontSize:11,color:'#5c6c7d',interval:(_index: number, date: string) => mTickDates.has(date)}, axisTick:{alignWithLabel:true}, axisLine:{lineStyle:{color:'#e8e8e8'}} },
      yAxis: [
        { type:'value', name:'M（分口径）', nameTextStyle:{fontSize:12,color:'#aaa'}, min:0, max:valueAxisMax, axisTick:{show:false}, axisLine:{show:false}, splitLine:{lineStyle:{type:'dashed',color:'#f0f0f0'}} },
        { type:'value', name:'报警', nameTextStyle:{fontSize:12,color:'#aaa'}, axisTick:{show:false}, axisLine:{show:false}, splitLine:{show:false} }
      ],
      series: [
        { name:'报警数', type:'bar', yAxisIndex:1, data:counts, itemStyle:{color:(params: any) => isMAttackWindow(data[params.dataIndex]) ? 'rgba(255,77,79,0.38)' : 'rgba(24,144,255,0.25)', borderRadius:[3,3,0,0]}, barWidth:'80%', barGap:'0%', z:1, emphasis:{itemStyle:{color:'rgba(24,144,255,0.45)'}} },
        { name:'M背景与阈值', type:'line', yAxisIndex:0, data:[], silent:true,
          markArea: hasMarkData ? {
            silent: true,
            data: allMarkData,
          } : undefined,
          markLine:{silent:true,symbol:'none',lineStyle:{type:'dashed',width:1},
            data:[
              {yAxis:35,label:{formatter:'热 35',position:'start',fontSize:14,color:'#e74c3c'},lineStyle:{color:'#e74c3c'}},
              {yAxis:25,label:{formatter:'温 25',position:'start',fontSize:14,color:'#f39c12'},lineStyle:{color:'#f39c12'}}
            ]
          }
        },
        ...metricSegments.map(segment => ({
          name: getMMetricLabel(segment.metric), type: 'line', yAxisIndex: 0, data: segment.values,
          lineStyle: { color: segment.metric === 'legacy_vol10' ? '#8c8c8c' : '#9b59b6', width: 1.5, type: segment.metric === 'legacy_vol10' ? 'dashed' : 'solid' },
          itemStyle: { color: segment.metric === 'legacy_vol10' ? '#8c8c8c' : '#e74c3c' },
          symbol: 'circle', symbolSize: dataCount > 100 ? 3 : 5, smooth: false, connectNulls: false,
        })),
        { name:'无报警（M无定义）', type:'scatter', yAxisIndex:0,
          data: data.map(d => getMSampleState(d) === 'NO_ALERTS' ? 0 : null),
          symbol:'diamond', symbolSize:dataCount>100?9:12,
          itemStyle:{color:'#8c8c8c',borderColor:'#fff',borderWidth:1}, z:3,
        },
        { name:'历史研究窗口', type:'scatter', yAxisIndex:0,
          data: data.map(d => d.window_snapshot_scope === 'RECONSTRUCTED' && d.window_signal && d.trail_data_complete !== false ? 76 : null),
          symbol:'emptyCircle', symbolSize: dataCount>100?7:9,
          itemStyle:{color:(params: any) => getWindowDetectorStatus(data[params.dataIndex]).color},
          tooltip:{show:false},
          z:4,
        },
        { name:'正式PIT窗口', type:'scatter', yAxisIndex:0,
          data: data.map(d => d.window_snapshot_scope === 'POINT_IN_TIME' && d.window_signal && d.trail_data_complete !== false ? 76 : null),
          symbol:'circle', symbolSize: dataCount>100?8:10,
          itemStyle:{color:(params: any) => getWindowDetectorStatus(data[params.dataIndex]).color, borderColor:'#fff', borderWidth:1},
          tooltip:{show:false},
          z:6,
        }
      ],
      dataZoom: [{
        id: 'm-shared-date-range', type: 'slider', show: dataCount > 50,
        startValue: mViewport.start, endValue: mViewport.end,
        bottom:0,
        height:20,
      }],
    };
  };

  const handleMDataZoom = (event: any) => {
    const payload = event?.batch?.[0] || event || {};
    const range = decodeMTrendZoom(sharedMDisplayDates, payload);
    if (range && (range.first !== visibleMDisplayDates[0] || range.last !== visibleMDisplayDates[visibleMDisplayDates.length - 1])) updateMRange(range);
  };

  const renderMChart = (rows: MTempItem[]) => (
    <div className="m-trend-date-chart" data-m-date-chart>
      <ReactEcharts option={getMTempChartOption(rows)} onEvents={{ datazoom: handleMDataZoom }} style={{ height: 280, width: '100%' }} opts={{ renderer: 'canvas' }} />
      <div className="m-trend-chart-date-area" data-m-date-area
        style={{ ...M_TREND_GRID, top: M_TREND_PLOT_TOP, bottom: getMTrendPlotBottom(rows.length > 50) }}>
        <MTrendDateGuide showDate />
      </div>
    </div>
  );

  const renderMarketAnomalyStrip = () => {
    const activeStatus = getMarketAnomalyStatus(anomalyByDate.get(mActiveDate));
    return (
      <div data-testid="m-anomaly-timeline" style={{ margin: '8px 0 12px' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6, fontSize: 14, color: '#595959' }}>
          <strong className="trend-sub">全市场当日状态（收盘后识别）</strong>
          <span><i style={{ display: 'inline-block', width: 11, height: 7, background: '#cf1322', borderRadius: 2, marginRight: 4 }} />短期偏热</span>
          <span><i style={{ display: 'inline-block', width: 11, height: 7, background: '#389e0d', borderRadius: 2, marginRight: 4 }} />明显偏弱</span>
          <span><i style={{ display: 'inline-block', width: 11, height: 8, background: 'linear-gradient(to bottom,#cf1322 0 50%,#389e0d 50% 100%)', borderRadius: 2, marginRight: 4 }} />同时出现</span>
          {mActiveDate && <span style={{ marginLeft: 'auto' }}>{mActiveDate} · <strong>{activeStatus.title}</strong></span>}
        </div>
        {!!visibleMDisplayDates.length && <><div data-testid="m-anomaly-plot" className="m-trend-date-lane" data-m-date-area
          role="group" aria-label="选择交易日查看全市场当日状态"
          style={{ ...M_TREND_PLOT_INSETS, display: 'flex', height: 10 }}>
          {visibleMDisplayDates.map((date, index) => {
            const item = anomalyByDate.get(date);
            const status = getMarketAnomalyStatus(item);
            const scope = item?.evidence_scope === 'POINT_IN_TIME' ? 'PIT快照' : item?.evidence_scope === 'RECONSTRUCTED' ? '历史重建' : '无数据';
            const label = `${date}｜${status.title}｜${scope}`;
            return <button key={date} type="button" className="m-trend-anomaly-day" data-date={date}
              title={label} aria-label={label} aria-pressed={date === mActiveDate} tabIndex={date === mActiveDate ? 0 : -1}
              onClick={() => selectMDate(date)} onKeyDown={event => onMTrendDateKey(event, visibleMDisplayDates, index, selectMDate)}
              style={{ background: status.background }} />;
          })}
          <MTrendDateGuide />
        </div><MTrendDateAxis ticks={mDateTicks} /></>}
      </div>
    );
  };

  const getMTempStats = (data: MTempItem[]) => {
    if (!data || data.length === 0) return { latest: null, hotDays: 0, attackDays: 0, badDays: 0, neutralDays: 0, goodDays: 0, insufficientDays: 0, pitDays: 0, researchDays: 0, latestLabel: '--', latestDir: '--' };
    const latest = data[data.length - 1];
    const validWindowRows = data.filter(d => d.trail_data_complete !== false);
    return {
      latest: getMVolMed(latest),
      latestMetric: getMVolMetric(latest),
      latestLabel: getMTempLabel(latest),
      latestDir: getMAlarmDir(latest),
      hotDays: data.filter(d => getMTempLabel(d) === '热').length,
      attackDays: data.filter(isMAttackWindow).length,
      badDays: validWindowRows.filter(d => d.window_signal === 'BAD_GUARD').length,
      neutralDays: validWindowRows.filter(d => d.window_signal === 'NEUTRAL_WAIT').length,
      goodDays: validWindowRows.filter(d => d.window_signal === 'GOOD_ALLOW').length,
      insufficientDays: data.length - validWindowRows.length,
      pitDays: validWindowRows.filter(d => d.window_snapshot_scope === 'POINT_IN_TIME').length,
      researchDays: validWindowRows.filter(d => d.window_snapshot_scope === 'RECONSTRUCTED').length,
    };
  };
  const fmtPct = (value?: number | null) => value === null || value === undefined ? '-' : `${Number(value).toFixed(1)}%`;
  const isMAttackWindow = (item?: MTempItem) => getMTempLabel(item) === '热' && getMAlarmDir(item) === '报扩';
  const isMCautiousWindow = (item?: MTempItem) => getMTempLabel(item).startsWith('热') && getMAlarmDir(item) === '报缩';
  const isMDivergeWindow = (item?: MTempItem) => !getMTempLabel(item).startsWith('热') && getMAlarmDir(item) === '报扩';
  const isMDefendWindow = (item?: MTempItem) => {
    if (!item) return false;
    if (getMTempLabel(item).startsWith('热')) return false;
    return getMAlarmDir(item) === '报缩';
  };
  const getMWindowStatus = (item?: MTempItem) => {
    if (!item) return { title: '暂无数据', color: '#8c8c8c', bg: '#fafafa', border: '#d9d9d9', desc: '等待报警池 M 数据加载。' };
    if (getMSampleState(item) === 'MISSING' || getMSampleState(item) === 'MISSING_M') return { title: 'M数据缺失', color: '#8c8c8c', bg: '#fafafa', border: '#d9d9d9', desc: '报警池M数据缺失，不能当作零报警或中性。' };
    if (getMSampleState(item) === 'NO_ALERTS') return { title: '当日无报警', color: '#8c8c8c', bg: '#fafafa', border: '#d9d9d9', desc: '当日报警池为空，M无定义；窗口状态独立展示。' };
    if (isMAttackWindow(item)) return { title: '热度扩散', color: '#cf1322', bg: '#fff1f0', border: '#ffa39e', desc: '报警池 M 较热且报警扩散，仅描述环境，不单独形成买入动作。' };
    if (getMTempLabel(item).startsWith('热') && getMAlarmDir(item) === '报缩') return { title: '热度收缩', color: '#1677ff', bg: '#e6f4ff', border: '#91caff', desc: '报警池仍热，但报警数量相对基线收缩。' };
    if (getMAlarmDir(item) === '报扩') return { title: '非热扩散', color: '#d46b08', bg: '#fff7e6', border: '#ffd591', desc: '报警数量扩散，但报警池 M 未进入热档。' };
    return { title: '非热收缩', color: '#595959', bg: '#fafafa', border: '#d9d9d9', desc: '报警池 M 非热且报警数量相对基线收缩。' };
  };
  const getWindowDetectorStatus = (item?: MTempItem) => {
    if (!item) return { signal: 'NO_DATA', title: '暂无窗口', actionHint: '不可判断', color: '#8c8c8c', bg: '#fafafa', border: '#d9d9d9', desc: '等待窗口识别数据加载。' };
    if (item.trail_data_complete === false || !['GOOD_ALLOW', 'BAD_GUARD', 'NEUTRAL_WAIT'].includes(item.window_signal || '')) return { signal: 'DATA_INSUFFICIENT', title: '数据不足', actionHint: '不可判定', color: '#8c8c8c', bg: '#fafafa', border: '#d9d9d9', desc: item.window_interpretation_desc || `窗口源数据始于 ${item.trail_source_start_date || '-'}，当前不解释为 NEUTRAL_WAIT。` };
    if (item.window_signal === 'BAD_GUARD') return { signal: 'BAD_GUARD', title: item.window_interpretation_title || '风险观察', actionHint: item.window_action_hint || '结合策略判断', color: '#389e0d', bg: '#f6ffed', border: '#b7eb8f', desc: item.window_interpretation_desc || '窗口指标处于高风险区，结合record和短周期确认。' };
    if (item.window_signal === 'GOOD_ALLOW') return { signal: 'GOOD_ALLOW', title: item.window_interpretation_title || '偏强观察', actionHint: item.window_action_hint || '策略独立判断', color: '#cf1322', bg: '#fff1f0', border: '#ffa39e', desc: item.window_interpretation_desc || '窗口指标偏强，仅作为个股策略的环境证据。' };
    return { signal: 'NEUTRAL_WAIT', title: item.window_interpretation_title || '中性分化', actionHint: item.window_action_hint || '策略独立判断', color: '#595959', bg: '#fafafa', border: '#d9d9d9', desc: item.window_interpretation_desc || '中性窗口内部存在修复、稳定和转弱，不解释为统一禁止。' };
  };
  const getShortWindowMomentumStatus = (item?: MTempItem) => {
    if (!item || getWindowDetectorStatus(item).signal === 'DATA_INSUFFICIENT' || !['GOOD_ALLOW', 'BAD_GUARD', 'NEUTRAL_WAIT'].includes(item.short_window_signal || '') || item.short_data_complete === false) return { title: '报警池短窗数据不足', color: '#8c8c8c', desc: '主窗口或短周期历史不完整，不判定组合状态。' };
    const main = item.window_signal;
    const short = item.short_window_signal;
    if (main === 'BAD_GUARD' && short === 'BAD_GUARD') return { title: '短周期仍坏', color: '#389e0d', desc: '近5天仍满足坏窗口，主窗口暂缓有延续性。' };
    if (main === 'BAD_GUARD' && short !== 'BAD_GUARD') return { title: '坏窗口缓和中', color: '#d46b08', desc: '20日仍坏，但近5天已脱离坏窗口，关注后续确认。' };
    if (main === 'NEUTRAL_WAIT' && short === 'GOOD_ALLOW') return { title: '报警池短窗修复中', color: '#cf1322', desc: '报警池20日中性、近5天偏好；仅描述本报警池，不等于大盘即将转强。' };
    if (main === 'NEUTRAL_WAIT' && short === 'BAD_GUARD') return { title: '报警池短窗转弱', color: '#389e0d', desc: '报警池20日中性、近5天偏弱；全市场风险与策略执行条件分别判断。' };
    if (main === 'GOOD_ALLOW' && short === 'GOOD_ALLOW') return { title: '好窗口确认中', color: '#cf1322', desc: '20日和近5天同时偏好。' };
    if (main === 'GOOD_ALLOW' && short !== 'GOOD_ALLOW') return { title: '好窗口降温中', color: '#d46b08', desc: '20日仍好，但近5天未继续确认。' };
    return { title: '短周期中性', color: '#595959', desc: '近5天未触发明确短周期窗口。' };
  };
  const getCrossRecordWindowStatus = (record1: MTempItem[], record2: MTempItem[]) => {
    const record2ByDate = new Map(record2.map(item => [item.datestr, item]));
    const common = [...record1].reverse().map(item => [item, record2ByDate.get(item.datestr)] as const).find(([, right]) => Boolean(right));
    if (!common || !common[1]) return { date: '-', title: '双库数据不足', color: '#8c8c8c', desc: '等待record1和record2同日正式窗口结果。' };
    const [r1, r2] = common;
    if (r1.window_signal === 'DATA_INSUFFICIENT' || r2.window_signal === 'DATA_INSUFFICIENT') return { date: r1.datestr, title: '双库数据不足', color: '#8c8c8c', desc: '同日存在缺失窗口，不形成共振判断。' };
    if (r1.window_signal === 'GOOD_ALLOW' && r2.window_signal === 'GOOD_ALLOW') return { date: r1.datestr, title: 'BOTH_GOOD 偏强共振', color: '#cf1322', desc: '双库同时偏强，历史中期区分度较高；仍需具体策略满足。' };
    if (r1.window_signal === 'BAD_GUARD' && r2.window_signal === 'BAD_GUARD') return { date: r1.datestr, title: 'BOTH_BAD 风险共振', color: '#389e0d', desc: '双库同时进入风险区，历史回撤明显，优先控制风险。' };
    if (r1.window_signal === 'BAD_GUARD') return { date: r1.datestr, title: 'R1_BAD 风险确认', color: '#389e0d', desc: 'record1风险信号具有历史区分度，record2用于观察确认。' };
    if (r2.window_signal === 'BAD_GUARD') return { date: r1.datestr, title: 'R2_BAD 待确认', color: '#d46b08', desc: 'record2单独BAD稳定性不足，不作为独立防守指令。' };
    return { date: r1.datestr, title: '双库未共振', color: '#595959', desc: '结合各自CAL5修复或转弱状态及具体策略判断。' };
  };
  const getMWindowRanges = (data: MTempItem[]) => {
    const attack: any[] = [], cautious: any[] = [], diverge: any[] = [], defend: any[] = [];
    const build = (ranges: any[], checkFn: (item: MTempItem) => boolean) => {
      let start: string | null = null;
      data.forEach((item, index) => {
        if (checkFn(item) && !start) { start = item.datestr; }
        const isLast = index === data.length - 1;
        const nextIn = !isLast && checkFn(data[index + 1]);
        if (start && (isLast || !nextIn)) {
          ranges.push([{ xAxis: start }, { xAxis: item.datestr }]);
          start = null;
        }
      });
    };
    build(attack, isMAttackWindow);
    build(cautious, isMCautiousWindow);
    build(diverge, isMDivergeWindow);
    build(defend, isMDefendWindow);
    return { attack, cautious, diverge, defend };
  };
  const renderMMarketStatus = (label: string, data: MTempItem[], stats: ReturnType<typeof getMTempStats>) => {
    const latest = data[data.length - 1];
    const status = getMWindowStatus(latest);
    const detectorStatus = getWindowDetectorStatus(latest);
    const shortStatus = getShortWindowMomentumStatus(latest);
    const isBadWindow = latest?.window_signal === 'BAD_GUARD';
    const latestMText = stats.latest === null
      ? getMUnavailableText(latest)
      : `${stats.latest.toFixed(1)} ${stats.latestLabel} ${stats.latestDir}`;
    return (
      <div style={{ flex: 1, minWidth: 280, border: `1px solid ${isBadWindow ? detectorStatus.border : status.border}`, background: isBadWindow ? detectorStatus.bg : status.bg, borderRadius: 8, padding: '10px 12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{label}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span style={{ color: status.color, fontWeight: 700, fontSize: 15 }}>{status.title}</span>
            <Tag color={detectorStatus.color} style={{ marginRight: 0, fontWeight: 700 }}>{detectorStatus.signal}</Tag>
            <span style={{ color: detectorStatus.color, fontWeight: 700, fontSize: 15 }}>策略参考：{detectorStatus.actionHint}</span>
          </div>
        </div>
        <div style={{ marginTop: 6, fontSize: 15, color: '#595959' }}>
          当前 {latest?.datestr || '-'} ｜ 报警池M({stats.latestMetric || 'legacy_vol10'}) {latestMText} ｜ 策略窗口: <strong style={{ color: detectorStatus.color }}>{detectorStatus.signal}</strong>
        </div>
        <div style={{ marginTop: 4, fontSize: 15, color: '#595959' }}>
          近{latest?.trail_days || 20}天样本 {latest?.trail_signal_n ?? '-'} ｜ 低位 {fmtPct(latest?.trail_low_pos_pct)} ｜ 负面 {fmtPct(latest?.trail_negative_pct)} ｜ 报扩 {fmtPct(latest?.trail_m_expand_pct)}
        </div>
        <div style={{ marginTop: 4, fontSize: 15, color: shortStatus.color }}>
          短周期 {shortStatus.title}：近{latest?.short_days || 5}天样本 {latest?.short_signal_n ?? '-'} ｜ 低位 {fmtPct(latest?.short_low_pos_pct)} ｜ 负面 {fmtPct(latest?.short_negative_pct)} ｜ 报扩 {fmtPct(latest?.short_m_expand_pct)}
        </div>
        <div style={{ marginTop: 4, fontSize: 15, color: '#8c8c8c' }}>
          区间统计：GOOD_ALLOW {stats.goodDays} 天 ｜ NEUTRAL_WAIT {stats.neutralDays} 天 ｜ BAD_GUARD {stats.badDays} 天 ｜ PIT {stats.pitDays} 天 ｜ 研究重构 {stats.researchDays} 天 ｜ 数据不足 {stats.insufficientDays} 天
        </div>
        <div style={{ marginTop: 4, fontSize: 14, color: latest?.window_snapshot_frozen === false ? '#d46b08' : '#8c8c8c' }}>
          窗口口径 {latest?.window_detector_version || 'M_WINDOW_CAL20_V1'} ｜ 解释 {latest?.window_interpretation_version || '-'} ｜ {latest?.window_snapshot_scope === 'POINT_IN_TIME' ? `PIT不可变快照 ${latest?.window_source_snapshot || '-'}` : latest?.window_snapshot_scope === 'RECONSTRUCTED' ? '历史研究重构（非PIT/非OOS）' : 'PIT正式快照缺失'}
        </div>
        <div style={{ marginTop: 4, fontSize: 15, color: '#8c8c8c' }}>{detectorStatus.desc}</div>
      </div>
    );
  };
  const r1Stats = getMTempStats(displayedMTempR1);
  const r2Stats = getMTempStats(displayedMTempR2);
  const crossRecordWindowStatus = getCrossRecordWindowStatus(displayedMTempR1, displayedMTempR2);
  const getAiFocusChartOption = (data: AiFocusData[], showValues: boolean = true) => {
    if (!data || data.length === 0) return null;
    
    // 按日期升序排列
    const sortedData = [...data].sort((a, b) => a.datestr.localeCompare(b.datestr));
    const dates = sortedData.map(item => item.datestr);
    const counts = sortedData.map(item => item.symbol_count);
    
    const dataCount = dates.length;
    const isLargeDataset = dataCount > 80;
    
    return {
      title: {
        text: 'AI Focus Stocks 趋势',
        left: 'center',
        top: 0,
        textStyle: {
          fontSize: 14,
          fontWeight: 'bold'
        }
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'shadow'
        },
        formatter: (params: any) => {
          if (!params || params.length === 0) return '';
          return `<strong>${params[0].axisValue}</strong><br/>股票数量: ${params[0].value}`;
        }
      },
      legend: {
        data: ['AI Focus Stock Count'],
        top: 25,
        left: 'center'
      },
      grid: {
        top: 70,
        bottom: 30,
        left: 50,
        right: 50,
        containLabel: true
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: {
          rotate: isLargeDataset ? 45 : 0,
          interval: isLargeDataset ? Math.floor(dataCount / 15) : 0,
          fontSize: isLargeDataset ? 10 : 11
        }
      },
      yAxis: {
        type: 'value',
        name: '股票数量',
        nameLocation: 'middle',
        nameGap: 40
      },
      series: [
        {
          name: 'AI Focus Stock Count',
          type: 'line',
          data: counts,
          lineStyle: {
            color: '#1890ff',
            width: 2
          },
          itemStyle: {
            color: '#1890ff',
            borderRadius: 10
          },
          symbol: 'circle',
          symbolSize: isLargeDataset ? 4 : 6,
          smooth: dataCount <= 60,
          areaStyle: {
            opacity: 0.2,
            color: '#1890ff'
          },
          label: {
            show: showValues && !isLargeDataset,
            position: 'top',
            formatter: '{c}',
            fontSize: 10
          },
          connectNulls: true,
        },
      ],
      dataZoom: dataCount > 50 ? [
        {
          type: 'slider',
          start: 0,
          end: 100,
          bottom: 0,
          height: 20,
        },
        // 注释掉 inside 类型即可禁用鼠标滚轮
        // {
        //   type: 'inside',
        //   start: 0,
        //   end: 100,
        // }
      ] : [],
    };
  };

  const getHotAlphaSectorChartOption = (data?: HotAlphaSectorTrendData | null) => {
    const trends = data?.trends || [];
    const latest = data?.latest || [];
    if (trends.length === 0 || latest.length === 0) return null;

    const dates = Array.from(new Set(trends.map(item => item.datestr || '').filter(Boolean))).sort((a, b) => b.localeCompare(a));
    if (data?.mode === 'daily_top3') {
      const rankMap = trends.reduce((acc, item) => {
        const rank = Number(item.daily_rank || 0);
        if (!rank) return acc;
        acc[`${item.datestr}|${rank}`] = item;
        return acc;
      }, {} as Record<string, HotAlphaSectorItem>);
      const primaryHitsByDate = dates.map(date => trends
        .filter(item => item.datestr === date)
        .reduce((sum, item) => sum + Number(item.primary_ha_hits || 0), 0)
      );
      const rankColors = ['#cf1322', '#1677ff', '#389e0d'];

      return {
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => {
            const date = params?.[0]?.axisValue;
            const lines = [`<b>${date}</b>`];
            params.forEach((p: any) => {
              if (p.seriesName === 'HA主线报警数') {
                lines.push(`${p.marker} ${p.seriesName}: ${p.value ?? 0}`);
                return;
              }
              const rank = Number(String(p.seriesName).replace('Top', ''));
              const item = rankMap[`${date}|${rank}`];
              if (item) {
                lines.push(`${p.marker} ${p.seriesName}: ${item.sector_name} ｜ em ${Number(item.emerging_score).toFixed(1)} ｜ hot ${Number(item.hot_score).toFixed(1)} ｜ A20 ${item.alert20}`);
              }
            });
            return lines.join('<br/>');
          },
        },
        legend: { top: 8, data: ['HA主线报警数', 'Top1', 'Top2', 'Top3'] },
        grid: { top: 58, bottom: dates.length > 50 ? 42 : 18, left: 52, right: 56, containLabel: true },
        xAxis: { type: 'category', data: dates, axisLabel: { rotate: 45, interval: dates.length > 80 ? Math.floor(dates.length / 15) : 0, fontSize: 10 } },
        yAxis: [
          { type: 'value', name: 'emerging', min: 0, axisLine: { show: false }, splitLine: { lineStyle: { type: 'dashed', color: '#f0f0f0' } } },
          { type: 'value', name: 'HA报警', axisLine: { show: false }, splitLine: { show: false } },
        ],
        series: [
          {
            name: 'HA主线报警数',
            type: 'bar',
            yAxisIndex: 1,
            data: primaryHitsByDate,
            itemStyle: { color: 'rgba(250, 140, 22, 0.24)', borderRadius: [3, 3, 0, 0] },
            barWidth: '60%',
          },
          ...[1, 2, 3].map((rank, index) => ({
            name: `Top${rank}`,
            type: 'line',
            yAxisIndex: 0,
            data: dates.map(date => rankMap[`${date}|${rank}`]?.emerging_score ?? null),
            connectNulls: true,
            smooth: false,
            symbol: 'circle',
            symbolSize: dates.length > 90 ? 3 : 5,
            lineStyle: { width: 2, color: rankColors[index] },
            itemStyle: { color: rankColors[index] },
          })),
        ],
        dataZoom: dates.length > 50 ? [{ type: 'slider', start: 0, end: 100, bottom: 0, height: 20 }] : [],
      };
    }

    const sectorOrder = latest.map(item => `${item.sector_type}:${item.sector_code}`);
    const sectorLabels = latest.reduce((acc, item) => {
      acc[`${item.sector_type}:${item.sector_code}`] = item.sector_name || item.sector_code;
      return acc;
    }, {} as Record<string, string>);
    const trendMap = trends.reduce((acc, item) => {
      const key = `${item.sector_type}:${item.sector_code}`;
      acc[`${item.datestr}|${key}`] = item;
      return acc;
    }, {} as Record<string, HotAlphaSectorItem>);
    const primaryHitsByDate = dates.map(date => trends
      .filter(item => item.datestr === date)
      .reduce((sum, item) => sum + Number(item.primary_ha_hits || 0), 0)
    );
    const colors = ['#cf1322', '#1677ff', '#389e0d', '#d46b08', '#531dab', '#08979c', '#c41d7f', '#597ef7', '#7cb305', '#fa8c16'];

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const date = params?.[0]?.axisValue;
          const lines = [`<b>${date}</b>`];
          params.forEach((p: any) => {
            lines.push(`${p.marker} ${p.seriesName}: ${p.value ?? '-'}`);
          });
          return lines.join('<br/>');
        },
      },
      legend: { top: 8, type: 'scroll' },
      grid: { top: 58, bottom: dates.length > 50 ? 42 : 18, left: 52, right: 56, containLabel: true },
      xAxis: { type: 'category', data: dates, axisLabel: { rotate: 45, interval: dates.length > 80 ? Math.floor(dates.length / 15) : 0, fontSize: 10 } },
      yAxis: [
        { type: 'value', name: 'emerging', min: 0, axisLine: { show: false }, splitLine: { lineStyle: { type: 'dashed', color: '#f0f0f0' } } },
        { type: 'value', name: 'HA报警', axisLine: { show: false }, splitLine: { show: false } },
      ],
      series: [
        {
          name: 'HA主线报警数',
          type: 'bar',
          yAxisIndex: 1,
          data: primaryHitsByDate,
          itemStyle: { color: 'rgba(250, 140, 22, 0.28)', borderRadius: [3, 3, 0, 0] },
          barWidth: '60%',
        },
        ...sectorOrder.map((key, index) => ({
          name: sectorLabels[key] || key,
          type: 'line',
          yAxisIndex: 0,
          data: dates.map(date => trendMap[`${date}|${key}`]?.emerging_score ?? null),
          connectNulls: true,
          smooth: false,
          symbol: 'circle',
          symbolSize: dates.length > 90 ? 3 : 5,
          lineStyle: { width: index < 5 ? 2 : 1.2, color: colors[index % colors.length] },
          itemStyle: { color: colors[index % colors.length] },
        })),
      ],
      dataZoom: dates.length > 50 ? [{ type: 'slider', start: 0, end: 100, bottom: 0, height: 20 }] : [],
    };
  };

  const renderHotAlphaStages = (stages?: HotAlphaStageItem[]) => {
    if (!stages || stages.length === 0) return null;
    const renderQualityTag = (sector: HotAlphaStageItem['sectors'][number]) => {
      if ((sector.weak_relevance_hits || 0) > 0) return <Tag color="red" style={{ marginRight: 0 }}>弱相关</Tag>;
      if ((sector.low_sample_hits || 0) > 0) return <Tag color="default" style={{ marginRight: 0 }}>低样本</Tag>;
      if ((sector.weak_history_hits || 0) > 0) return <Tag color="orange" style={{ marginRight: 0 }}>历史弱</Tag>;
      if ((sector.med_conf_hits || 0) > 0) return <Tag color="blue" style={{ marginRight: 0 }}>中置信</Tag>;
      if ((sector.high_conf_hits || 0) > 0) return <Tag color="green" style={{ marginRight: 0 }}>高置信</Tag>;
      return null;
    };
    return (
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6, marginBottom: 12 }}>
        {[...stages].sort((a, b) => b.stage_key.localeCompare(a.stage_key)).map((stage) => (
          <div key={stage.stage_key} style={{ flex: '0 0 285px', border: '1px solid #e5e5e5', borderRadius: 8, padding: '10px 12px', background: '#fff' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <span className="trend-sub">{stage.stage_key}</span>
              <span style={{ fontSize: 12, color: '#8c8c8c' }}>{stage.start_date} 至 {stage.end_date}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {stage.sectors.slice(0, hotAlphaTop).map((sector, index) => (
                <div key={`${stage.stage_key}-${sector.sector_type}-${sector.sector_code}`} style={{ border: '1px solid #f0f0f0', borderRadius: 6, padding: '6px 8px', background: index < 3 ? '#fff7f0' : '#fff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Tag color={index < 3 ? 'volcano' : 'blue'} style={{ marginRight: 0 }}>#{index + 1}</Tag>
                    <span style={{ fontWeight: 700, color: '#262626', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sector.sector_name}</span>
                  </div>
                  {((sector.primary_ha_hits || 0) > 0 || (sector.weak_relevance_hits || 0) > 0) && (
                    <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {(sector.primary_ha_hits || 0) > 0 && <Tag color="volcano" style={{ marginRight: 0 }}>HA {sector.primary_ha_hits}</Tag>}
                      {renderQualityTag(sector)}
                      {sector.max_history_sample_n != null && <Tag color="default" style={{ marginRight: 0 }}>样本 {sector.max_history_sample_n}</Tag>}
                    </div>
                  )}
                  <div style={{ marginTop: 4, color: '#8c8c8c', fontSize: 12, whiteSpace: 'nowrap' }}>
                    峰rank {sector.best_rank} ｜ em {Number(sector.peak_emerging_score).toFixed(1)} ｜ {sector.active_days}天
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };
  // 生成图表配置
  const getChartOption = (upData: TrendData[], downData: TrendData[], title: string, colorUp: string, colorDown: string) => {
    const { rows } = getUDTrendSummary(upData, downData);
    const dates = rows.map(row => row.datestr);
    const upCounts = rows.map(row => row.up);
    const downCounts = rows.map(row => row.down);
    const diffCounts = rows.map(row => row.diff);

    const dataCount = dates.length;
    const isLargeDataset = dataCount > 80;

    return {
      title: {
        text: title,
        left: 'center',
        top: 0,
        textStyle: {
          fontSize: 14,
          fontWeight: 'bold'
        }
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'shadow'
        },
        formatter: function(params: any) {
          let result = `${params[0].axisValue}<br/>`;
          params.forEach((p: any) => {
            result += `${p.marker} ${p.seriesName}: ${p.value}<br/>`;
          });
          return result;
        }
      },
      legend: {
        data: ['U量占优家数', 'D量占优/持平家数', '方向差（U-D）'],
        top: 25,
        left: 'center'
      },
      grid: {
        top: 70,
        bottom: 30,
        left: 50,
        right: 50,
        containLabel: true
      },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: {
          rotate: 45,
          interval: isLargeDataset ? Math.floor(dataCount / 15) : 0,
          fontSize: isLargeDataset ? 10 : 11
        }
      },
      yAxis: {
        type: 'value',
        name: '数量 / 差值',
        nameLocation: 'middle',
        nameGap: 40
      },
      series: [
        {
          name: 'U量占优家数',
          type: 'line',
          data: upCounts,
          lineStyle: {
            color: colorUp,
            width: 2
          },
          itemStyle: {
            color: colorUp,
            borderRadius: 10
          },
          symbol: 'circle',
          symbolSize: isLargeDataset ? 4 : 6,
          smooth: dataCount <= 60,
          areaStyle: {
            opacity: 0.1,
            color: colorUp
          },
          label: {
            show: !isLargeDataset && upCounts.length <= 30,
            position: 'top',
            formatter: '{c}',
            fontSize: 10
          }
        },
        {
          name: 'D量占优/持平家数',
          type: 'line',
          data: downCounts,
          lineStyle: {
            color: colorDown,
            width: 2
          },
          itemStyle: {
            color: colorDown,
            borderRadius: 10
          },
          symbol: 'diamond',
          symbolSize: isLargeDataset ? 4 : 6,
          smooth: dataCount <= 60,
          areaStyle: {
            opacity: 0.1,
            color: colorDown
          },
          label: {
            show: !isLargeDataset && downCounts.length <= 30,
            position: 'bottom',
            formatter: '{c}',
            fontSize: 10
          }
        },
        {
          name: '方向差（U-D）',
          type: 'line',
          data: diffCounts,
          lineStyle: {
            color: '#faad14',
            width: 2,
            type: 'dashed'
          },
          itemStyle: {
            color: '#faad14'
          },
          symbol: 'triangle',
          symbolSize: isLargeDataset ? 4 : 6,
          smooth: dataCount <= 60,
          label: {
            show: !isLargeDataset && diffCounts.length <= 30,
            position: 'right',
            formatter: '{c}',
            fontSize: 10
          }
        }
      ],
      dataZoom: dataCount > 50 ? [
        {
          type: 'slider',
          start: 0,
          end: 100,
          bottom: 0,
          height: 20,
        },
        // 注释掉 inside 类型即可禁用鼠标滚轮
        // {
        //   type: 'inside',
        //   start: 0,
        //   end: 100,
        // }
      ] : [],
    };
  };

  // 计算统计数据
  const getStatistics = (data: TrendData[]) => {
    if (!data || data.length === 0) return { avg: 0, max: 0, total: 0 };
    const counts = data.map(item => item.count);
    return {
      avg: Math.round(counts.reduce((a, b) => a + b, 0) / counts.length),
      max: Math.max(...counts),
      total: counts.reduce((a, b) => a + b, 0)
    };
  };

  // 计算 AI Focus 统计数据
  const getAiFocusStatistics = () => {
    if (!aiFocusData || aiFocusData.length === 0) return { avg: 0, max: 0, total: 0, latest: 0 };
    const counts = aiFocusData.map(item => item.symbol_count);
    return {
      avg: Math.round(counts.reduce((a, b) => a + b, 0) / counts.length),
      max: Math.max(...counts),
      total: counts.reduce((a, b) => a + b, 0),
      latest: counts[counts.length - 1] || 0
    };
  };

  const aiFocusStats = getAiFocusStatistics();
  const renderUDSummary = (label: string, up: TrendData[], down: TrendData[]) => {
    const summary = getUDTrendSummary(up, down);
    return (
      <Card title={`${label} 区间累计U/D方向差`}>
        <div style={{ marginBottom: 12, color: '#595959' }}>
          已加载区间：{summary.startDate || '-'} 至 {summary.endDate || '-'} ｜ {summary.rows.length}个交易日
        </div>
        <Space size="large" wrap>
          <Statistic title="区间累计方向差（家次）" value={summary.total ?? '—'}
            valueStyle={{ color: summary.total === null ? '#8c8c8c' : summary.total >= 0 ? '#cf1322' : '#389e0d', fontSize: 24 }} />
          <Statistic title={`最新日方向差（家） · ${summary.latest?.datestr || '-'}`} value={summary.latest?.diff ?? '—'} valueStyle={{ fontSize: 20 }} />
        </Space>
        <div style={{ marginTop: 12, color: '#8c8c8c' }}>
          {summary.total === null ? '方向数据未齐，不判断累计差。' : '累计值随查询区间变化；正负只表示U/D分类家数之差，不代表当前大盘涨跌或资金净流入。'}
        </div>
      </Card>
    );
  };

  return (
    <div className="da-trends" style={{ padding: '24px', background: '#f0f2f5', minHeight: '100vh' }}>
      <Card 
        title="股票预警趋势分析" 
        bordered={false}
        extra={
          <Button 
            type="primary" 
            icon={<ReloadOutlined />} 
            onClick={refreshMainTrends}
            loading={loading || hotAlphaLoading}
          >
            刷新数据
          </Button>
        }
      >
        <Space size="large" wrap>
          <div>
            <span style={{ marginRight: 8 }}>统计天数：</span>
            <Select
              style={{ width: 120 }}
              value={days}
              onChange={(value) => setDays(value)}
              options={daysOptions}
              size="middle"
            />
            <span style={{ marginLeft: 8, color: '#999' }}>天</span>
          </div>
          
          <div>
            <span style={{ marginRight: 8 }}>截止日期：</span>
            <DatePicker
              value={moment(daysTill)}
              onChange={(date) => setDaysTill(date?.format('YYYY-MM-DD') || moment().format('YYYY-MM-DD'))}
              format="YYYY-MM-DD"
              style={{ width: 150 }}
            />
          </div>
          
          <Button 
            type="primary" 
            icon={<LineChartOutlined />}
            onClick={refreshMainTrends}
            loading={loading || hotAlphaLoading}
          >
            开始分析
          </Button>
        </Space>
      </Card>

      <Spin spinning={loading || aiFocusLoading || hotAlphaLoading} tip="正在加载数据...">
        {/* 报警池 M 温度趋势 */}
        <Card
          title={<span>市场环境与报警池 M 窗口</span>}
          size="small"
          style={{ marginTop: 20 }}
          extra={
            <Space size="small" wrap>
              <Select<string> aria-label="M 窗口共用日期范围" size="small" style={{ width: 142 }}
                value={mPreset} onChange={setMView} disabled={!sharedMDisplayDates.length}
                options={[
                  ...M_TREND_PRESETS.map(days => ({ value: String(days), label: `近 ${days} 个交易日` })),
                  { value: M_TREND_DEFAULT_PRESET, label: '近 18 个月' }, { value: '36m', label: '近 36 个月' },
                  { value: 'all', label: '全部历史' },
                  { value: 'custom', label: '自定义范围', disabled: true },
                ]} />
              <Button size="small" icon={<ReloadOutlined />} onClick={fetchMTempData} loading={mTempLoading}>刷新温度</Button>
            </Space>
          }
        >
          <div ref={mPlot} data-testid="m-window-shared-plot" style={{ marginBottom: 16, fontSize: 14 }}>
            <MTrendInteraction dates={visibleMDisplayDates} selectedDate={mPinnedDate} onSelect={selectMDate}>
              {displayedMTempR1.length > 0 ? (
                <div data-testid="m-record1-chart" style={{ marginBottom: 10 }}>
                  <div className="trend-caption">
                    <strong className="trend-sub">中小盘(Record1) 报警池M</strong>　各统计口径分段，灰虚线=历史vol10回退，实心=PIT，空心=研究重构
                  </div>
                  {renderMChart(alignedMTempR1)}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: 30, color: '#ccc' }}>
                  {mTempLoading ? '加载中...' : '暂无 Record1 温度数据'}
                </div>
              )}
              {displayedMTempR2.length > 0 ? (
                <div data-testid="m-record2-chart">
                  <div className="trend-caption">
                    <strong className="trend-sub">中大盘(Record2) 报警池M</strong>　vol20与历史vol10分段展示，实心=PIT，空心=研究重构
                  </div>
                  {renderMChart(alignedMTempR2)}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: 30, color: '#ccc' }}>
                  {mTempLoading ? '加载中...' : '暂无 Record2 温度数据'}
                </div>
              )}
              {renderMarketAnomalyStrip()}
              <LocalMarketRegimePanel source={localMarketRegime} daysTill={daysTill}
                pools={[displayedMTempR1, displayedMTempR2]}
                visibleDates={visibleMDisplayDates} ticks={mDateTicks} selectedDate={mActiveDate}
                dailyState={anomalyByDate.get(mActiveDate)?.state} onSelectDate={selectMDate} />
              {mActiveDate && <FilterEnvironment date={mActiveDate} dates={visibleMDisplayDates} ticks={mDateTicks} select={selectMDate} refreshing={mTempLoading}/>}
              {mActiveDate && <PoolHealth date={mActiveDate} dates={visibleMDisplayDates} ticks={mDateTicks} select={selectMDate} refreshing={mTempLoading}/>}
            </MTrendInteraction>
            <div style={{ marginBottom: 12, fontSize: 13, color: '#595959' }}>
              <strong>全市场当日状态说明</strong> · 灰色斜纹表示缺数，浅灰表示未触发异常。
              {marketAnomaly?.data_through && <span> 数据截至 {marketAnomaly.data_through}。</span>}
              {marketAnomaly?.rows.some(item => item.evidence_scope === 'RECONSTRUCTED') && <span> 含历史重建。</span>}
              {mDataErrors.market && <span style={{ color: '#a61d24' }}> {mDataErrors.market}</span>}
            </div>
            <CalScenarioPanel pinned={!!mPinnedDate} date={mActiveDate} r1={mTempR1} r2={mTempR2} />
            <div style={{ marginBottom: 12, fontSize: 14, color: '#595959' }}>
              <strong className="trend-sub">报警池M与策略窗口</strong>：以下分别描述Record1、Record2选股样本，不等同于全市场冷热。
              未来走势研究尚未验证出稳定的新增提前预警，当前状态不作为未来涨跌概率。
            </div>
            {(mDataErrors.record1 || mDataErrors.record2) && (
              <Alert type="error" showIcon style={{ marginBottom: 12 }} message="部分报警池数据加载失败"
                description={[mDataErrors.record1 && `Record1：${mDataErrors.record1}`, mDataErrors.record2 && `Record2：${mDataErrors.record2}`].filter(Boolean).join('；')} />
            )}
            {(displayedMTempR1.length > 0 || displayedMTempR2.length > 0) && (
              <>
                <div style={{ marginBottom: 12, padding: '8px 12px', borderLeft: `4px solid ${crossRecordWindowStatus.color}`, background: '#fafafa', color: '#595959' }}>
                  <strong style={{ color: crossRecordWindowStatus.color }}>{crossRecordWindowStatus.title}</strong>
                  <span> ｜ {crossRecordWindowStatus.date} ｜ {crossRecordWindowStatus.desc}</span>
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                  {displayedMTempR1.length > 0 && renderMMarketStatus('中小盘 Record1', displayedMTempR1, r1Stats)}
                  {displayedMTempR2.length > 0 && renderMMarketStatus('中大盘 Record2', displayedMTempR2, r2Stats)}
                </div>
                <div style={{ marginBottom: 12, fontSize: 14, color: '#595959' }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#f5f5f5', color: '#595959', border: '1px solid #d9d9d9', fontWeight: 600 }}>背景区间</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fff1f0', color: '#cf1322', border: '1px solid #ffa39e' }}>热 + 报扩：报警扩散</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#e6f4ff', color: '#1677ff', border: '1px solid #91caff' }}>热 + 报缩：热度收缩</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fff7e6', color: '#d46b08', border: '1px solid #ffd591' }}>非热 + 报扩：分化扩散</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fafafa', color: '#595959', border: '1px solid #d9d9d9' }}>非热 + 报缩：观察防守</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#f5f5f5', color: '#595959', border: '1px solid #d9d9d9', fontWeight: 600 }}>窗口散点：实心=PIT正式，空心=历史研究重构</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fff1f0', color: '#cf1322', border: '1px solid #ffa39e' }}>GOOD_ALLOW：偏强环境证据</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fafafa', color: '#595959', border: '1px solid #d9d9d9' }}>NEUTRAL_WAIT：结合CAL5分化</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#f6ffed', color: '#389e0d', border: '1px solid #b7eb8f' }}>BAD_GUARD：结合record确认风险</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fafafa', color: '#8c8c8c', border: '1px dashed #bfbfbf' }}>DATA_INSUFFICIENT：历史不完整，不判定窗口</span>
                    <span style={{ padding: '3px 8px', borderRadius: 12, background: '#fafafa', color: '#595959', border: '1px solid #bfbfbf', fontWeight: 600 }}>0轴灰色菱形仅表示真实零报警；缺数留空，不能当作零报警</span>
                  </div>
                </div>
              </>
            )}
          </div>
        </Card>

        <Divider />

        {/* Hot Alpha 热点板块趋势 */}
        <Card
          title={<span><FireOutlined style={{ marginRight: 8, color: '#fa541c' }} />Hot Alpha 热点板块趋势</span>}
          size="small"
          style={{ marginTop: 20 }}
          extra={<Button size="small" icon={<ReloadOutlined />} onClick={fetchHotAlphaSectorData} loading={hotAlphaLoading}>刷新热点</Button>}
        >
          <Space size="middle" wrap style={{ marginBottom: 12 }}>
            <div>
              <span style={{ marginRight: 8 }}>区间：</span>
              <Button size="small" onClick={() => shiftHotAlphaWindow(-1)}>前移</Button>
              <span style={{ margin: '0 8px', color: '#595959' }}>{hotAlphaStartMonth} 至 {hotAlphaEndMonth}</span>
              <Button size="small" onClick={() => shiftHotAlphaWindow(1)}>后移</Button>
            </div>
            <div>
              <span style={{ marginRight: 8 }}>结束月份：</span>
              <DatePicker
                picker="month"
                value={moment(hotAlphaEndMonth, 'YYYY-MM')}
                onChange={setHotAlphaWindowEnd}
                format="YYYY-MM"
                style={{ width: 120 }}
              />
            </div>
            <div>
              <span style={{ marginRight: 8 }}>展示：</span>
              <Select
                style={{ width: 100 }}
                value={hotAlphaTop}
                onChange={(value) => setHotAlphaTop(value)}
                options={hotAlphaTopOptions}
                size="middle"
              />
            </div>
            <div>
              <span style={{ marginRight: 8 }}>模式：</span>
              <Select
                style={{ width: 120 }}
                value={hotAlphaMode}
                onChange={(value) => setHotAlphaMode(value)}
                options={hotAlphaModeOptions}
                size="middle"
              />
            </div>
            <Button size="small" type="primary" icon={<LineChartOutlined />} onClick={fetchHotAlphaSectorData} loading={hotAlphaLoading}>查看区间</Button>
            {hotAlphaData?.latestDate && (
              <span style={{ fontSize: 13, color: '#8c8c8c' }}>
                {hotAlphaModeOptions.find((item) => item.value === (hotAlphaData.mode || hotAlphaMode))?.label || '阶段热点'} ｜ 当前截面 {hotAlphaData.latestDate} ｜ 区间 {hotAlphaStartMonth} 至 {hotAlphaEndMonth}
              </span>
            )}
          </Space>
          {hotAlphaData && (hotAlphaData.latest.length > 0 || (hotAlphaData.stages || []).length > 0) ? (
            <>
              {hotAlphaData.mode === 'stage' ? renderHotAlphaStages(hotAlphaData.stages) : (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    {hotAlphaData.latest.slice(0, hotAlphaTop).map((item, index) => (
                      <Tag key={`${item.sector_type}-${item.sector_code}`} color={index < 3 ? 'volcano' : 'blue'} style={{ marginRight: 0, padding: '3px 8px' }}>
                        #{item.sector_rank} {item.sector_name} ｜ em {Number(item.emerging_score).toFixed(1)} ｜ hot {Number(item.hot_score).toFixed(1)} ｜ A20 {item.alert20}
                      </Tag>
                    ))}
                  </div>
                  <ReactEcharts
                    option={getHotAlphaSectorChartOption(hotAlphaData)}
                    style={{ height: 360, width: '100%' }}
                    opts={{ renderer: 'canvas' }}
                  />
                </>
              )}
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: 30, color: '#999' }}>
              {hotAlphaLoading ? '加载中...' : '暂无 Hot Alpha 热点板块数据'}
            </div>
          )}
        </Card>

        <Divider />

        <MarketPessimismPanel />

        <Divider />

        {/* AI Focus Stocks 趋势图 */}
        {aiFocusData && aiFocusData.length > 0 && (
          <Card 
            title={
              <span>
                <RobotOutlined style={{ marginRight: 8, color: '#1890ff' }} />
                AI Focus Stocks 趋势
              </span>
            }
            style={{ marginTop: 20 }}
            extra={
              <Space>
                <Statistic 
                  title="最新数量" 
                  value={aiFocusStats.latest} 
                  suffix="只"
                  valueStyle={{ color: '#1890ff', fontSize: 14 }}
                />
                <Statistic 
                  title="平均数量" 
                  value={aiFocusStats.avg} 
                  suffix="只"
                  valueStyle={{ fontSize: 14 }}
                />
                <Statistic 
                  title="最大数量" 
                  value={aiFocusStats.max} 
                  suffix="只"
                  valueStyle={{ color: '#52c41a', fontSize: 14 }}
                />
              </Space>
            }
          >
            <ReactEcharts
              option={getAiFocusChartOption(aiFocusData, true)}
              style={{ height: 400 }}
              opts={{ renderer: 'canvas' }}
            />
          </Card>
        )}

        {(!aiFocusData || aiFocusData.length === 0) && !aiFocusLoading && (
          <Card style={{ marginTop: 20, textAlign: 'center', padding: 30 }}>
            <RobotOutlined style={{ fontSize: 48, color: '#ccc' }} />
            <div style={{ marginTop: 16, color: '#999' }}>
              暂无 AI Focus Stocks 数据
            </div>
          </Card>
        )}

        <Divider />

        {/* 原有的趋势图 */}
        {trendData && (
          <>
            {/* 400s 趋势图 */}
            <Card 
              title="400s 大单方向占优家数"
              style={{ marginTop: 20 }}
              extra={
                <Space>
                  <Statistic 
                    title="平均U量占优"
                    value={getStatistics(trendData['400s_up']).avg} 
                    suffix="只"
                    valueStyle={{ color: '#ff4d4f', fontSize: 14 }}
                  />
                  <Statistic 
                    title="平均D量占优/持平"
                    value={getStatistics(trendData['400s_down']).avg} 
                    suffix="只"
                    valueStyle={{ color: '#52c41a', fontSize: 14 }}
                  />
                </Space>
              }
            >
              <div style={{ color: '#595959', marginBottom: 12 }}>按现有规则：U量&gt;D量计入up，其余（含持平、双零）计入down。统计为家数，不是股价涨跌或金额净流入。</div>
              <ReactEcharts
                option={getChartOption(
                  trendData['400s_up'],
                  trendData['400s_down'],
                  '400s 大单U/D方向分类',
                  '#ff4d4f',
                  '#52c41a'
                )}
                style={{ height: 450 }}
                opts={{ renderer: 'canvas' }}
              />
            </Card>

            {/* 100w 趋势图 */}
            <Card 
              title="100w 大单方向占优家数"
              style={{ marginTop: 20 }}
              extra={
                <Space>
                  <Statistic 
                    title="平均U量占优"
                    value={getStatistics(trendData['100w_up']).avg} 
                    suffix="只"
                    valueStyle={{ color: '#ff4d4f', fontSize: 14 }}
                  />
                  <Statistic 
                    title="平均D量占优/持平"
                    value={getStatistics(trendData['100w_down']).avg} 
                    suffix="只"
                    valueStyle={{ color: '#52c41a', fontSize: 14 }}
                  />
                </Space>
              }
            >
              <div style={{ color: '#595959', marginBottom: 12 }}>按现有规则：U量&gt;D量计入up，其余（含持平、双零）计入down。不同来源覆盖集合不同，家数不能当作全市场上涨家数。</div>
              <ReactEcharts
                option={getChartOption(
                  trendData['100w_up'],
                  trendData['100w_down'],
                  '100w 大单U/D方向分类',
                  '#ff4d4f',
                  '#52c41a'
                )}
                style={{ height: 450 }}
                opts={{ renderer: 'canvas' }}
              />
            </Card>

            {/* 对比分析卡片 */}
            <Row gutter={16} style={{ marginTop: 20 }}>
              <Col span={12}>
                {renderUDSummary('400s', trendData['400s_up'], trendData['400s_down'])}
              </Col>
              <Col span={12}>
                {renderUDSummary('100w', trendData['100w_up'], trendData['100w_down'])}
              </Col>
            </Row>
          </>
        )}

        {!trendData && !loading && !aiFocusData.length && (
          <Card style={{ marginTop: 20, textAlign: 'center', padding: 50 }}>
            <LineChartOutlined style={{ fontSize: 48, color: '#ccc' }} />
            <div style={{ marginTop: 16, color: '#999' }}>
              请选择参数并点击"开始分析"查看趋势图
            </div>
          </Card>
        )}
      </Spin>
    </div>
  );
};

export default SimpleAlarmTrend;
