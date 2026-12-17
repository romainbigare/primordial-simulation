// The tables of a bench run again from its rows: node web/look/ground-cost/report.mjs ROWS.json[,MORE.json] STATIC.json (the rows `bench.json` or `__gcResult`).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { partNames } from './dist.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const tables = (0, eval)(readFileSync(join(HERE, 'report.js'), 'utf8'));
const rows = process.argv[2].split(',').flatMap(f => JSON.parse(readFileSync(f, 'utf8')));
console.log(tables(rows, JSON.parse(readFileSync(process.argv[3], 'utf8')), partNames(), ['fine', 'middle', 'coarse']));
