// CASHME - prezzi delle azioni (funzione serverless Vercel).
// Il browser non può chiamare direttamente Yahoo/Stooq (blocco CORS): lo fa questo piccolo server.
// Uso: /api/quote?symbols=NVDA,GME,AAPL  ->  {"prices":{"NVDA":{"p":180.5,"cur":"USD","src":"yahoo"}}}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function getJson(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function getText(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

async function yahoo(sym, host) {
  const y = sym.replace(/\./g, '-');
  const j = await getJson('https://' + host + '.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(y) + '?range=1d&interval=1d', 6000);
  const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
  const p = m && Number(m.regularMarketPrice);
  if (!(p > 0)) throw new Error('no price');
  return { p, cur: m.currency || 'USD', src: 'yahoo' };
}
async function stooq(sym) {
  const s = sym.toLowerCase().replace(/\./g, '-') + '.us';
  const txt = await getText('https://stooq.com/q/l/?s=' + encodeURIComponent(s) + '&f=sd2t2ohlcv&h&e=csv', 6000);
  const lines = txt.trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('no data');
  const head = lines[0].split(',').map((x) => x.trim().toLowerCase());
  const row = lines[1].split(',');
  const p = Number(row[head.indexOf('close')]);
  if (!(p > 0)) throw new Error('no price');
  return { p, cur: 'USD', src: 'stooq' };
}
async function nasdaq(sym) {
  for (const cls of ['stocks', 'etf']) {
    try {
      const j = await getJson('https://api.nasdaq.com/api/quote/' + encodeURIComponent(sym.replace(/\./g, '-')) + '/info?assetclass=' + cls, 6000);
      const p = parseFloat(String(j && j.data && j.data.primaryData && j.data.primaryData.lastSalePrice).replace(/[$,]/g, ''));
      if (p > 0) return { p, cur: 'USD', src: 'nasdaq' };
    } catch (e) {}
  }
  throw new Error('no price');
}
async function quote(sym, errs) {
  const steps = [['yahoo1', () => yahoo(sym, 'query1')], ['yahoo2', () => yahoo(sym, 'query2')], ['nasdaq', () => nasdaq(sym)], ['stooq', () => stooq(sym)]];
  for (const [name, fn] of steps) {
    try { return await fn(); } catch (e) { errs.push(name + ': ' + (e && e.message || 'errore')); }
  }
  throw new Error('nessuna fonte');
}

async function handle(req, res) {
  if (typeof fetch !== 'function') throw new Error('fetch non disponibile: versione di Node troppo vecchia (serve Node 18 o più recente)');
  const raw = String((req.query && req.query.symbols) || '');
  const syms = [...new Set(raw.split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.\-]{1,10}$/.test(s)))].slice(0, 40);
  if (!syms.length) { res.statusCode = 400; res.end(JSON.stringify({ error: 'symbols mancanti' })); return; }
  const prices = {}, errors = {};
  await Promise.all(syms.map(async (s) => { const er = []; try { prices[s] = await quote(s, er); } catch (e) { errors[s] = er; } }));
  const ok = Object.keys(prices).length > 0;
  if (ok) res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  res.statusCode = ok ? 200 : 502;
  res.end(JSON.stringify(ok ? { prices } : { prices, errors }));
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    await handle(req, res);
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: String((e && e.message) || e).slice(0, 200) }));
  }
};
