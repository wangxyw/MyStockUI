// The stored triplet contains group-level statistics from the original alert close.
export function formatAlertHistoryMetrics(text: string): string {
  return text.replace(
    /胜\s*([+-]?\d+(?:\.\d+)?%)\s*均\s*([+-]?\d+(?:\.\d+)?%)\s*回\s*([+-]?\d+(?:\.\d+)?%)/g,
    (_, win, peak, drawdown) =>
      `报警起 240 自然日 · 收盘涨 ≥50% 占比 ${win} · 平均最高收盘涨幅 ${peak} · 收盘跌 ≥15% 占比 ${drawdown}`
  );
}
