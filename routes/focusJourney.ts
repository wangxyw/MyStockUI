import { Router } from 'express';
import { marketSnapshotCutoff } from './marketPessimism';
import { workdays } from './utils';

const number = (v: any) => v == null || v === '' || !Number.isFinite(+v) ? null : +v;
const pct = (x: number, y: number) => (x / y - 1) * 100;
type Quote = {day:string; price:number; change:number; chip:number; amount:number; turn:number};
type Market = {day:string; change:number; n:number; stocks:number};

export function journey(days:string[], start:number, alerts:string[], covered:boolean, quotes:Quote[], market:Market[]) {
  const byDay = new Map(quotes.map(q => [q.day,q]));
  const index = new Map(market.map(q => [q.day,q]));
  const anchor = days[start];
  const history = alerts.filter(d => d <= anchor && days.includes(d));
  const verified = history.includes(anchor);
  const prior = history.filter(d => d < anchor).sort().pop();
  const prev = prior ? days.indexOf(prior) : -1;
  const prices = days.map(d => {
    const q = byDay.get(d);
    return q && +q.price > 0 && +q.amount > 0 ? +q.price : null;
  });
  const continuous = (i:number) => {
    const a = prices[i-1], b = prices[i], r = number(byDay.get(days[i])?.change);
    if (!a || !b || r === null || r <= -100) return false;
    const ref = b / (1 + r/100);
    return Math.abs(a-ref) <= .006 + ref*.00006;
  };
  const segment = (i:number,j:number) => {
    if (i < 0 || !prices[i]) return null;
    for (let t=i+1;t<=j;t++) if (!continuous(t)) return null;
    return prices.slice(i,j+1) as number[];
  };
  const past = segment(prev,start);
  const chip = (i:number) => {
    const v = number(byDay.get(days[i])?.chip);
    return prices[i] && v!==null && v>=0 && v<=100 ? v : null;
  };
  const end = days.length-1;
  let low=Infinity, peak=0, draw=0, base=1, valid=true, comparable=true;
  const points = days.slice(start).map((day,k) => {
    const i=start+k, price=prices[i], m=index.get(day);
    valid=valid && !!price && (!k || continuous(i));
    const change=number(m?.change);
    comparable=comparable && !!m && +m.n===+m.stocks && +m.n>=4000 && change!==null;
    if (k && comparable) base*=1+change!/100;
    if (valid) {
      peak=Math.max(peak,price!); low=Math.min(low,price!);
      draw=Math.min(draw,pct(price!,peak));
    }
    return {day,stock:valid?pct(price!,prices[start]!):null,market:comparable?(base-1)*100:null,alert:alerts.includes(day)};
  });
  const last=points[points.length-1];
  const avg = (key:'amount'|'turn', j:number) => {
    if (j<4) return null;
    let sum=0;
    for(let i=j-4;i<=j;i++){
      const v=number(byDay.get(days[i])?.[key]);
      if (!prices[i] || v===null || v<0) return null;
      sum+=v;
    }
    return sum/5;
  };
  const amount=avg('amount',start), latest=avg('amount',end);
  return {anchor,verified,covered:covered && start===59,count:history.length,prior:prior||null,
    gap:prev>=0 ? start-prev:null,priorReturn:past?pct(past[past.length-1],past[0]):null,
    priorRepair:past?pct(past[past.length-1],Math.min(...past)):null,
    priorChip:chip(prev),chip:chip(start),lastChip:chip(end),points,
    draw:valid?draw:null,repair:valid?pct(prices[end]!,low):null,offHigh:valid?pct(prices[end]!,peak):null,
    excess:last.stock!==null && last.market!==null?last.stock-last.market:null,
    amount:amount && latest ? pct(latest,amount):null,turn:avg('turn',start),lastTurn:avg('turn',end)};
}

export function createFocusJourneyRouter(pool:any) {
  const router=Router();
  const read=(sql:string,args:any[])=>new Promise<any[]>((resolve,reject)=>
    pool.query(sql,args,(err:any,rows:any[])=>err?reject(err):resolve(rows)));
  const calendar=Array.from(new Set<string>(workdays)).sort();
  let cache:{key:string;at:number;rows:Promise<Market[]>}|undefined;
  router.get('/focus_journey',async(req,res)=>{
    const {book,symbol,date}=req.query;
    const table=book==='record1'?'focus_stocks_ai':book==='record2'?'focus_stocks2_ai':null;
    const i=typeof date==='string'?calendar.indexOf(date):-1;
    const cutoff=marketSnapshotCutoff();
    if (!table || typeof symbol!=='string'|| !/^(sh|sz|bj)\d{6}$/i.test(symbol)||typeof date!=='string'||i<0||date>=cutoff)
      return res.status(400).json({error:'无效的库别、股票或交易日'});
    let key="";
    try {
      const from=calendar[Math.max(i-59,0)];
      const until=calendar[i+61] && calendar[i+61]<cutoff?calendar[i+61]:cutoff;
      key=date+'|'+until;
      if (!cache || cache.key!==key || Date.now()-cache.at>60000) {
        cache={key,at:Date.now(),rows:read("SELECT DATE_FORMAT(datestr,'%Y-%m-%d') day,COUNT(*) n,COUNT(DISTINCT symbol) stocks,AVG(CASE WHEN finalprice>0 AND pricechangepct BETWEEN -49 AND 49 THEN pricechangepct END) AS `change` FROM stock_day_common_data WHERE datestr>=? AND datestr<? GROUP BY day ORDER BY day",[date,until])};
      }
      const [market,quotes,alerts,range]=await Promise.all([cache.rows,
        read("SELECT DATE_FORMAT(datestr,'%Y-%m-%d') day, finalprice price, pricechangepct AS `change`, profit_chip chip,totaltradevalue amount,turnoverrate turn FROM stock_day_common_data WHERE symbol=? AND datestr>=? AND datestr<? ORDER BY datestr",[symbol,from,until]),
        read("SELECT DISTINCT DATE_FORMAT(datestr,'%Y-%m-%d') day FROM "+table+" WHERE symbol=? AND datestr>=? AND datestr<? ORDER BY day",[symbol,from,until]),
        read("SELECT DATE_FORMAT(MIN(datestr),'%Y-%m-%d') oldest FROM "+table,[])]);
      if (!market.length) return res.status(404).json({error:'暂无可用收盘行情'});
      const end=calendar.indexOf(market[market.length-1].day);
      if(end<i || new Set(quotes.map(q=>q.day)).size!==quotes.length) return res.status(409).json({error:'交易日历或行情记录异常'});
      const days=calendar.slice(Math.max(i-59,0),end+1);
      return res.json(journey(days,days.indexOf(date),alerts.map(v=>v.day),!!range[0]?.oldest && range[0].oldest<=from,quotes,market));
    } catch {
      if(cache?.key===key) cache=undefined;
      return res.status(500).json({error:'暂时无法读取本地数据'});
    }
  });
  return router;
}
