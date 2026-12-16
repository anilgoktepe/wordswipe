// ─── Minimal ZIP / XLSX reader (Phase 3B.0) ──────────────────────────────────
//
// Reads one worksheet of an .xlsx (itself possibly inside a .zip) into rows of
// strings, using only node:zlib.  Enough for the CEFR-J reference list, which
// is a cache-only, reference-only source; no new dependency for it.  Stored
// and deflated entries only; ZIP64 and encryption are refused.

import * as zlib from 'zlib';

export function unzipEntries(buf: Buffer): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xFFFF); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('not a zip file (no end of central directory)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip central directory is damaged');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (flags & 1) throw new Error(`zip entry ${name} is encrypted`);
    if (compSize === 0xFFFFFFFF || local === 0xFFFFFFFF) throw new Error(`zip entry ${name} needs ZIP64`);
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`zip entry ${name}: bad local header`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + compSize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, zlib.inflateRawSync(data));
    else throw new Error(`zip entry ${name}: compression method ${method} is not supported`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const decodeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e];
  });

/** Text of an <si> or <is>: every <t> run, phonetic (<rPh>) runs left out. */
const runText = (xml: string): string =>
  decodeXml([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));

const colIndex = (ref: string): number => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export function readXlsxSheet(xlsx: Buffer, sheetName: string): string[][] {
  const files = unzipEntries(xlsx);
  const text = (name: string) => {
    const b = files.get(name);
    if (!b) throw new Error(`xlsx has no ${name}`);
    return b.toString('utf8');
  };
  const sheet = [...text('xl/workbook.xml').matchAll(/<sheet\b([^>]*)\/?>/g)]
    .map(m => ({ name: decodeXml(/\bname="([^"]*)"/.exec(m[1])?.[1] ?? ''), rid: /\br:id="([^"]*)"/.exec(m[1])?.[1] ?? '' }))
    .find(s => s.name === sheetName);
  if (!sheet) throw new Error(`xlsx has no sheet named ${JSON.stringify(sheetName)}`);
  const rel = [...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?>/g)]
    .map(m => ({ id: /\bId="([^"]*)"/.exec(m[1])?.[1], target: /\bTarget="([^"]*)"/.exec(m[1])?.[1] ?? '' }))
    .find(r => r.id === sheet.rid);
  if (!rel) throw new Error(`xlsx: no relationship ${sheet.rid}`);
  const sheetPath = rel.target.startsWith('/') ? rel.target.slice(1) : `xl/${rel.target}`;
  const shared = files.has('xl/sharedStrings.xml')
    ? [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => runText(m[1]))
    : [];
  const rows: string[][] = [];
  for (const rm of text(sheetPath).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const body = cm[2] ?? '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="([^"]*)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = runText(body);
      else if (v !== undefined) value = decodeXml(v);
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push('');
      row[idx] = value;
    }
    rows.push(row);
  }
  return rows;
}
