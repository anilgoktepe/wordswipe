/**
 * Empty authoring template for one meaning language.
 *
 *   npm run pack:template -- <lang>            dry run: says what it would write
 *   npm run pack:template -- <lang> --write    writes content/packs/<lang>/
 *
 * Writes meta.json (status draft, licence unverified, source fields empty:
 * fill them in) and senses.csv (every core sense, English filled, meaning and
 * exampleTranslation empty).  Refuses to overwrite either file.
 */

import * as path from 'path';
import { MEANING_LANGS } from '../src/i18n/languages';
import { CORE } from '../src/content/core';
import { writeTemplate } from './lib/packPipeline';

const args = process.argv.slice(2);
const write = args.includes('--write');
const lang = args.find(a => !a.startsWith('--'));
const ROOT = path.join(__dirname, '..', 'content', 'packs');

if (!lang || !(MEANING_LANGS as readonly string[]).includes(lang)) {
  console.error(`usage: npm run pack:template -- <${MEANING_LANGS.join('|')}> [--write]`);
  process.exit(1);
}

if (!write) {
  console.log(`Dry run: would write ${path.join(ROOT, lang, 'meta.json')} and senses.csv (${CORE.senses.length} rows). Pass --write to create them.`);
  process.exit(0);
}

try {
  for (const p of writeTemplate(ROOT, lang)) console.log(`wrote ${p}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
