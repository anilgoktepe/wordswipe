/**
 * One-off: the German engineering fixture as authoring files, mechanically.
 *
 *   npx tsx scripts/export-fixture-sample.ts [--write]
 *
 * Output: content/packs/_fixture-sample/de/{meta.json,senses.csv}.  Status stays
 * 'fixture'.  It exists to exercise the pipeline end to end; it is not a
 * German pack and is never registered in the app.
 */

import * as fs from 'fs';
import * as path from 'path';
import { CORE } from '../src/content/core';
import { FIXTURE_DE } from '../src/content/packs/fixtures';
import { packToAuthoring, serializeMeta, serializeSenseRows } from './lib/packPipeline';

const dir = path.join(__dirname, '..', 'content', 'packs', '_fixture-sample', 'de');
const { meta, rows } = packToAuthoring(FIXTURE_DE, CORE);

if (!process.argv.includes('--write')) {
  console.log(`Dry run: would write ${dir}/meta.json and senses.csv (${rows.length} rows). Pass --write.`);
  process.exit(0);
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'meta.json'), serializeMeta(meta));
fs.writeFileSync(path.join(dir, 'senses.csv'), serializeSenseRows(rows));
console.log(`wrote ${dir} (${rows.length} rows)`);
