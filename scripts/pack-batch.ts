/**
 * Batch production of a meaning pack (scripts/lib/packBatch.ts).
 *
 *   npm run pack:batch -- split <lang> <workDir> [--size 200]
 *       → <workDir>/in-1.tsv … (English sense only, canonical order)
 *   npm run pack:batch -- apply <lang> <in.tsv> <out.tsv> --source <sourceId>
 *       → fills meaning, exampleTranslation and source in content/packs/<lang>/senses.csv
 *   npm run pack:batch -- fix <lang> <fix.tsv> --source <reviewSourceId>
 *   npm run pack:batch -- sheet <lang> <reviewDir> --name <Language> --phase <text> --date <YYYY-MM-DD>
 *           [--human <file.tsv>] [--false-friends <file.txt>] [--pilot <batchId>]
 *       → content/review/<lang>-<packVersion>.{csv,md} from <reviewDir>/review-<n>.tsv and fix-*.tsv
 *
 * The work directory holds generator and reviewer files; it is scratch, not
 * repo content.  Nothing here marks a row reviewed.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as B from './lib/packBatch';

const ROOT = path.join(__dirname, '..');
const USAGE = 'usage: npm run pack:batch -- split|apply|fix|sheet <lang> … (see scripts/pack-batch.ts)';
const die = (m: string): never => { console.error(`❌ ${m}`); process.exit(1); };

const [cmd, lang, ...rest] = process.argv.slice(2);
const flag = (n: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
const need = (n: string) => flag(n) ?? die(`--${n} is required\n${USAGE}`);
const pos = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')));
if (!cmd || !lang || !['split', 'apply', 'fix', 'sheet'].includes(cmd)) die(USAGE);
if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(lang)) die(`not a language code: ${lang}`);
const packDir = path.join(ROOT, 'content', 'packs', lang);
const csvPath = path.join(packDir, 'senses.csv');
if (!fs.existsSync(csvPath)) die(`${path.relative(ROOT, csvPath)} not found (npm run pack:template -- ${lang} --write)`);
const read = (p: string) => fs.readFileSync(p, 'utf8');
const packCsv = read(csvPath);
const coreCsv = read(path.join(ROOT, 'content', 'core', 'senses.csv'));

try {
  if (cmd === 'split') {
    const dir = pos[0] ?? die(USAGE);
    const batches = B.splitBatches(packCsv, coreCsv, Number(flag('size') ?? 200));
    fs.mkdirSync(dir, { recursive: true });
    batches.forEach((t, i) => fs.writeFileSync(path.join(dir, `in-${i + 1}.tsv`), t));
    console.log(`✅ ${batches.length} batch(es) → ${dir}/in-1..${batches.length}.tsv`);
  } else if (cmd === 'apply') {
    if (pos.length < 2) die(USAGE);
    const r = B.applyBatch(packCsv, read(pos[0]), read(pos[1]), { lang, source: need('source') });
    fs.writeFileSync(csvPath, r.csv);
    console.log(`✅ applied ${r.applied} rows; ${lang} now ${r.filled}/${r.total} filled`);
  } else if (cmd === 'fix') {
    if (pos.length < 1) die(USAGE);
    const r = B.applyFixes(packCsv, read(pos[0]), { lang, reviewSource: need('source') });
    fs.writeFileSync(csvPath, r.csv);
    console.log(`✅ applied ${r.applied} fixes`);
  } else {
    const dir = pos[0] ?? die(USAGE);
    const files = fs.readdirSync(dir);
    const meta = JSON.parse(read(path.join(packDir, 'meta.json')));
    const human: Record<string, string> = {};
    const hf = flag('human');
    if (hf) for (const l of read(hf).split('\n').filter(x => x.trim())) { const [id, q] = l.split('\t'); human[id] = q ?? ''; }
    const ff = flag('false-friends');
    const pilot = flag('pilot');
    const pilotPath = pilot ? path.join(ROOT, 'content', 'staging', pilot, `${lang}.csv`) : undefined;
    const sheet = B.buildReviewSheet({
      lang, langName: need('name'), packVersion: meta.packVersion, styleFile: `${lang}-style.md`, phase: need('phase'), date: need('date'),
      packCsv, coreCsv,
      reviews: files.filter(f => /^review-\d+\.tsv$/.test(f)).sort().map(f => read(path.join(dir, f))),
      fixes: files.filter(f => /^fix-[\w-]+\.tsv$/.test(f) && !/pilot/.test(f)).sort().map(f => read(path.join(dir, f))),
      human, falseFriends: ff ? read(ff).split(/[\s,]+/).filter(Boolean) : [],
      pilotCsv: pilotPath && fs.existsSync(pilotPath) ? read(pilotPath) : undefined, pilotBatch: pilot,
    });
    const base = path.join(ROOT, 'content', 'review', `${lang}-${String(meta.packVersion).replace(/^[^-]+(?:-[A-Z]{2})?-/, '').replace(/\./g, '-')}`);
    fs.writeFileSync(`${base}.csv`, sheet.csv);
    fs.writeFileSync(`${base}.md`, sheet.md);
    console.log(`✅ ${path.relative(ROOT, base)}.{csv,md}: ${JSON.stringify(sheet.counts)}`);
  }
} catch (e) {
  die(e instanceof Error ? e.message : String(e));
}
