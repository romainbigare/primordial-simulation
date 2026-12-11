#!/usr/bin/env python3
"""Lay out the key<TAB>value lines of cli/examples/measure.rs as tables; with two files, side by side (A | B).

usage: measure_table.py A.tsv [B.tsv]
Keys 'section.name' are lists; keys 'section.row.col' are tables with one line a row.
"""
import sys
from collections import OrderedDict


def read(path):
    d = OrderedDict()
    for line in open(path):
        k, _, v = line.rstrip("\n").partition("\t")
        d[k] = v
    return d


def fmt(v):
    if v is None or v == "-":
        return "-"
    try:
        x = float(v)
    except ValueError:
        return v
    if x != 0 and abs(x) < 0.01:
        return f"{x:.4f}"
    return f"{x:.3f}".rstrip("0").rstrip(".") if abs(x) < 1000 else f"{x:.0f}"


def main():
    docs = [read(p) for p in sys.argv[1:3]]
    keys = list(OrderedDict.fromkeys(k for d in docs for k in d))
    sections = OrderedDict()
    for k in keys:
        parts = k.split(".")
        sections.setdefault(parts[0], []).append(parts)
    for name, plist in sections.items():
        print(f"\n## {name}")
        if all(len(p) == 3 for p in plist):
            rows = list(OrderedDict.fromkeys(p[1] for p in plist))
            cols = list(OrderedDict.fromkeys(p[2] for p in plist))
            print("| row | " + " | ".join(cols) + " |")
            print("|---|" + "---|" * len(cols))
            for r in rows:
                cells = []
                for c in cols:
                    k = f"{name}.{r}.{c}"
                    cells.append(" / ".join(fmt(d.get(k)) for d in docs))
                print(f"| {r} | " + " | ".join(cells) + " |")
        else:
            print("| number | " + " | ".join("A B".split()[: len(docs)]) + " |")
            print("|---|" + "---|" * len(docs))
            for p in plist:
                k = ".".join(p)
                print(f"| {'.'.join(p[1:])} | " + " | ".join(fmt(d.get(k)) for d in docs) + " |")


main()
