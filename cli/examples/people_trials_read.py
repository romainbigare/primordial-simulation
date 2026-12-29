#!/usr/bin/env python3
"""Read paired phase-zero runs: FILE YEARS(comma-separated) SEEDS(comma-separated) TAKER_ROOTS."""
import csv
import math
import statistics
import sys
import unittest
from io import StringIO

FIELDS = ['trial', 'seed', 'variant', 'year', 'number', 'unit', 'hash']
VARIANTS = ('base', 'split', 'clear')


def read(stream, years, seeds, roots):
    reader = csv.DictReader(stream)
    if reader.fieldnames != FIELDS:
        raise ValueError('wrong CSV columns')
    units = {'P0.2.plants': 'kg', **{f'P0.2.taker{i}': 'members' for i in range(roots)}}
    expected = {(metric, seed, variant, year) for metric in units for seed in seeds for variant in VARIANTS for year in years}
    rows = {}
    hashes = {}
    for row in reader:
        if None in row or any(row[k] is None for k in FIELDS):
            raise ValueError('malformed row')
        try:
            key = (row['trial'], int(row['seed']), row['variant'], int(row['year']))
            value = float(row['number'])
            digest = int(row['hash'])
        except ValueError as exc:
            raise ValueError('invalid number or hash') from exc
        if key not in expected or row['unit'] != units.get(key[0]) or not math.isfinite(value) or value < 0 or digest < 0:
            raise ValueError(f'unexpected row or unit: {row}')
        if key in rows:
            raise ValueError(f'duplicate row: {key}')
        world = key[1:]
        if world in hashes and hashes[world] != digest:
            raise ValueError(f'inconsistent world hash: {world}')
        hashes[world] = digest
        rows[key] = value
    missing = expected - rows.keys()
    if missing:
        raise ValueError(f'missing rows: {sorted(missing)}')
    return rows, units


def show(rows, units, year, seeds):
    for metric, unit in units.items():
        for variant in ('split', 'clear'):
            diffs = []
            print(f'{metric}, {variant} versus base ({unit})')
            for seed in seeds:
                base = rows[metric, seed, 'base', year]
                value = rows[metric, seed, variant, year]
                diff = value - base
                diffs.append(diff)
                print(f'  seed {seed}: {base:g} -> {value:g}, difference {diff:+g}')
            print(f'  median difference {statistics.median(diffs):+g}; positive {sum(d > 0 for d in diffs)}, negative {sum(d < 0 for d in diffs)}')


class ReaderTests(unittest.TestCase):
    def table(self):
        return 'trial,seed,variant,year,number,unit,hash\n' + ''.join(
            f'{metric},1,{v},12,1,{unit},42\n'
            for metric, unit in [('P0.2.plants', 'kg'), ('P0.2.taker0', 'members')]
            for v in VARIANTS)

    def test_complete(self):
        self.assertEqual(len(read(StringIO(self.table()), [12], [1], 1)[0]), 6)

    def test_missing_duplicate_and_unit(self):
        table = self.table()
        lines = table.splitlines(keepends=True)
        for bad in (''.join(lines[:-1]), table + lines[-1], table.replace(',kg,', ',members,', 1)):
            with self.assertRaises(ValueError):
                read(StringIO(bad), [12], [1], 1)


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        unittest.main(argv=[sys.argv[0]])
    else:
        try:
            if len(sys.argv) != 5:
                raise ValueError(__doc__)
            years = [int(y) for y in sys.argv[2].split(',')]
            seeds = [int(s) for s in sys.argv[3].split(',')]
            roots = int(sys.argv[4])
            if len(set(seeds)) != len(seeds) or len(set(years)) != len(years) or roots < 1:
                raise ValueError('seeds must be unique and roots positive')
            with open(sys.argv[1], newline='', encoding='utf-8') as stream:
                rows, units = read(stream, years, seeds, roots)
            for year in years:
                print(f"year {year}")
                show(rows, units, year, seeds)
        except (OSError, ValueError) as exc:
            sys.exit(str(exc))
