#!/usr/bin/env python3
"""Read phase-zero runs.

Noise (P0.2):  FILE YEARS(comma-separated) SEEDS(comma-separated) TAKER_ROOTS
Food (P0.4):   P0.4 YEARS_AFTER SEEDS VARIANTS(with none) FILE...
"""
import csv
import math
import statistics
import sys
import unittest
from io import StringIO

FIELDS = ['trial', 'seed', 'variant', 'year', 'number', 'unit', 'hash']
VARIANTS = ('base', 'split', 'clear')
# The most an energy may round below zero, J.
ROUNDING_J = 1.0


def table(streams, units, variants, years, seeds):
    """The rows of all the files together: each expected row once, with its unit, and one hash a world and year."""
    expected = {(metric, seed, variant, year) for metric in units for seed in seeds for variant in variants for year in years}
    rows = {}
    hashes = {}
    for stream in streams:
        reader = csv.DictReader(stream)
        if reader.fieldnames != FIELDS:
            raise ValueError('wrong CSV columns')
        for row in reader:
            if None in row or any(row[k] is None for k in FIELDS):
                raise ValueError('malformed row')
            try:
                key = (row['trial'], int(row['seed']), row['variant'], int(row['year']))
                value = float(row['number'])
                digest = int(row['hash'])
            except ValueError as exc:
                raise ValueError('invalid number or hash') from exc
            # An energy that is a difference of two sums can stand a rounding below zero.
            least = -ROUNDING_J if row['unit'] == 'J' else 0
            if key not in expected or row['unit'] != units.get(key[0]) or not math.isfinite(value) or value < least or digest < 0:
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
    return rows


def read(stream, years, seeds, roots):
    units = {'P0.2.plants': 'kg', **{f'P0.2.taker{i}': 'members' for i in range(roots)}}
    return table([stream], units, VARIANTS, years, seeds), units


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


# Trial P0.4. The world's year the body is placed at, and the ordinary starting kinds.
PLACE_YEAR = 20
KINDS = 7
CAUSES = ('lack', 'phase', 'spent', 'taken', 'broken', 'age', 'drowned', 'flame', 'crushed')
# The rule of the verdict, fixed before the runs. A seed passes when, JUDGED_AFTER years after placing, at least
# PASS_MEMBERS members live, the mean count of LATE_YEARS is at least HELD of that of MID_YEARS (not dying out slowly)
# and plant-eaters over 3 kg still live. The trial passes when PASS_SEEDS of JUDGE_SEEDS seeds do.
JUDGED_AFTER = 100
PASS_MEMBERS = 50
MID_YEARS = range(61, 71)
LATE_YEARS = range(91, 101)
HELD = 0.8
PASS_SEEDS = 8
JUDGE_SEEDS = 10
FOOD_UNITS = {f'P0.4.{name}': unit for name, unit in [
    ('adults', 'members'), ('young', 'members'), ('cells', 'cells'), ('adult_mass', 'kg'),
    ('member_months', 'member-months'), ('plants', 'kg'), ('prey', 'kg'), ('digested', 'J'), ('due', 'J'),
    ('unpaid', 'J'), ('unpaid_months', 'member-months'), ('land', 'km2'), ('births', 'members'), ('matured', 'members'), ('no_adult_months', 'months'),
    ('large_plant_eaters', 'members'), *[(f'deaths_{c}', 'members') for c in CAUSES],
    *[(f'kind{k}', 'members') for k in range(KINDS)]]}


def judge(members, large):
    """The reasons a seed fails, from its members by the years after placing and its large plant-eaters at the end."""
    mid = statistics.mean(members[y] for y in MID_YEARS)
    late = statistics.mean(members[y] for y in LATE_YEARS)
    reasons = []
    if members[JUDGED_AFTER] < PASS_MEMBERS:
        reasons.append(f'{members[JUDGED_AFTER]:g} members, under {PASS_MEMBERS}')
    if late < HELD * mid:
        reasons.append(f'mean of the last years {late:g}, under {HELD} of {mid:g}')
    if large <= 0:
        reasons.append('no plant-eaters over 3 kg')
    return reasons


def verdict(passed, seeds):
    if seeds != JUDGE_SEEDS:
        return f'{passed} of {seeds} seeds pass: a look, not a judgement'
    word = 'passes' if passed >= PASS_SEEDS else 'fails'
    return f'{passed} of {seeds} seeds pass: the trial {word}'


def show_seed(rows, seed, variant, after):
    """Print one seed's world with people beside its control; the reasons it fails, or None where not judged."""
    def at(name, y, of=variant):
        return rows[f'P0.4.{name}', seed, of, PLACE_YEAR + y]

    def total(name):
        return sum(at(name, y) for y in range(after + 1))

    members = {y: at('adults', y) + at('young', y) for y in range(after + 1)}
    print(f'seed {seed}, {variant}')
    print(f'  placed: {members[0]:g} members')
    print('  members after years: ' + ', '.join(f'{y}: {members[y]:g}' for y in sorted({*range(10, after + 1, 10), after})))
    print(f'  at the end: {at("adults", after):g} adults, {at("young", after):g} young, in {at("cells", after):g} cells,'
          f' mean adult {at("adult_mass", after):.1f} kg')
    plants, prey = total('plants'), total('prey')
    eaten = max(plants + prey, 1e-300)
    print(f'  eaten: plants {plants:.4g} kg ({plants / eaten:.0%}), prey {prey:.4g} kg ({prey / eaten:.0%})')
    due = max(total('due'), 1e-300)
    print(f'  energy: digested / due {total("digested") / due:.3f}, unpaid / due {total("unpaid") / due:.3f}')
    births = total('births')
    deaths = {c: total(f'deaths_{c}') for c in CAUSES}
    dead = sum(deaths.values())
    print(f'  births {births:g}, matured {total("matured"):g}')
    print(f'  deaths {dead:.1f}: ' + (', '.join(f'{c} {n:.1f}' for c, n in deaths.items() if n > 0) or 'none'))
    expected = members[0] + births - dead
    print(f'  books: {members[0]:g} + {births:g} born - {dead:.1f} dead = {expected:.1f}, live {members[after]:g},'
          f' gap {members[after] - expected:+.1f}')
    print(f'  months without adults: {total("no_adult_months"):g} of {12 * after}')
    large = at('large_plant_eaters', after)
    print(f'  plant-eaters over 3 kg at the end: with people {large:.6g}, without {at("large_plant_eaters", after, "none"):.6g}')
    print('  ordinary kinds at the end, with / without: '
          + ', '.join(f'{k}: {at(f"kind{k}", after):.4g} / {at(f"kind{k}", after, "none"):.4g}' for k in range(KINDS)))
    if after < JUDGED_AFTER:
        print(f'  not judged: the rule needs {JUDGED_AFTER} years')
        return None
    reasons = judge(members, at('large_plant_eaters', JUDGED_AFTER))
    print('  passes' if not reasons else '  fails: ' + '; '.join(reasons))
    return reasons


def food(streams, after, seeds, variants):
    if 'none' not in variants or len(variants) < 2:
        raise ValueError('the variants are the control "none" and at least one that places people')
    years = range(PLACE_YEAR, PLACE_YEAR + after + 1)
    rows = table(streams, FOOD_UNITS, variants, years, seeds)
    for variant in (v for v in variants if v != 'none'):
        results = [show_seed(rows, seed, variant, after) for seed in seeds]
        if None not in results:
            print(f'{variant}: ' + verdict(sum(not r for r in results), len(seeds)))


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

    def food_table(self, seed, variants=('none', 'bands')):
        return 'trial,seed,variant,year,number,unit,hash\n' + ''.join(
            f'{metric},{seed},{v},{year},1,{unit},{year}\n'
            for metric, unit in FOOD_UNITS.items() for v in variants for year in (20, 21))

    def check(self, *tables):
        return table([StringIO(t) for t in tables], FOOD_UNITS, ('none', 'bands'), [20, 21], [1, 2])

    def test_food_joins_files(self):
        one, two = self.food_table(1), self.food_table(2)
        self.assertEqual(len(self.check(one, two)), 8 * len(FOOD_UNITS))
        lines = two.splitlines(keepends=True)
        other_hash = two.replace(',J,20\n', ',J,7\n', 1)
        for bad in ([one], [one, ''.join(lines[:-1])], [one, two + lines[-1]], [one, two, two],
                    [one, two.replace(',kg,', ',J,', 1)], [one, other_hash]):
            with self.assertRaises(ValueError):
                self.check(*bad)

    def test_rounding_below_zero(self):
        one, two = self.food_table(1), self.food_table(2)
        self.check(one, two.replace(',1,J,', ',-1e-7,J,', 1))
        for bad in (two.replace(',1,J,', ',-2,J,', 1), two.replace(',1,members,', ',-1e-7,members,', 1)):
            with self.assertRaises(ValueError):
                self.check(one, bad)

    def test_verdict(self):
        steady = {y: 100 for y in range(101)}
        self.assertEqual(judge(steady, 1), [])
        edge = {**steady, **{y: 80 for y in LATE_YEARS}}
        self.assertEqual(judge(edge, 1), [])
        self.assertEqual(len(judge({**edge, 100: 79}, 1)), 1)
        self.assertEqual(len(judge({y: 49 for y in range(101)}, 1)), 1)
        self.assertEqual(len(judge(steady, 0)), 1)
        self.assertTrue(verdict(8, 10).endswith('passes'))
        self.assertTrue(verdict(7, 10).endswith('fails'))
        self.assertTrue(verdict(2, 2).endswith('a look, not a judgement'))


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        unittest.main(argv=[sys.argv[0]])
    else:
        try:
            if sys.argv[1:2] == ['P0.4']:
                if len(sys.argv) < 6:
                    raise ValueError(__doc__)
                seeds = [int(x) for x in sys.argv[3].split(',')]
                variants = sys.argv[4].split(',')
                if len(set(seeds)) != len(seeds) or len(set(variants)) != len(variants):
                    raise ValueError('seeds and variants must be unique')
                streams = [open(path, newline='', encoding='utf-8') for path in sys.argv[5:]]
                food(streams, int(sys.argv[2]), seeds, variants)
                sys.exit()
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
