#!/usr/bin/env python3
"""Query a Ghidra text export (from CmExport.java) without opening Ghidra.

Usage:
    python3 -I tools/ghidra/cmre.py <export dir> str <regex>       strings matching, with the functions using them
    python3 -I tools/ghidra/cmre.py <export dir> fn <regex|addr>   functions by name or entry
    python3 -I tools/ghidra/cmre.py <export dir> c <addr|name>     decompiled C of one function
    python3 -I tools/ghidra/cmre.py <export dir> callers <addr>    who calls it
    python3 -I tools/ghidra/cmre.py <export dir> callees <addr>    what it calls
    python3 -I tools/ghidra/cmre.py <export dir> grep <regex>      functions whose C matches
    python3 -I tools/ghidra/cmre.py <export dir> class <regex>     classes and method counts

Addresses are hex, with or without leading zeros (e.g. 4a1b20 or 004a1b20).
"""
import csv, os, re, sys

csv.field_size_limit(1 << 30)


def norm(a):
    return a.lower().lstrip('0') or '0'


class Export:
    def __init__(self, d):
        self.d = d
        self.funcs = {}
        with open(os.path.join(d, 'functions.tsv'), encoding='utf-8') as f:
            for r in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
                self.funcs[norm(r['entry'])] = r

    def name(self, a):
        r = self.funcs.get(norm(a))
        return f"{r['name']} @{r['entry']}" if r else a

    def resolve(self, key):
        if norm(key) in self.funcs:
            return [norm(key)]
        rx = re.compile(key)
        return [a for a, r in self.funcs.items() if rx.search(r['name'])]

    def strings(self, rx):
        rx = re.compile(rx)
        with open(os.path.join(self.d, 'strings.tsv'), encoding='utf-8') as f:
            next(f)
            for line in f:
                addr, users, text = line.rstrip('\n').split('\t', 2)
                if rx.search(text):
                    yield addr, [self.name(u) for u in users.split(',') if u], text

    def calls(self):
        with open(os.path.join(self.d, 'calls.tsv'), encoding='utf-8') as f:
            next(f)
            for line in f:
                a, b = line.split()
                yield norm(a), norm(b)

    def decomp_blocks(self):
        root = os.path.join(self.d, 'decomp')
        for dp, _, fs in os.walk(root):
            for fn in fs:
                text = open(os.path.join(dp, fn), encoding='utf-8').read()
                for block in text.split('// ==== ')[1:]:
                    m = re.match(r'(.*?) @ ([0-9a-fA-F]+)', block)
                    yield norm(m.group(2)), '// ==== ' + block

    def c(self, key):
        want = set(self.resolve(key))
        for a, block in self.decomp_blocks():
            if a in want:
                yield block


def main(argv):
    if len(argv) < 3:
        sys.exit(__doc__)
    e, cmd, arg = Export(argv[0]), argv[1], argv[2]
    if cmd == 'str':
        for addr, users, text in e.strings(arg):
            print(f'{addr}\t{"; ".join(users) or "-"}\t{text[:200]}')
    elif cmd == 'fn':
        for a in e.resolve(arg):
            r = e.funcs[a]
            print(f"{r['entry']}\t{r['name']}\t{r['bytes']}B\tcallers {r['callers']}\tcallees {r['callees']}")
    elif cmd == 'c':
        for block in e.c(arg):
            print(block)
    elif cmd in ('callers', 'callees'):
        t = set(e.resolve(arg))
        for a, b in e.calls():
            if cmd == 'callers' and b in t:
                print(e.name(a))
            elif cmd == 'callees' and a in t:
                print(e.name(b))
    elif cmd == 'grep':
        rx = re.compile(arg)
        for a, block in e.decomp_blocks():
            if rx.search(block):
                print(e.name(a))
    elif cmd == 'class':
        rx = re.compile(arg)
        from collections import Counter
        n = Counter(r['name'].rsplit('::', 1)[0] for r in e.funcs.values() if '::' in r['name'])
        for k, v in sorted(n.items()):
            if rx.search(k):
                print(f'{v}\t{k}')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
