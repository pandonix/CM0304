"""P3-P: msvcr71's _CIpow as a real x87 computes it (user decision D4).

Decision D4: where Unicorn's x87 emulation differs from real hardware, the
port follows the real PC, and the oracle is corrected to real x87 precision.

What msvcr71 7.10.3052 _CIpow does (read from the DLL, export 7c34406f):
  * If its "use SSE2 maths" flag is set (msvcr71's start-up sets it when
    CPUID reports SSE2 and the OS can run it) and MXCSR masks all
    exceptions and the x87 control word masks all exceptions, it runs an
    SSE2 table-driven pow (7c3468b3). The oracle maps the DLL without
    running its start-up, so the flag is 0 there; Unicorn's MXCSR also
    starts at 0, which would block that path anyway.
  * Otherwise the x87 path. The game's start-up sets the control word to
    0x027f (_controlfp(_PC_53, _MCW_PC): 53-bit precision, round to
    nearest, all exceptions masked) and the oracle machines set 0x027f too.
    If the word is not 0x027f, _CIpow loads (cw & 0x300) | 0x7f for the
    call, so precision control stays what it was. For x > 0 finite and
    normal and y finite and non-zero, the sequence is
        fyl2x              t = y * log2(x)           (not subject to PC)
        frndint            r = t rounded to an integer, ties to even
        fsubr st1, st0     r - t                    (PC: rounded to 53 bits)
        fchs               d = t - r
        f2xm1              e = 2 ** d - 1           (not subject to PC)
        fld1 / faddp       s = 1 + e                (PC: rounded to 53 bits)
        fscale             s * 2 ** r               (exact here)
    then an exponent check that leaves st0 alone. x = 0, x or y infinite /
    NaN / denormal, and y = 0 go to other branches that do not use the
    transcendental instructions; the oracle leaves those to the DLL.
  * x < 0 (P9-D5): 7c34426b copies y and asks 7c344290 whether it is an
    integer (frndint, compare) and, if so, whether y * 0.5 is too (even).
    A non-integer y leaves for the domain-error branch (left to the DLL).
    An integer y negates x (fchs, exact) and runs the same fyl2x ..
    fscale sequence (7c344118, 7c345813) on |x|, then fchs again when y
    is odd (7c34411f). So the result is +-(|x| ** y) with the same model;
    the hook covers it (ci_pow_signed). 008fc320 reaches it with
    x = age - 9 < 0 and y = 3.0.

What Unicorn does wrong: QEMU works fyl2x out as a double expression
(log(x) / log(2) * y) and f2xm1 as exp2(d) - 1 with the host libm, so t
carries about 11 fewer bits than an x87's 64-bit result. pow(200, 2) is
39999.99999999998 there and the engine's ftol makes that 39999. Of the
gaps 0..3000000, 2909654 come out other than gap * gap (from 30 ulps
below to 47 ulps above) and 890303 of them truncate to gap * gap - 1.

The model: every x87 step gives the correctly rounded result at the
precision it runs in: 64 bits for fyl2x and f2xm1 (extended precision; PC
does not apply to them), 53 bits for the subtraction and the addition (PC
= 53). The transcendental values come from decimal at 60 digits and are
rounded only when the error bound cannot straddle a rounding boundary.
With it every gap 0..94906265 squares exactly (gap * gap), as the SSE2
path a current PC runs also does (checked in Unicorn, whose SSE2 maths is
IEEE-exact). src/core/crt-pow.js computes the same model with BigInt.

  groups_p3p.py table lo hi out.bin     model results for pow(n, 2), n in lo..hi-1
  groups_p3p.py check                    edge cases and the special cases left to the DLL
"""
import decimal
import functools
import math
import struct
import sys
from fractions import Fraction

RETURNS = {}
GROUPS = {}                 # no fixture groups of its own (gen_fixtures imports every groups_*.py)

CIPOW = 0x7c34406f          # msvcr71.dll 7.10.3052 export _CIpow (preferred base)
CIPOW_RET = 0x7c3440c1      # its ret on the x87 path (the SSE2 flag is 0 in the oracle)


def rn(q, bits):
    """q (a Fraction) rounded to bits significant bits, ties to even."""
    if q == 0:
        return Fraction(0)
    a = abs(q)
    e = a.numerator.bit_length() - a.denominator.bit_length()
    if Fraction(2) ** e > a:
        e -= 1
    scale = Fraction(2) ** (bits - 1 - e)
    return Fraction(round(q * scale)) / scale         # round(Fraction) ties to even


def rn_approx(a, eps, bits):
    """Round a value known only as a +- eps (Fractions); fail if the
    interval holds a rounding boundary."""
    lo, hi = rn(a - eps, bits), rn(a + eps, bits)
    if lo != hi:
        raise ArithmeticError('x87 model: value too close to a rounding boundary')
    return lo


def _fyl2x(x, y):
    """y * log2(x) correctly rounded to 64 bits."""
    if x == 1:
        return Fraction(0)
    with decimal.localcontext() as c:
        c.prec = 60
        v = decimal.Decimal(y) * (decimal.Decimal(x).ln() / decimal.Decimal(2).ln())
    a = Fraction(v)
    return rn_approx(a, abs(a) / 10 ** 56, 64)


def _f2xm1(d):
    """2 ** d - 1 correctly rounded to 64 bits (d a double, |d| <= 0.5)."""
    if d == 0:
        return Fraction(0)
    with decimal.localcontext() as c:
        # exp() - 1 cancels about log10(1 / |d|) digits: carry them.
        c.prec = 60 + max(0, -math.floor(math.log10(abs(d))))
        v = (decimal.Decimal(d) * decimal.Decimal(2).ln()).exp() - 1
    a = Fraction(v)
    return rn_approx(a, abs(a) / 10 ** 56, 64)


def handled(x, y):
    """The inputs the model computes (the rest stay with the DLL)."""
    return (math.isfinite(x) and x > 0 and abs(x) >= 2.0 ** -1022
            and math.isfinite(y) and y != 0 and abs(y) >= 2.0 ** -1022)


@functools.lru_cache(maxsize=1 << 16)
def ci_pow(x, y):
    """x ** y as msvcr71's x87 _CIpow gives it on real hardware with
    control word 0x027f; None where the model does not apply (overflow,
    underflow or an input left to the DLL)."""
    if not handled(x, y):
        return None
    t = _fyl2x(x, y)
    r = round(t)                                     # frndint: ties to even
    d = rn(t - r, 53)                                # fsubr / fchs under PC 53
    s = rn(1 + _f2xm1(float(d)), 53)                 # f2xm1, fld1 / faddp under PC 53
    if abs(r) > 1000:
        return None                                  # fscale near over/underflow: leave to the DLL
    return math.ldexp(float(s), r)


def ci_pow_signed(x, y):
    """ci_pow, plus x < 0 with an integer y as the DLL's 7c34426b branch
    computes it: |x| ** y, negated when y is odd. None where not modelled."""
    if math.isfinite(x) and x < 0 and math.isfinite(y) and y == math.floor(y):
        v = ci_pow(-x, y)
        if v is None:
            return None
        odd = abs(y) < 2.0 ** 53 and int(y) % 2 == 1
        return -v if odd else v
    return ci_pow(x, y)


# -- the oracle hook ---------------------------------------------------------------

def _st(uc, i):
    """(physical register id, value) of st(i). Unicorn's FP0..FP7 are the
    physical registers; TOP is FPSW bits 11..13."""
    from unicorn.x86_const import UC_X86_REG_FPSW, UC_X86_REG_FP0
    top = (uc.reg_read(UC_X86_REG_FPSW) >> 11) & 7
    reg = UC_X86_REG_FP0 + ((top + i) & 7)
    mant, se = uc.reg_read(reg)
    exp = se & 0x7fff
    if exp == 0 or exp == 0x7fff:
        v = float('nan')                             # zero, denormal, inf, NaN: not handled
        if exp == 0 and mant == 0:
            v = 0.0
    else:
        v = math.ldexp(mant, exp - 16383 - 63)
        if se & 0x8000:
            v = -v
    return reg, v


def install(uc):
    """D4: make _CIpow return the real-x87 result. The DLL's own code still
    runs (so the stack, the control word and any special case behave as
    before); for the inputs the model handles, st0 is replaced at the x87
    path's ret with the model's value. Needs msvcr71 at its preferred base."""
    from unicorn import UC_HOOK_CODE
    if getattr(uc, 'p3p_pow', False):
        return
    uc.p3p_pow = True
    from unicorn.x86_const import UC_X86_REG_ESP
    pending = {}                                     # esp at entry (= esp at the ret) -> value

    def entry(uc, addr, size, _):
        _, y = _st(uc, 0)
        _, x = _st(uc, 1)
        v = ci_pow_signed(x, y) if x == x and y == y else None
        if v is not None:
            pending[uc.reg_read(UC_X86_REG_ESP)] = v

    def ret(uc, addr, size, _):
        v = pending.pop(uc.reg_read(UC_X86_REG_ESP), None)
        if v is None:
            return
        reg, _old = _st(uc, 0)
        m, e = math.frexp(v)                         # v = m * 2 ** e, 0.5 <= |m| < 1
        mant = int(abs(m) * (1 << 64)) if v else 0
        se = ((e - 1 + 16383) if v else 0) | (0x8000 if v < 0 else 0)
        uc.reg_write(reg, (mant, se))

    uc.hook_add(UC_HOOK_CODE, entry, begin=CIPOW, end=CIPOW)
    uc.hook_add(UC_HOOK_CODE, ret, begin=CIPOW_RET, end=CIPOW_RET)


# -- commands ---------------------------------------------------------------------

def main(argv):
    if argv[:1] == ['table']:
        lo, hi, path = int(argv[1]), int(argv[2]), argv[3]
        with open(path, 'wb') as fh:
            for n in range(lo, hi):
                v = ci_pow(float(n), 2.0)
                fh.write(struct.pack('<d', float(n * n) if n == 0 else v))
    elif argv[:1] == ['check']:
        for x, y in [(1.0, 2.0), (2.0, 2.0), (3.0, 2.0), (200.0, 2.0), (0.5, 2.0), (2.0, 0.5),
                     (10.0, -2.0), (7.0, 3.0), (1e10, 2.0), (3000000.0, 2.0), (94906265.0, 2.0),
                     (94906267.0, 2.0), (2147483647.0, 2.0), (1.0000001, 2.0), (0.0, 2.0), (-3.0, 2.0)]:
            print(repr(x), repr(y), repr(ci_pow(x, y)))
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
