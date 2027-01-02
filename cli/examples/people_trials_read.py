#!/usr/bin/env python3
"""Read phase-zero runs.

Noise (P0.2):  FILE YEARS(comma-separated) SEEDS(comma-separated) TAKER_ROOTS
People (P2.8): P2.8 YEARS_AFTER SEEDS VARIANTS FILE...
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


# Trial P2.8. The world's year the people are placed at, and the ordinary starting kinds.
PLACE_YEAR = 20
KINDS = 7
CAUSES = ('lack', 'phase', 'spent', 'taken', 'broken', 'age', 'drowned', 'flame', 'crushed')
AGES = ('adult', 'young')
# The rule of the verdict, fixed before the runs. A seed passes when, JUDGED_AFTER years after placing, at least
# PASS_MEMBERS members live, the mean count of LATE_YEARS (counted each month) is at least HELD of that of MID_YEARS
# (not dying out slowly) and at least PASS_LARGE plant-eaters over 3 kg still live. The trial passes when PASS_SEEDS of
# JUDGE_SEEDS seeds do.
JUDGED_AFTER = 100
PASS_MEMBERS = 50
PASS_LARGE = 100
MID_YEARS = range(61, 71)
LATE_YEARS = range(91, 101)
HELD = 0.8
PASS_SEEDS = 8
JUDGE_SEEDS = 10
UNITS = {f'P2.8.{name}': unit for name, unit in [
    ('adults', 'members'), ('young', 'members'), ('records', 'records'), ('cells', 'cells'),
    ('members_at_start', 'members'), ('mean_members', 'members'), ('plants', 'kg'), ('prey', 'kg'), ('digested', 'J'),
    ('due', 'J'), ('births', 'members'), ('born_grown', 'members'), ('born_died', 'members'),
    ('large_plant_eaters', 'members'), ('mean_young', 'members'), ('gifts', 'kg'), ('gifts_alone', 'kg'),
    ('alone_records', 'records'), ('alone_members', 'members'), ('alone_deaths', 'members'), ('alone_grown', 'members'),
    *[(f'{n}_{x}', 'members') for n in ('record_members', 'record_adults', 'place_records') for x in ('mean', 'max')],
    *[(n, 'members') for n in ('grown_up', 'went', 'stayed', 'away_died', 'line_gone')], ('lack_mean', 'share'), ('held_kg', 'kg'), *[(f'deaths_{a}_{c}', 'members') for a in AGES for c in CAUSES],
    *[(f'kind{k}', 'members') for k in range(KINDS)]]}


def judge(members, means, large):
    """The reasons a seed fails, from its members at the end of the judged year, its mean members by the years after
    placing and its large plant-eaters at the end of the judged year."""
    mid = statistics.mean(means[y] for y in MID_YEARS)
    late = statistics.mean(means[y] for y in LATE_YEARS)
    reasons = []
    if members < PASS_MEMBERS:
        reasons.append(f'{members:g} members, under {PASS_MEMBERS}')
    if late < HELD * mid:
        reasons.append(f'mean of the last years {late:g}, under {HELD} of {mid:g}')
    if large < PASS_LARGE:
        reasons.append(f'{large:g} plant-eaters over 3 kg, under {PASS_LARGE}')
    return reasons


def verdict(passed, seeds):
    if seeds != JUDGE_SEEDS:
        return f'{passed} of {seeds} seeds pass: a look, not a judgement'
    word = 'passes' if passed >= PASS_SEEDS else 'fails'
    return f'{passed} of {seeds} seeds pass: the trial {word}'


def show_seed(rows, seed, variant, after):
    """Print one seed's world with the people by ten years; the reasons it fails, or None where not judged."""
    def at(name, y, of=variant):
        return rows[f'P2.8.{name}', seed, of, PLACE_YEAR + y]

    def over(name, years):
        return sum(at(name, y) for y in years)

    def members(y):
        return at('adults', y) + at('young', y)

    def dead(age, cause, years):
        return over(f'deaths_{age}_{cause}', years)

    print(f'seed {seed}, {variant}')
    ends = sorted({*range(10, after + 1, 10), after})
    for first, last in zip([0, *ends], ends):
        years = range(first + 1, last + 1)
        due = over('due', years)
        young = over('mean_young', years)
        print(f'  year {last}: {members(last):g} members ({at("adults", last):g} adults, {at("young", last):g} young),'
              f' {at("records", last):g} records in {at("cells", last):g} cells')
        print(f'    plants {over("plants", years):.4g} kg, prey {over("prey", years):.4g} kg,'
              f' digested / due {over("digested", years) / max(due, 1e-300):.3f}')
        print(f'    born {over("births", years):g}, of the born {over("born_grown", years):g} grew up and'
              f' {over("born_died", years):g} died young')
        dead_young = sum(dead('young', c, years) for c in CAUSES)
        print(f'    care: {over("gifts", years):.4g} kg given, {over("gifts_alone", years):.4g} kg to records with no adult;'
              f' young deaths {1000 * dead_young / max(young, 1e-300):.3g} per 1000 young a year')
        print(f'    no adult: {over("alone_records", years) / len(years):.3g} records of'
              f' {over("alone_members", years) / len(years):.3g} members in the mean,'
              f' {over("alone_deaths", years):g} died, {over("alone_grown", years):g} grew up')
        print(f'    grown up {over("grown_up", years):g}: {over("went", years):g} went, {over("stayed", years):g} stayed,'
              f' {over("away_died", years):g} died alone, {over("line_gone", years):g} found their line gone')
        for name in ('record_members', 'record_adults', 'place_records'):
            print(f'    {name.replace("_", " ")}: {at(name + "_mean", last):.3g} in the mean, {at(name + "_max", last):g} at most')
        for age in AGES:
            found = [(c, dead(age, c, years)) for c in CAUSES]
            print(f'    {age} deaths: ' + (', '.join(f'{c} {n:g}' for c, n in found if n > 0) or 'none'))
        print(f'    plant-eaters over 3 kg {at("large_plant_eaters", last):.6g}; kinds '
              + ', '.join(f'{at(f"kind{k}", last):.4g}' for k in range(KINDS)))
    years = range(1, after + 1)
    born, grown = over('births', years), over('born_grown', years)
    lost = sum(dead(a, c, years) for a in AGES for c in CAUSES)
    placed = at('members_at_start', 1)
    print(f'  all years: placed {placed:g}, born {born:g}, grown up {grown:g}'
          + (f' ({grown / born:.0%} of the born)' if born > 0 else ''))
    print(f'  books: {placed:g} + {born:g} born - {lost:g} dead = {placed + born - lost:g}, live {members(after):g}')
    if after < JUDGED_AFTER:
        print(f'  not judged: the rule needs {JUDGED_AFTER} years')
        return None
    means = {y: at('mean_members', y) for y in years}
    large = at('large_plant_eaters', JUDGED_AFTER)
    mid, late = (statistics.mean(means[y] for y in span) for span in (MID_YEARS, LATE_YEARS))
    print(f'  members after {JUDGED_AFTER} years {members(JUDGED_AFTER):g}; mean of years 91 to 100 over 61 to 70'
          f' {late:g} / {mid:g}; plant-eaters over 3 kg {large:.6g}')
    reasons = judge(members(JUDGED_AFTER), means, large)
    print('  passes' if not reasons else '  fails: ' + '; '.join(reasons))
    return reasons


def people(streams, after, seeds, variants):
    years = range(PLACE_YEAR + 1, PLACE_YEAR + after + 1)
    rows = table(streams, UNITS, variants, years, seeds)
    if 'none' in variants:
        for seed in seeds:
            end = PLACE_YEAR + after
            print(f'seed {seed} without people, at the end: plant-eaters over 3 kg'
                  f' {rows["P2.8.large_plant_eaters", seed, "none", end]:.6g}; kinds '
                  + ', '.join(f'{rows[f"P2.8.kind{k}", seed, "none", end]:.4g}' for k in range(KINDS)))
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

    def people_table(self, seed, variants=('none', 'families')):
        return 'trial,seed,variant,year,number,unit,hash\n' + ''.join(
            f'{metric},{seed},{v},{year},1,{unit},{year}\n'
            for metric, unit in UNITS.items() for v in variants for year in (21, 22))

    def check(self, *tables):
        return table([StringIO(t) for t in tables], UNITS, ('none', 'families'), [21, 22], [1, 2])

    def test_files_join(self):
        one, two = self.people_table(1), self.people_table(2)
        self.assertEqual(len(self.check(one, two)), 8 * len(UNITS))
        lines = two.splitlines(keepends=True)
        other_hash = two.replace(',J,21\n', ',J,7\n', 1)
        for bad in ([one], [one, ''.join(lines[:-1])], [one, two + lines[-1]], [one, two, two],
                    [one, two.replace(',kg,', ',J,', 1)], [one, other_hash]):
            with self.assertRaises(ValueError):
                self.check(*bad)

    def test_rounding_below_zero(self):
        one, two = self.people_table(1), self.people_table(2)
        self.check(one, two.replace(',1,J,', ',-1e-7,J,', 1))
        for bad in (two.replace(',1,J,', ',-2,J,', 1), two.replace(',1,members,', ',-1e-7,members,', 1)):
            with self.assertRaises(ValueError):
                self.check(one, bad)

    def test_verdict(self):
        steady = {y: 100 for y in range(1, 101)}
        self.assertEqual(judge(100, steady, 100), [])
        edge = {**steady, **{y: 80 for y in LATE_YEARS}}
        self.assertEqual(judge(50, edge, 100), [])
        self.assertEqual(len(judge(50, {**edge, 100: 79}, 100)), 1)
        self.assertEqual(len(judge(49, steady, 100)), 1)
        self.assertEqual(len(judge(100, steady, 99)), 1)
        self.assertTrue(verdict(8, 10).endswith('passes'))
        self.assertTrue(verdict(7, 10).endswith('fails'))
        self.assertTrue(verdict(2, 2).endswith('a look, not a judgement'))


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        unittest.main(argv=[sys.argv[0]])
    else:
        try:
            if sys.argv[1:2] == ['P2.8']:
                if len(sys.argv) < 6:
                    raise ValueError(__doc__)
                seeds = [int(x) for x in sys.argv[3].split(',')]
                variants = sys.argv[4].split(',')
                if len(set(seeds)) != len(seeds) or len(set(variants)) != len(variants):
                    raise ValueError('seeds and variants must be unique')
                streams = [open(path, newline='', encoding='utf-8') for path in sys.argv[5:]]
                people(streams, int(sys.argv[2]), seeds, variants)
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
