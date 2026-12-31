// Same date gates and quantile interpolation as Record1LowElasticity / Record2LowElasticity.
export function filterEnvironment(rows: {date: string; change: number}[], workdays: string[]) {
  const calendar = [...new Set(workdays)].sort();
  const last = calendar[calendar.length - 1];
  const five = rows.map((_, i) => i < 4 ? NaN :
    rows.slice(i - 4, i + 1).reduce((v, r) => v * (1 + r.change / 100), 1) - 1);
  return rows.map(({date}, i) => {
    if (i < 256) return { date, error: '历史不足 257 个交易日' };
    const window = rows.slice(i - 256, i + 1);
    const known = calendar.filter(d => d >= window[0].date && d <= date);
    if (known.some((d, j) => d !== window[j]?.date) || (date <= last && known[known.length - 1] !== date))
      return { date, error: '交易日历不连续' };
    if (window.some(r => !Number.isFinite(r.change))) return { date, error: '窗口内有交易日有效行情不足 4,000 只' };
    const history = five.slice(i - 252, i).sort((a, b) => a - b);
    const quantile = (p: number) => {
      const x = (history.length - 1) * p;
      const lo = Math.floor(x);
      return history[lo] + (history[Math.ceil(x)] - history[lo]) * (x - lo);
    };
    const today = five[i], low = quantile(0.1), high = quantile(0.9);
    const state = today < low ? 'weak' : today > high ? 'strong' : 'normal';
    const worst = window.slice(-5).reduce((a, b) => a.change < b.change ? a : b);
    const gate = (book: number, at: string) => {
      if (at < '2026-12-28') return '未上线';
      if (state === 'strong') return '不启用 · 极强保护';
      if (state === 'weak') {
        if (at < '2027-01-01') return '不启用 · 原极弱保护';
        if (book === 1 && worst.change <= -5) return '不启用 · 急跌保护';
      }
      return '启用';
    };
    return {
      date, state, low: low * 100, high: high * 100, change: today * 100,
      percentile: history.filter(v => v <= today).length * 100 / history.length,
      drop: Math.min(0, worst.change), worstDate: worst.change < 0 ? worst.date : null,
      rules: [1, 2].map(book => ({ then: gate(book, date), revised: gate(book, '2027-01-01') })),
    };
  });
}
