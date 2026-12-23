// ─── Batch production tools for a meaning pack (Phase 3B.2.4) ────────────────
//
// The steps the es / pt-BR / fr packs were produced with, kept so the next
// language does not rebuild them from a scratch folder:
//
//   split  — the pack's rows in canonical order, cut into batches of the
//            English sense only (senseId, lemma, POS, core gloss, example).
//            No other pack's text is read, so nothing can be chain-translated.
//   apply  — one generated batch (senseId \t meaning \t exampleTranslation),
//            checked against its input batch (same ids, same order).
//   fix    — review fixes (senseId \t meaning|example \t value \t note); a
//            meaning fix moves the row source to the review id, an example fix
//            records its source in notes (the pack has one source column).
//   sheet  — the human review sheet (CSV + Markdown) from the review files.
//
// Every function is pure (text in, text out) and throws on a bad input, so a
// rejected batch leaves senses.csv untouched.  None of them marks a row
// reviewed: that stays a human's name in the pack (pack:validate).

import { parseCsv, toCsv } from './packPipeline';

const lines = (t: string) => t.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim() !== '');

/** NFC, ASCII apostrophe; French also gets U+202F before ? ! ; : (content/review/fr-style.md). */
export function typography(lang: string, s: string): string {
  let out = s.normalize('NFC').replace(/\u2019/g, "'");
  if (lang === 'fr') out = out.replace(/ ([?!;:])/g, '\u202F$1');
  return out;
}

function checkValue(lang: string, id: string, field: string, v: string): void {
  if (!v.trim()) throw new Error(`${id}: empty ${field}`);
  if (/\t/.test(v)) throw new Error(`${id}: tab in ${field}`);
  if (/ {2,}/.test(v) || v !== v.trim()) throw new Error(`${id}: spacing in ${field}`);
  if (lang === 'fr' && /[\p{L}][?!;:]/u.test(v)) throw new Error(`${id}: missing space before ? ! ; : in ${field}`);
}

interface Table { head: string[]; rows: string[][]; col: (n: string) => number }
function table(csv: string): Table {
  const [head, ...rows] = parseCsv(csv);
  const col = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new Error(`senses.csv has no ${n} column`); return i; };
  return { head, rows, col };
}

/** Input batches (TSV text, one per batch) in the pack's row order. */
export function splitBatches(packCsv: string, coreCsv: string, size = 200): string[] {
  const t = table(packCsv);
  const core = parseCsv(coreCsv);
  const ci = (n: string) => core[0].indexOf(n);
  const gloss = new Map(core.slice(1).map(r => [`s${r[ci('id')]}`, r[ci('gloss')]]));
  const [cId, cW, cP, cE] = ['senseId', 'word', 'partOfSpeech', 'example'].map(t.col);
  const out: string[] = [];
  for (let i = 0; i < t.rows.length; i += size) {
    out.push(t.rows.slice(i, i + size).map(r => {
      const g = gloss.get(r[cId]);
      if (g === undefined) throw new Error(`${r[cId]} is not in content/core/senses.csv`);
      return [r[cId], r[cW], r[cP], g, r[cE]].join('\t');
    }).join('\n') + '\n');
  }
  return out;
}

/** Applies one generated batch; the output must list the input's ids in the same order. */
export function applyBatch(packCsv: string, inTsv: string, outTsv: string, o: { lang: string; source: string }): { csv: string; applied: number; filled: number; total: number } {
  const t = table(packCsv);
  const [cId, cM, cE, cS] = ['senseId', 'meaning', 'exampleTranslation', 'source'].map(t.col);
  const want = lines(inTsv).map(l => l.split('\t')[0]);
  const got = lines(outTsv).map(l => l.split('\t'));
  if (got.length !== want.length) throw new Error(`batch has ${got.length} rows, want ${want.length}`);
  const seen = new Set<string>();
  got.forEach((g, i) => {
    if (g.length !== 3) throw new Error(`line ${i + 1}: ${g.length} columns, want 3`);
    if (g[0] !== want[i]) throw new Error(`line ${i + 1}: ${g[0]}, want ${want[i]}`);
    if (seen.has(g[0])) throw new Error(`duplicate ${g[0]}`);
    seen.add(g[0]);
  });
  const byId = new Map(t.rows.map(r => [r[cId], r]));
  const updates = got.map(([id, m, e]) => {
    const r = byId.get(id);
    if (!r) throw new Error(`${id} is not in the pack`);
    const mv = typography(o.lang, m), ev = typography(o.lang, e);
    checkValue(o.lang, id, 'meaning', mv);
    checkValue(o.lang, id, 'example', ev);
    return { r, mv, ev };
  });
  for (const { r, mv, ev } of updates) { r[cM] = mv; r[cE] = ev; r[cS] = o.source; }
  return { csv: toCsv([t.head, ...t.rows]), applied: got.length, filled: t.rows.filter(r => r[cM] !== '').length, total: t.rows.length };
}

/** Applies review fixes: senseId \t meaning|example \t value \t note. */
export function applyFixes(packCsv: string, fixTsv: string, o: { lang: string; reviewSource: string }): { csv: string; applied: number } {
  const t = table(packCsv);
  const [cId, cM, cE, cS, cN] = ['senseId', 'meaning', 'exampleTranslation', 'source', 'notes'].map(t.col);
  const byId = new Map(t.rows.map(r => [r[cId], r]));
  const todo = lines(fixTsv).map(l => {
    const [id, field, value, note = ''] = l.split('\t');
    const r = byId.get(id);
    if (!r) throw new Error(`unknown ${id}`);
    if (field !== 'meaning' && field !== 'example') throw new Error(`${id}: field ${field}, want meaning or example`);
    const v = typography(o.lang, value ?? '');
    checkValue(o.lang, id, field, v);
    return { r, field, v, note: note.trim() };
  });
  for (const { r, field, v, note } of todo) {
    if (field === 'meaning') { r[cM] = v; r[cS] = o.reviewSource; } else r[cE] = v;
    const add = `${field === 'example' ? `exampleTranslation source: ${o.reviewSource}; ` : ''}${note}`.trim().replace(/;$/, '');
    if (add && !r[cN].includes(add)) r[cN] = r[cN] ? `${r[cN]}; ${add}` : add;
  }
  return { csv: toCsv([t.head, ...t.rows]), applied: todo.length };
}

export interface SheetInput {
  lang: string; langName: string; packVersion: string; styleFile: string; phase: string; date: string;
  packCsv: string; coreCsv: string;
  /** Review TSV texts: senseId \t OK|MINOR|FIX|REJECT \t field \t suggestion \t issue (OK rows may be omitted). */
  reviews: string[];
  /** Applied fix TSV texts (senseId first): these rows are priority 1. */
  fixes: string[];
  /** Open questions for a human, by senseId. */
  human: Record<string, string>;
  /** Rows on the false-friend watch list. */
  falseFriends: string[];
  /** Staged pilot rows of this language, listed when they carry a note. */
  pilotCsv?: string; pilotBatch?: string;
}

const SHEET_COLUMNS = ['priority', 'senseId', 'word', 'partOfSpeech', 'gloss', 'example', 'meaning', 'exampleTranslation', 'source', 'aiReviewVerdict', 'aiReviewIssue', 'notes', 'humanDecision', 'humanMeaning', 'humanExampleTranslation', 'reviewer', 'reviewedAt', 'humanNotes'];

/** The human review sheet: every row, the ones needing a decision first.  Changes nothing by itself. */
export function buildReviewSheet(s: SheetInput): { csv: string; md: string; counts: Record<string, number> } {
  const t = table(s.packCsv);
  const [cId, cW, cP, cX, cM, cE, cS, cN] = ['senseId', 'word', 'partOfSpeech', 'example', 'meaning', 'exampleTranslation', 'source', 'notes'].map(t.col);
  const core = parseCsv(s.coreCsv);
  const gloss = new Map(core.slice(1).map(r => [`s${r[core[0].indexOf('id')]}`, r[core[0].indexOf('gloss')]]));
  const verdict = new Map<string, string>(), issue = new Map<string, string>();
  for (const txt of s.reviews) for (const l of lines(txt)) {
    const c = l.split('\t');
    if (c.length < 2) continue;
    verdict.set(c[0], c[1].toLowerCase());
    if (c[4]) issue.set(c[0], c[4]);
  }
  const fixed = new Set(s.fixes.flatMap(f => lines(f).map(l => l.split('\t')[0])));
  const key = (m: string) => m.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const groups = new Map<string, string[]>();
  for (const r of t.rows) if (r[cM]) groups.set(key(r[cM]), [...(groups.get(key(r[cM])) ?? []), r[cId]]);
  const shared = [...groups].filter(([, v]) => v.length > 1);
  const inShared = new Set(shared.flatMap(([, v]) => v));
  const ff = new Set(s.falseFriends);
  const prio = (id: string) =>
    fixed.has(id) ? '1-fixed'
      : s.human[id] !== undefined || ['minor', 'fix', 'reject'].includes(verdict.get(id) ?? '') ? '2-open'
      : inShared.has(id) ? '3-shared-meaning'
      : ff.has(id) ? '4-false-friend'
      : '5-routine';
  const order = new Map(t.rows.map((r, i) => [r[cId], i]));
  const out = t.rows.map(r => {
    const id = r[cId];
    const q = s.human[id];
    const iss = [issue.get(id), q !== undefined ? `open question: ${q}` : ''].filter(Boolean).join('; ');
    return { prio: prio(id), id, row: [prio(id), id, r[cW], r[cP], gloss.get(id) ?? '', r[cX], r[cM], r[cE], r[cS], verdict.get(id) ?? 'ok', iss, r[cN], '', '', '', '', '', ''] };
  }).sort((a, b) => a.prio.localeCompare(b.prio) || order.get(a.id)! - order.get(b.id)!);
  const counts: Record<string, number> = {};
  for (const o of out) counts[o.prio] = (counts[o.prio] ?? 0) + 1;
  const vc: Record<string, number> = { ok: 0, minor: 0, fix: 0, reject: 0 };
  for (const r of t.rows) vc[verdict.get(r[cId]) ?? 'ok']++;
  const esc = (x: string) => x.replace(/\|/g, '\\|');
  const md = [
    `# Human review sheet — ${s.langName} (${s.lang}) pack \`${s.packVersion}\`, core 3`, '',
    `Generated in ${s.phase} (${s.date}) from \`content/packs/${s.lang}/senses.csv\` by \`npm run pack:batch -- sheet\`. **No row has human review.** Every meaning and example translation was AI-written in batches from the English sense only and independently AI-reviewed; every changed row was AI re-checked after the fix (still not human review). This sheet changes nothing by itself: decisions are copied into the pack by hand, and a row becomes \`reviewed\` only with a real reviewer's name (AI names are refused by \`pack:validate\`).`, '',
    `Standard: see [\`${s.styleFile}\`](${s.styleFile}).`, '',
    '## Priorities', '', '| Priority | Rows | What to check |', '|---|---|---|',
    `| 1-fixed | ${counts['1-fixed'] ?? 0} | Changed by the coordinator after the AI review: confirm the new value |`,
    `| 2-open | ${counts['2-open'] ?? 0} | AI review MINOR kept, or an open question: decide |`,
    `| 3-shared-meaning | ${counts['3-shared-meaning'] ?? 0} | Meaning shared with another sense (quiz keeps them apart): is a more specific word better? |`,
    `| 4-false-friend | ${counts['4-false-friend'] ?? 0} | English–${s.langName} false-friend risk, checked by generator and reviewer |`,
    `| 5-routine | ${counts['5-routine'] ?? 0} | Spot-check |`, '',
    `AI review verdicts (whole pack, before fixes): ok ${vc.ok}, minor ${vc.minor}, fix ${vc.fix}, reject ${vc.reject}.`, '',
    '## Rows in priority 1–2', '', '| priority | senseId | word | meaning | example translation | AI issue / open question |', '|---|---|---|---|---|---|',
    ...out.filter(o => o.prio < '3').map(o => `| ${o.prio} | ${o.id} | ${o.row[2]} | ${esc(o.row[6])} | ${esc(o.row[7])} | ${esc(o.row[10] || o.row[11])} |`),
    '', `## Shared meanings (${shared.length} groups)`, '',
    'The quiz and Word Match never put two senses of one group in the same question or round; a more specific word removes the restriction.', '',
    '| meaning | senses |', '|---|---|',
    ...shared.map(([k, v]) => `| ${esc(k)} | ${v.join(', ')} |`),
  ];
  if (s.pilotCsv) {
    const p = table(s.pilotCsv);
    const [pI, pW, pM, pE, pN] = ['senseId', 'word', 'meaning', 'exampleTranslation', 'notes'].map(p.col);
    const noted = p.rows.filter(r => r[pN] || s.human[r[pI]] !== undefined);
    md.push('', `## Staged ${s.pilotBatch ?? 'pilot'} (${p.rows.length} rows, not in the pack)`, '',
      `Written and reviewed the same way; staged only, not promoted. The batch sheet [\`${s.pilotBatch}.md\`](${s.pilotBatch}.md) shows every ${s.lang} value; these rows carry an AI-review note or an open question:`, '',
      '| senseId | word | meaning | example translation | note |', '|---|---|---|---|---|',
      ...noted.map(r => `| ${r[pI]} | ${r[pW]} | ${esc(r[pM])} | ${esc(r[pE])} | ${esc([r[pN], s.human[r[pI]] ? `open question: ${s.human[r[pI]]}` : ''].filter(Boolean).join('; '))} |`));
  }
  return { csv: toCsv([SHEET_COLUMNS, ...out.map(o => o.row)]), md: md.join('\n') + '\n', counts };
}
