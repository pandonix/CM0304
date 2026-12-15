"""Count calls of the original's functions while the game machine runs.

One block hook over the exe's code (as tools/match-oracle/trace_match.py
does): a block that starts at a function entry of the 4.1.5 export
(functions.tsv) counts as a call of that function. A jump back to a
function's first block (a loop that starts at the entry, or a tail jump)
also counts; the ledger is a ranking, and both are entries into the
function's code.

  with CallCounter(mc) as cc:
      mc.call(...)
  cc.calls   # Counter: entry -> times entered
"""
import collections
import os
import sys

from unicorn import UC_HOOK_BLOCK
from unicorn.x86_const import UC_X86_REG_ESP

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import where                                      # noqa: E402

TEXT_LO, TEXT_HI = 0x00401000, 0x00ab5000


class CallCounter:
    """roots: {entry: label}. While a root's call is active (its esp has
    not been popped), calls are attributed to the innermost active root;
    by_root[(entry, label)] counts them."""

    def __init__(self, mc, roots=None):
        self.mc = mc
        self.roots = dict(roots or {})
        self.stack = []                    # [(esp at entry, label)]
        self.by_root = collections.Counter()
        keys, rows = where.table()
        self.entries = set(keys)
        self.info = {r[0]: (r[1], r[2]) for r in rows}
        self.calls = collections.Counter()
        self.handle = None

    def _block(self, uc, addr, size, _):
        if addr in self.entries:
            self.calls[addr] += 1
            if self.roots:
                esp = uc.reg_read(UC_X86_REG_ESP)
                st = self.stack
                while st and esp > st[-1][0]:
                    st.pop()
                lab = self.roots.get(addr)
                if lab is not None:
                    st.append((esp, lab))
                self.by_root[(addr, st[-1][1] if st else '')] += 1

    def __enter__(self):
        self.handle = self.mc.uc.hook_add(UC_HOOK_BLOCK, self._block, begin=TEXT_LO, end=TEXT_HI - 1)
        # Code translated before the hook existed would not call it.
        self.mc.uc.ctl_flush_tb()
        return self

    def __exit__(self, *exc):
        self.mc.uc.hook_del(self.handle)
        self.mc.uc.ctl_flush_tb()
        self.handle = None
        return False
