type Row = {
  datestr: string;
  window_detector_version?: string;
  window_snapshot_scope?: string;
  window_signal?: string;
  short_window_signal?: string;
  trail_data_complete?: boolean;
  short_data_complete?: boolean;
};
const labels = ['BAD_GUARD', 'NEUTRAL_WAIT', 'GOOD_ALLOW'];
const attrs = ['neutral','weak_contract','hot_expand','m_contract','m_expand','negative','low_pos'];
const zero = () => Array<number>(9).fill(0);
const add = (a: number[], b: number[], k = 1) => a.map((x,i) => x + k*b[i]);
const sum = (v: number[][]) => v.reduce((a,b) => add(a,b),zero());
function vector(row: Row, prefix: string) {
  const fields = row as unknown as Record<string,number>;
  const n = fields[prefix+'signal_n'];
  if (n === 0) return zero();
  const counts = attrs.map(k => {
    const p = fields[prefix+k+'_pct'];
    return Number.isFinite(p) && p>=0 && p<=100 ? Math.round(n*p/100) : NaN;
  });
  const me = fields[prefix+'avg_me_hotish60'];
  return [Number.isInteger(n) && n>0 ? n : NaN,...counts,Number.isFinite(me) ? n*me : NaN];
}
function status(v: number[]) {
  if (!v[0]) return 0;
  const [,neutral,weak,hot,contract,expand,neg,low,me] = v.map(x=>100*x/v[0]);
  if ((low>=70 && neg>=88) || (weak>=55 && contract>=45 && neg>=90) ||
      (neutral>=75 && low>=50 && neg>=85 && me<=200)) return -1;
  if ((hot>=45 && expand>=70 && low<=62) || (expand>=80 && low<=60 && neg<=82)) return 1;
  return 0;
}
const share = (v: number[],i: number) => v[0] ? v[i]/v[0] : 0;
export function history(rows: Row[]) {
  const days = rows.map(r=>Date.parse(r.datestr)/86400000);
  const daily: number[][] = [];
  return rows.map((r,i)=>{
    const a = vector(r,'trail_'), b = vector(r,'short_');
    let u = b.slice();
    for (let j=i-1;j>=0 && days[j]>=days[i]-5;j--) u=add(u,daily[j],-1);
    daily.push(u);
    let check = zero(), valid = true;
    for (let j=i;j>=0 && days[j]>=days[i]-20;j--) {
      const v = daily[j];
      if (!v.every(Number.isFinite) || v[0]<0 || v.slice(1,8).some(x=>x<0 || x>v[0]) ||
          (j>0 && days[j]<=days[j-1])) valid=false;
      check=add(check,v);
    }
    const scope=r.window_snapshot_scope;
    valid = valid && Number.isFinite(days[i]) && r.window_detector_version==='M_WINDOW_CAL20_V1' &&
      (scope==='POINT_IN_TIME'||scope==='RECONSTRUCTED') && !!r.trail_data_complete && !!r.short_data_complete &&
      a[0]>0 && a.every(Number.isFinite) && a.slice(0,8).every((x,j)=>x===check[j]) &&
      labels[status(a)+1]===r.window_signal && labels[status(b)+1]===r.short_window_signal;
    return {date:r.datestr,day:days[i],scope,a,b,u,valid,long:status(a),short:status(b)};
  });
}
type Point = ReturnType<typeof history>[number];
function distance(x: Point,y: Point) {
  return Math.abs(x.long-y.long)+Math.abs(x.short-y.short)+
    Math.abs(Math.log1p(x.b[0])-Math.log1p(y.b[0]))+
    [5,6,7].reduce((s,k)=>s+Math.abs(share(x.b,k)-share(y.b,k)),0);
}
export function scenario(h: Point[], i: number, conditional=true) {
  const x=h[i];
  if (!x || !x.valid) return null;
  const dates: number[]=[];
  for (let d=x.day+1;dates.length<5;d++) if ((d+4)%7%6!==0) dates.push(d);
  const remain=dates.map(d=>{
    let a=x.a;
    for(let j=i;j>=0 && h[j].day>=x.day-20;j--) if(h[j].day<d-20) a=add(a,h[j].u,-1);
    return a;
  });
  function path(batch: number[][]) {
    let acc=zero(), first=0;
    batch.forEach((v,k)=>{
      acc=add(acc,v);
      const delta=status(add(remain[k],acc))-x.long;
      if(!first && delta) first=Math.sign(delta)*(k+1);
    });
    return {first,acc};
  }
  const expiry=remain.map(a=>x.a[0]-a[0]);
  const out=path(dates.map(zero)).first;
  const avg=sum(h.slice(i-4,i+1).map(t=>t.u)).map(v=>v/5);
  const mean=path(dates.map(()=>avg)).first;
  const pool: {j:number, d:number}[]=[];
  for(let j=0;j+5<i;j++){
    const block=h.slice(j,j+6);
    if(!block.every(t=>t.valid && t.scope===x.scope)) continue;
    pool.push({j,d:conditional?distance(x,h[j]):0});
  }
  const samples=pool.sort((a,b)=>a.d-b.d || b.j-a.j).slice(0,conditional?20:pool.length);
  const info={expiry,out,mean,available:pool.length,used:samples.length};
  if(samples.length<15) return {...info,model:null};
  let mass=0;
  const paths=samples.map(({j,d})=>{
    mass+=1/(1+d);
    return {...path(h.slice(j+1,j+6).map(t=>t.u)),limit:mass};
  });
  let seed=x.day, total=zero();
  const freq=Array<number>(11).fill(0), sizes:number[]=[];
  for(let n=0;n<2000;n++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const r=mass*seed/4294967296;
    const p=paths.find(t=>r<t.limit)!;
    freq[p.first+5]++;
    sizes.push(p.acc[0]);
    total=add(total,p.acc);
  }
  sizes.sort((a,b)=>a-b);
  const up=freq.slice(6).reduce((a,b)=>a+b,0), down=2000-up-freq[5];
  const direction=up===down?0:Math.sign(up-down);
  let day=0, count=0;
  if(direction) while(count<Math.max(up,down)/2 && day<5) count+=freq[5+direction*(++day)];
  return {...info,model:{freq,up,down,day,low:sizes[199],high:sizes[1799],volume:total[0]/2000,
    shares:[7,6,5].map(k=>total[0]?share(total,k):null)}};
}
