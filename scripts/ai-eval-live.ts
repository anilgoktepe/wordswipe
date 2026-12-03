/**
 * scripts/ai-eval-live.ts — LIVE AI evaluation of the Sentence Builder chain.
 *
 *   ██  PAID.  MANUAL ONLY.  NEVER RUN IN CI.  ██
 *
 * Runs the real chain a learner goes through, end to end:
 *   local engine (analyzeSentenceLocal) → the screen's auto-analysis rule →
 *   local backend (server.ts: LanguageTool + model → strict merge → correction
 *   gate) → client merge (analyzeSentenceDetailed) → decideSentenceReward /
 *   decideCorrectionDisplay
 * on the synthetic cases in scripts/fixtures/ai-eval-set.json.
 *
 * ─── Spend control ─────────────────────────────────────────────────────────────
 *
 *   The backend is started with OPENAI_BASE_URL and LT_API_URL pointing at a
 *   counting proxy inside this process.  EVERY upstream OpenAI request —
 *   including the SDK's own retries — passes through it, and it refuses
 *   (HTTP 429, x-should-retry: false) once the request cap or the USD cap
 *   would be exceeded.  The USD check is made BEFORE forwarding, against the
 *   request's worst case (input estimated pessimistically at 3 chars/token,
 *   output at its full max-token limit).  A model without a price entry is
 *   refused.  A ledger file carries the totals across runs, so the caps hold
 *   for the whole evaluation, not per run.  The backend's own AI budget is
 *   also set to the cap as a second, independent limit.
 *
 *   The API key is read by the backend from .env as in production.  This
 *   script never reads it; the proxy forwards the Authorization header
 *   unchanged and never logs headers.  Backend output lines mentioning an
 *   API key are dropped before they are written to the log file.
 *
 *   LanguageTool: the public API (20 requests/IP/minute).  The proxy records
 *   every LT request and response separately from the model's — these are
 *   REAL LanguageTool results, never mocked — and cases are spaced so the
 *   backend's two LT calls per analysis stay well under the limit.
 *
 * ─── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   AI_EVAL_LIVE=1 node_modules/.bin/tsx --require ./scripts/support/react-native-shim.cjs \
 *     scripts/ai-eval-live.ts --phase baseline --split dev \
 *     --max-requests 16 --ledger /private/tmp/ai-eval/ledger.json --out /private/tmp/ai-eval
 *
 *   Options: --ids d01,d07  --model gpt-6-luna  --repeat 2  --split dev|holdout|all
 *            --total-requests 60  --total-usd 1   (caps over the whole ledger)
 *            --serve 8787   no cases: keep the backend up on that port for the
 *                           Simulator until SIGINT/SIGTERM; its model requests go
 *                           through the same proxy, caps and ledger.  Detailed
 *                           analysis is Premium-only since Sprint 6: the app
 *                           needs a verified Sandbox purchase, and the Apple
 *                           credentials for that come from .env, not from here
 *
 *   Premium: each case's request carries the token of its own seeded
 *   subscription (support/paidAiTestKit.ts → seededPremium; secret and database
 *   owned by this process), so the server's paid gate is passed, not removed.
 *
 *   Output: <out>/<phase>.json — per-case records (local result, backend
 *   response, every OpenAI and LT exchange with tokens, cost and latency,
 *   final verdict / XP / correction shown) and summary metrics.
 */

import * as http  from 'http';
import * as https from 'https';
import * as fs    from 'fs';
import * as path  from 'path';
import { spawn }  from 'child_process';
import type { AddressInfo } from 'net';
import { prepare, finalOutcome, CLIENT_TIMEOUT_MS } from './support/ai-eval-chain';
import { seededPremium } from './support/paidAiTestKit';

if (process.env.AI_EVAL_LIVE !== '1') {
  console.error('ai-eval-live: refusing to run without AI_EVAL_LIVE=1 (this script makes PAID API calls).');
  process.exit(2);
}

// ─── Arguments ─────────────────────────────────────────────────────────────────

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const PHASE          = arg('phase');
const SPLIT          = arg('split', 'dev')!;
const IDS            = arg('ids')?.split(',').map(s => s.trim()).filter(Boolean);
const MODEL          = arg('model');
const REPEAT         = Number(arg('repeat', '1'));
const MAX_REQUESTS   = Number(arg('max-requests'));
const TOTAL_REQUESTS = Number(arg('total-requests', '60'));
const TOTAL_USD      = Number(arg('total-usd', '1'));
const LEDGER         = arg('ledger');
const OUT            = arg('out');
const SERVE          = arg('serve');
if (!PHASE || !LEDGER || !OUT || !(MAX_REQUESTS > 0) || !(REPEAT >= 1)) {
  console.error('ai-eval-live: --phase, --ledger, --out and --max-requests are required.');
  process.exit(2);
}

// ─── Prices (USD per 1M tokens) — developers.openai.com/api/docs/pricing, 2026-12-01 ─

const PRICES: Array<{ prefix: string; input: number; cachedInput: number; output: number }> = [
  { prefix: 'gpt-4o-mini', input: 0.15, cachedInput: 0.075, output: 0.60 },
  { prefix: 'gpt-6-luna',  input: 0.10, cachedInput: 0.01,  output: 0.50 },
];
function priceFor(model: string) {
  return PRICES.find(p => model === p.prefix || model.startsWith(`${p.prefix}-`)) ?? null;
}

// ─── Ledger (persisted after every counted request) ────────────────────────────

interface Ledger { requests: number; usd: number; refusals: number; runs: Array<{ phase: string; requests: number; usd: number; at: string }> }
const ledger: Ledger = fs.existsSync(LEDGER)
  ? JSON.parse(fs.readFileSync(LEDGER, 'utf8'))
  : { requests: 0, usd: 0, refusals: 0, runs: [] };
const saveLedger = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));

const requestCap = Math.min(MAX_REQUESTS, TOTAL_REQUESTS - ledger.requests);
if (requestCap <= 0) {
  console.error(`ai-eval-live: request budget exhausted (${ledger.requests}/${TOTAL_REQUESTS}).`);
  process.exit(3);
}
const runStart = { requests: ledger.requests, usd: ledger.usd };

// ─── Counting proxy ────────────────────────────────────────────────────────────

interface OpenAiExchange {
  caseId: string; rep: number; status: number; latencyMs: number; model: string;
  promptTokens: number; cachedTokens: number; completionTokens: number; reasoningTokens: number;
  usd: number; finishReason: string | null; content: string | null; refused?: string;
  /** What the backend asked for, and what OpenAI says answered (response body `model`). */
  requestedModel?: string; upstreamModel?: string | null; reasoningEffort?: string | null;
}
interface LtExchange { caseId: string; rep: number; text: string; status: number; latencyMs: number; at: number; body: unknown }

let current = { caseId: '-', rep: 0 };
const openaiLog: OpenAiExchange[] = [];
const ltLog: LtExchange[] = [];
let capHit: string | null = null;

/** Masks anything that looks like an API key, even a partially masked one. */
function redact(text: string): string {
  return text.replace(/\b(sk|rk)-[A-Za-z0-9_*.\-]{4,}/g, '$1-[redacted]');
}

function refuse(res: http.ServerResponse, reason: string): void {
  capHit = reason;
  ledger.refusals++;
  saveLedger();
  openaiLog.push({ ...current, status: 429, latencyMs: 0, model: '', promptTokens: 0, cachedTokens: 0,
    completionTokens: 0, reasoningTokens: 0, usd: 0, finishReason: null, content: null, refused: reason });
  res.writeHead(429, { 'content-type': 'application/json', 'x-should-retry': 'false' });
  res.end(JSON.stringify({ error: { message: `eval cap: ${reason}`, type: 'eval_cap' } }));
}

function forward(
  host: string, upstreamPath: string, req: http.IncomingMessage, body: Buffer,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const headers: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || ['host', 'connection', 'content-length', 'accept-encoding'].includes(k)) continue;
    headers[k] = v;
  }
  headers['host'] = host;
  headers['accept-encoding'] = 'identity';
  headers['content-length'] = String(body.length);
  return new Promise((resolve, reject) => {
    const up = https.request({ host, path: upstreamPath, method: req.method, headers }, r => {
      const chunks: Buffer[] = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => resolve({ status: r.statusCode ?? 502, headers: r.headers, body: Buffer.concat(chunks) }));
      r.on('error', reject);
    });
    up.on('error', reject);
    up.end(body);
  });
}

async function handleOpenAi(req: http.IncomingMessage, res: http.ServerResponse, body: Buffer): Promise<void> {
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(body.toString('utf8')); } catch { /* refused below */ }
  const model = String(parsed.model ?? '');
  const price = priceFor(model);
  if (!price) return refuse(res, `no price entry for model "${model}"`);
  if (ledger.requests >= runStart.requests + requestCap) return refuse(res, 'request cap');
  const maxOut   = Number(parsed.max_completion_tokens ?? parsed.max_tokens ?? 4096);
  const worstUsd = (Math.ceil(body.length / 3) * price.input + maxOut * price.output) / 1e6;
  if (ledger.usd + worstUsd > TOTAL_USD) return refuse(res, 'usd cap');

  ledger.requests++;           // counted BEFORE forwarding — it may be billed
  ledger.usd += worstUsd;      // reserve the worst case; corrected below
  saveLedger();

  const t0 = Date.now();
  let up: Awaited<ReturnType<typeof forward>>;
  try {
    up = await forward('api.openai.com', req.url!, req, body);
  } catch {
    openaiLog.push({ ...current, status: 502, latencyMs: Date.now() - t0, model, requestedModel: model, promptTokens: 0, cachedTokens: 0,
      completionTokens: 0, reasoningTokens: 0, usd: worstUsd, finishReason: null, content: null });
    res.writeHead(502, { 'content-type': 'application/json', 'x-should-retry': 'false' });
    res.end(JSON.stringify({ error: { message: 'eval proxy: upstream unreachable' } }));
    return;
  }
  const latencyMs = Date.now() - t0;

  let json: any = null;
  try { json = JSON.parse(up.body.toString('utf8')); } catch { /* non-JSON */ }
  const u = json?.usage;
  let usd = worstUsd;          // keep the reservation when usage is unknown
  const promptTokens     = Number(u?.prompt_tokens ?? 0);
  const cachedTokens     = Number(u?.prompt_tokens_details?.cached_tokens ?? 0);
  const completionTokens = Number(u?.completion_tokens ?? 0);
  const reasoningTokens  = Number(u?.completion_tokens_details?.reasoning_tokens ?? 0);
  if (u) {
    usd = ((promptTokens - cachedTokens) * price.input + cachedTokens * price.cachedInput + completionTokens * price.output) / 1e6;
  } else if (up.status >= 400) {
    usd = 0;                   // a rejected request returns no usage and is not billed
  }
  ledger.usd += usd - worstUsd;
  saveLedger();
  openaiLog.push({
    ...current, status: up.status, latencyMs, model: String(json?.model ?? model),
    requestedModel: model, upstreamModel: typeof json?.model === 'string' ? json.model : null,
    reasoningEffort: typeof parsed.reasoning_effort === 'string' ? parsed.reasoning_effort : null,
    promptTokens, cachedTokens, completionTokens, reasoningTokens, usd,
    finishReason: json?.choices?.[0]?.finish_reason ?? null,
    // An error body (e.g. 401) can quote part of the key: redacted before it is kept.
    content: json?.choices?.[0]?.message?.content ?? (up.status >= 400 ? redact(`[HTTP ${up.status}] ${String(json?.error?.message ?? '').slice(0, 300)}`) : null),
  });

  res.writeHead(up.status, { 'content-type': String(up.headers['content-type'] ?? 'application/json') });
  res.end(up.body);
}

async function handleLt(req: http.IncomingMessage, res: http.ServerResponse, body: Buffer): Promise<void> {
  const text = new URLSearchParams(body.toString('utf8')).get('text') ?? '';
  const t0 = Date.now();
  try {
    const up = await forward('api.languagetool.org', '/v2/check', req, body);
    let parsed: unknown = null;
    try { parsed = JSON.parse(up.body.toString('utf8')); } catch { /* keep null */ }
    ltLog.push({ ...current, text, status: up.status, latencyMs: Date.now() - t0, at: t0, body: parsed });
    res.writeHead(up.status, { 'content-type': String(up.headers['content-type'] ?? 'application/json') });
    res.end(up.body);
  } catch {
    ltLog.push({ ...current, text, status: 502, latencyMs: Date.now() - t0, at: t0, body: null });
    res.writeHead(502).end();
  }
}

const proxy = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  if (req.url?.startsWith('/v1/')) return handleOpenAi(req, res, body);
  if (req.url?.startsWith('/lt'))  return handleLt(req, res, body);
  res.writeHead(404).end();
});

// ─── Run ───────────────────────────────────────────────────────────────────────

interface EvalCase {
  id: string; split: string; category: string; targetWord: string; userLevel: string; sentence: string;
  expect: { outcome: 'success' | 'fail'; verdicts: string[]; correction: string[] | null; mustMention: string[] };
}

const CASE_SPACING_MS = 7_000;   // ≤ 2 LT calls per case → ≤ ~17 LT requests/minute
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main(): Promise<void> {
  const set   = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/ai-eval-set.json'), 'utf8'));
  const cases = SERVE ? [] : (set.cases as EvalCase[]).filter(c => (IDS ? IDS.includes(c.id) : (SPLIT === 'all' || c.split === SPLIT)));
  if (!SERVE && cases.length === 0) throw new Error('no cases selected');
  fs.mkdirSync(OUT!, { recursive: true });

  await new Promise<void>(r => proxy.listen(0, '127.0.0.1', r));
  const proxyPort = (proxy.address() as AddressInfo).port;

  const apiPort = SERVE ? Number(SERVE) : 18000 + Math.floor(Math.random() * 1000);
  // Cases only; --serve leaves the paid gate to the app's own Premium session.
  const premium = SERVE ? null : seededPremium();
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    NODE_ENV:              'development',
    PORT:                  String(apiPort),
    OPENAI_BASE_URL:       `http://127.0.0.1:${proxyPort}/v1`,
    LT_API_URL:            `http://127.0.0.1:${proxyPort}/lt`,
    DISABLE_RATE_LIMIT:    'true',
    REQUEST_LOG:           'false',
    AI_DAILY_GLOBAL_LIMIT: String(requestCap),
    AI_DAILY_CLIENT_LIMIT: String(requestCap),
    ...(MODEL ? { OPENAI_MODEL: MODEL } : {}),
    ...(premium ? premium.env : {}),
  };
  const serverLog = fs.createWriteStream(path.join(OUT!, `${PHASE}.server.log`));
  const server = spawn(path.join(process.cwd(), 'node_modules/.bin/tsx'), ['server.ts'], {
    cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Whole lines only (a chunk can end mid-line), and never a line about a key.
  const keeper = () => {
    let rest = '';
    return (buf: Buffer) => {
      const lines = (rest + buf.toString('utf8')).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        if (line && !/API_KEY/i.test(line)) serverLog.write(redact(line) + '\n');
      }
    };
  };
  server.stdout!.on('data', keeper());
  server.stderr!.on('data', keeper());

  process.on('exit', () => server.kill('SIGTERM'));

  const base = `http://127.0.0.1:${apiPort}`;
  const realFetch = globalThis.fetch;
  const records: any[] = [];
  let lastStart = 0;

  try {
    for (let i = 0; ; i++) {
      try { if ((await realFetch(`${base}/health`)).ok) break; } catch { /* starting */ }
      if (i >= 80) throw new Error('backend did not start');
      await sleep(250);
    }

    if (SERVE) {
      // The Simulator talks to this backend.  Its model requests still pass
      // the counting proxy, the caps and the ledger; nothing else runs.
      current = { caseId: 'serve', rep: 0 };
      console.log(`serving on http://localhost:${apiPort} — at most ${requestCap} model requests; SIGINT/SIGTERM stops`);
      await new Promise<void>(r => { process.once('SIGINT', () => r()); process.once('SIGTERM', () => r()); });
    }

    outer:
    for (const c of cases) {
      for (let rep = 0; rep < REPEAT; rep++) {
        current = { caseId: c.id, rep };
        const prepared = prepare(c);
        const { local, auto } = prepared;

        let backendJson: any = null;
        let backendLatencyMs: number | null = null;
        if (auto) {
          const wait = lastStart + CASE_SPACING_MS - Date.now();
          if (wait > 0) await sleep(wait);
          lastStart = Date.now();
          const before = ledger.requests;
          const t0 = Date.now();
          const r = await realFetch(`${base}/api/sentence-analysis/detailed`, {
            method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${premium!.token()}` },
            body: JSON.stringify(prepared.request),
          });
          backendLatencyMs = Date.now() - t0;
          backendJson = await r.json();
          if (r.status !== 200) throw new Error(`backend HTTP ${r.status}: ${JSON.stringify(backendJson).slice(0, 200)}`);
          // Safety: a backend call must have gone through the proxy.  If it
          // did not, spend is uncounted — stop at once.
          if (ledger.requests === before && !capHit) throw new Error('backend reached no counted model request — proxy bypass suspected, aborting');
        }

        const final  = await finalOutcome(c, prepared, backendJson, backendLatencyMs);
        const openai = openaiLog.filter(e => e.caseId === c.id && e.rep === rep);
        records.push({
          id: c.id, split: c.split, category: c.category, rep, targetWord: c.targetWord, userLevel: c.userLevel, sentence: c.sentence, expect: c.expect,
          local: { status: local.status, usedTargetWord: local.usedTargetWord, targetWordMode: local.targetWordMode,
                   feedbackTr: local.feedbackTr, correctedSentence: local.correctedSentence,
                   issues: local.issues.map(i => ({ type: i.type, severity: i.severity, messageTr: i.messageTr })) },
          localAnalysis: prepared.request.localAnalysis, auto, backendLatencyMs, clientTimedOut: final.clientTimedOut, backend: backendJson,
          openai, lt: ltLog.filter(e => e.caseId === c.id && e.rep === rep),
          final,
        });
        const last = records[records.length - 1];
        console.log(`${c.id}#${rep} ${c.category.padEnd(26)} exp=${c.expect.outcome.padEnd(7)} ` +
          `final=${String(last.final.verdict ?? local.status).padEnd(10)} xp=${String(last.final.xp).padStart(2)} ` +
          `ai=${auto ? 'y' : 'n'} ${backendLatencyMs ?? '-'}ms req=${openai.length} corr=${last.final.correctionShown ? 'y' : 'n'}`);
        if (capHit) { console.log(`STOP: ${capHit}`); break outer; }
      }
    }
  } finally {
    server.kill('SIGTERM');
    premium?.close();
    proxy.close();
    serverLog.end();
    ledger.runs.push({ phase: PHASE!, requests: ledger.requests - runStart.requests, usd: ledger.usd - runStart.usd, at: new Date().toISOString() });
    saveLedger();
    const summary = summarize(records);
    fs.writeFileSync(path.join(OUT!, `${PHASE}.json`), JSON.stringify({ phase: PHASE, model: MODEL ?? 'default', clientTimeoutMs: CLIENT_TIMEOUT_MS, summary, records, lt: ltLog,
      ...(SERVE ? { openai: openaiLog } : {}) }, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    console.log(`ledger: ${ledger.requests}/${TOTAL_REQUESTS} requests, $${ledger.usd.toFixed(4)}/${TOTAL_USD} (this run: ${ledger.requests - runStart.requests} requests)`);
  }
}

// ─── Metrics ───────────────────────────────────────────────────────────────────

function norm(s: string): string {
  return s.toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
}

export function summarize(records: any[]) {
  const n = records.length;
  const exp = (o: string) => records.filter(r => r.expect.outcome === o);
  const falseAccept = exp('fail').filter(r => r.final.xp > 0).map(r => r.id);
  const falseReject = exp('success').filter(r => r.final.xp === 0).map(r => r.id);
  const verdictMiss = records.filter(r => !r.expect.verdicts.includes(r.final.verdict ?? (r.local.status === 'fail' ? (r.local.usedTargetWord ? 'FLAWED' : 'REJECTED') : 'none'))).map(r => r.id);
  const shown = records.filter(r => r.final.correctionShown);
  const corrUnmatched = shown.filter(r => {
    const pats: string[] = r.expect.correction ?? [];
    return !pats.some(p => new RegExp(p, 'i').test(norm(r.final.correctionShown)));
  }).map(r => r.id);
  const lat = records.map(r => r.backendLatencyMs).filter((x: number | null): x is number => x !== null).sort((a, b) => a - b);
  const pct = (p: number) => lat.length ? lat[Math.min(lat.length - 1, Math.ceil(p * lat.length) - 1)] : null;
  const calls = records.flatMap(r => r.openai).filter((e: OpenAiExchange) => !e.refused);
  const ok = calls.filter((e: OpenAiExchange) => e.status === 200);
  const sum = (f: (e: OpenAiExchange) => number) => ok.reduce((a: number, e: OpenAiExchange) => a + f(e), 0);
  return {
    cases: n,
    analyses: lat.length,
    falseAccept, falseReject, verdictMiss,
    correctionsShown: shown.length,
    correctionsNotMatchingExpectation: corrUnmatched,
    fallbackServed: records.filter(r => r.auto && r.final.verified === false).map(r => r.id),
    clientTimeouts: records.filter(r => r.clientTimedOut).map(r => r.id),
    latencyMs: { mean: lat.length ? Math.round(lat.reduce((a: number, b: number) => a + b, 0) / lat.length) : null, p50: pct(0.5), p95: pct(0.95), max: lat[lat.length - 1] ?? null },
    upstreamRequests: calls.length,
    requestedModels: [...new Set(calls.map((e: OpenAiExchange) => e.requestedModel))],
    upstreamModels:  [...new Set(calls.map((e: OpenAiExchange) => e.upstreamModel))],
    upstreamErrors: calls.filter((e: OpenAiExchange) => e.status !== 200).length,
    tokens: { promptAvg: ok.length ? Math.round(sum(e => e.promptTokens) / ok.length) : null,
              cachedAvg: ok.length ? Math.round(sum(e => e.cachedTokens) / ok.length) : null,
              completionAvg: ok.length ? Math.round(sum(e => e.completionTokens) / ok.length) : null,
              reasoningAvg: ok.length ? Math.round(sum(e => e.reasoningTokens) / ok.length) : null },
    usd: { total: Number(calls.reduce((a: number, e: OpenAiExchange) => a + e.usd, 0).toFixed(6)),
           perAnalysis: ok.length ? Number((sum(e => e.usd) / ok.length).toFixed(6)) : null },
    ltRequests: records.reduce((a: number, r: any) => a + r.lt.length, 0),
    ltErrors: records.reduce((a: number, r: any) => a + r.lt.filter((e: LtExchange) => e.status !== 200).length, 0),
  };
}

main().catch(err => {
  console.error('ai-eval-live failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
