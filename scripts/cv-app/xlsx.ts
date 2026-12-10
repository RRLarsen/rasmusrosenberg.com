// Reads the cell values of one sheet in an .xlsx workbook (a zip of XML files). Formulas give the
// value Excel saved with them. Only what the Courses overview needs: no dates, styles or old .xls.
import { unzipSync, strFromU8 } from 'fflate';

export type Cell = string | number | undefined;

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : entities[e] ?? all));
const attr = (tag: string, name: string) => text(tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] ?? '');
/** the text of a string item, which may be split into formatted runs */
const runs = (xml: string) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => text(m[1])).join('');
const column = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** the sheet as rows of cells, or undefined when the workbook has no sheet with that name */
export function readSheet(file: Uint8Array, name: string): Cell[][] | undefined {
  const zip = unzipSync(file, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) });
  const part = (p: string) => (zip[p] ? strFromU8(zip[p]) : '');
  const sheet = [...part('xl/workbook.xml').matchAll(/<sheet\s([^>]*)>/g)].find((m) => attr(m[1], 'name') === name);
  if (!sheet) return undefined;
  const rel = [...part('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)>/g)].find((m) => attr(m[1], 'Id') === attr(sheet[1], 'r:id'));
  const target = rel ? attr(rel[1], 'Target') : '';
  const xml = part(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  const shared = [...part('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runs(m[1]));
  const rows: Cell[][] = [];
  for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = attr(m[1], 'r');
    const type = attr(m[1], 't');
    const v = m[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
    const value: Cell = type === 'inlineStr' ? runs(m[2] ?? '') : v === undefined ? undefined : type === 's' ? shared[Number(v)] : type === 'str' || type === 'e' ? text(v) : Number(v);
    (rows[Number(ref.replace(/\D+/g, '')) - 1] ??= [])[column(ref)] = value;
  }
  return Array.from(rows, (r) => r ?? []);
}
