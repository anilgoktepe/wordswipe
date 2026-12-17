/**
 * Validate one authoring pack directory (meta.json + senses.csv).
 *
 *   npm run pack:validate -- content/packs/<lang>
 *
 * Prints the stats and every issue grouped by code; exits 1 on any error.
 * Warnings never fail the run.  See scripts/lib/packPipeline.ts for the checks.
 */

import * as path from 'path';
import { checkPackFiles, formatReport, loadPackDir } from './lib/packPipeline';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: npm run pack:validate -- <pack directory>');
  process.exit(1);
}

let files: ReturnType<typeof loadPackDir>;
try {
  files = loadPackDir(path.resolve(dir));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}

const result = checkPackFiles(files.metaText, files.csvText, undefined, path.resolve(dir));
console.log(formatReport(result).join('\n'));
process.exit(result.errors.length > 0 ? 1 : 0);
