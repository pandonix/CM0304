"""printf / scanf / strtod / wcstol stand-ins for the game machine.

msvcr71's own versions reach for the DLL's per-thread data (locale), which
the machine does not set up, so these run in Python. Only the conversions
seen in the game are modelled; anything else raises, so an unmodelled
format never yields a silently different text.

msvcr71 specifics kept: %e / %g print at least three exponent digits; in
the wide functions %s is a wide string and %S a narrow one (the reverse in
the narrow functions).
"""
import struct

from machine import OracleError, _cstr, _wstr, s32


class Args:
    """Variadic arguments in 4-byte stack slots."""

    def __init__(self, mc, at):
        self.mc, self.at = mc, at

    def u32(self):
        v = self.mc.u32(self.at)
        self.at += 4
        return v

    def f64(self):
        v, = struct.unpack('<d', self.mc.read(self.at, 8))
        self.at += 8
        return v

    def i64(self):
        v, = struct.unpack('<q', self.mc.read(self.at, 8))
        self.at += 8
        return v


def _exp3(text):
    # Python writes e+05; msvcr71 writes e+005
    for mark in ('e', 'E'):
        if mark in text:
            m, e = text.split(mark)
            sign = e[0] if e[0] in '+-' else '+'
            digits = e.lstrip('+-')
            return m + mark + sign + digits.rjust(3, '0')
    return text


def format_text(mc, fmt, args, wide):
    """fmt: a str; returns the formatted str."""
    out = []
    i = 0
    n = len(fmt)
    while i < n:
        c = fmt[i]
        i += 1
        if c != '%':
            out.append(c)
            continue
        flags = ''
        while i < n and fmt[i] in '-+ #0':
            flags += fmt[i]
            i += 1
        width = None
        if i < n and fmt[i] == '*':
            width = s32(args.u32())
            if width < 0:
                flags += '-'
                width = -width
            i += 1
        else:
            w = ''
            while i < n and fmt[i].isdigit():
                w += fmt[i]
                i += 1
            width = int(w) if w else None
        prec = None
        if i < n and fmt[i] == '.':
            i += 1
            if i < n and fmt[i] == '*':
                prec = s32(args.u32())
                prec = None if prec < 0 else prec
                i += 1
            else:
                p = ''
                while i < n and fmt[i].isdigit():
                    p += fmt[i]
                    i += 1
                prec = int(p) if p else 0
        size = ''
        while i < n and fmt[i] in 'lhLI6':
            if fmt[i:i + 3] == 'I64':
                size = 'I64'
                i += 3
                continue
            size += fmt[i]
            i += 1
        if i >= n:
            break
        conv = fmt[i]
        i += 1
        if conv == '%':
            out.append('%')
            continue
        if conv in 'diuxXo':
            v = args.i64() if size == 'I64' else args.u32()
            if size != 'I64':
                if conv in 'di':
                    v = s32(v)
                if 'h' in size:
                    v = (v & 0xffff) - (0x10000 if conv in 'di' and v & 0x8000 else 0)
            spec = '%' + flags + (str(width) if width is not None else '') + \
                   ('.' + str(prec) if prec is not None else '') + {'i': 'd', 'u': 'd'}.get(conv, conv)
            if conv in 'xXo' and v < 0:
                v &= 0xffffffff
            text = spec % v
        elif conv in 'feEgG':
            v = args.f64()
            spec = '%' + flags + (str(width) if width is not None else '') + \
                   ('.' + str(prec) if prec is not None else '') + conv
            text = _exp3(spec % v) if conv in 'eEgG' else spec % v
        elif conv in 'cC':
            v = args.u32() & 0xffff
            text = chr(v if (wide and conv == 'c') or (not wide and conv == 'C') else v & 0xff)
            text = text.rjust(width or 0) if '-' not in flags else text.ljust(width or 0)
        elif conv in 'sS':
            p = args.u32()
            want_wide = (conv == 's') == wide
            if 'l' in size or 'w' in size:
                want_wide = True
            elif 'h' in size:
                want_wide = False
            if not p:
                s = '(null)'
            elif want_wide:
                s = ''.join(chr(x) for x in _wstr(mc, p))
            else:
                s = _cstr(mc, p).decode('latin-1')
            if prec is not None:
                s = s[:prec]
            text = s.rjust(width or 0) if '-' not in flags else s.ljust(width or 0)
        elif conv == 'p':
            text = '%08X' % args.u32()
        else:
            raise OracleError(f'printf conversion %{conv} not modelled (format {fmt!r})')
        out.append(text)
    return ''.join(out)


def put(mc, buf, text, wide, count=None):
    """Write the result like msvcr71: returns the length, or -1 when count
    cut it (no terminator then)."""
    enc = text.encode('utf-16-le') if wide else text.encode('latin-1', 'replace')
    unit = 2 if wide else 1
    length = len(enc) // unit
    if count is None or length < count:
        mc.write(buf, enc + b'\0' * unit)
        return length
    if count:
        mc.write(buf, enc[:count * unit])
    return length if length == count else 0xffffffff


def esp(mc):
    from unicorn.x86_const import UC_X86_REG_ESP
    return mc.uc.reg_read(UC_X86_REG_ESP)


# The handlers get (mc, *first six stack slots); variadic ones read the
# stack themselves (esp points at the return address while they run).
def sprintf(mc, buf, fmt, *_):
    t = format_text(mc, _cstr(mc, fmt).decode('latin-1'), Args(mc, esp(mc) + 12), False)
    return put(mc, buf, t, False)


def swprintf(mc, buf, fmt, *_):
    # msvcr71's swprintf(buf, fmt, ...) (no count: the old signature)
    t = format_text(mc, ''.join(chr(x) for x in _wstr(mc, fmt)), Args(mc, esp(mc) + 12), True)
    return put(mc, buf, t, True)


def snprintf(mc, buf, count, fmt, *_):
    t = format_text(mc, _cstr(mc, fmt).decode('latin-1'), Args(mc, esp(mc) + 16), False)
    return put(mc, buf, t, False, count)


def vsnprintf(mc, buf, count, fmt, va, *_):
    t = format_text(mc, _cstr(mc, fmt).decode('latin-1'), Args(mc, va), False)
    return put(mc, buf, t, False, count)


def _scan(mc, src, fmt, args, wide):
    """A small scanf: %d %i %u %x %f %s %c and literals / white space."""
    pos = 0
    count = 0
    i = 0
    while i < len(fmt):
        c = fmt[i]
        if c.isspace():
            while pos < len(src) and src[pos].isspace():
                pos += 1
            i += 1
            continue
        if c != '%':
            if pos >= len(src) or src[pos] != c:
                return count
            pos += 1
            i += 1
            continue
        i += 1
        suppress = False
        if fmt[i] == '*':
            suppress = True
            i += 1
        w = ''
        while fmt[i].isdigit():
            w += fmt[i]
            i += 1
        width = int(w) if w else None
        size = ''
        while fmt[i] in 'lhL':
            size += fmt[i]
            i += 1
        conv = fmt[i]
        i += 1
        if conv != 'c':
            while pos < len(src) and src[pos].isspace():
                pos += 1
        if pos >= len(src):
            return count if count else 0xffffffff
        lim = len(src) if width is None else min(len(src), pos + width)
        if conv in 'diux':
            j = pos
            if j < lim and src[j] in '+-':
                j += 1
            digits = '0123456789abcdefABCDEF' if conv == 'x' else '0123456789'
            k = j
            while k < lim and src[k] in digits:
                k += 1
            if k == j:
                return count
            v = int(src[pos:k], 16 if conv == 'x' else 10)
            pos = k
            if not suppress:
                p = args.u32()
                if 'h' in size:
                    mc.write(p, struct.pack('<H', v & 0xffff))
                else:
                    mc.write(p, struct.pack('<I', v & 0xffffffff))
                count += 1
        elif conv in 'feg':
            k = pos
            while k < lim and (src[k].isdigit() or src[k] in '+-.eE'):
                k += 1
            try:
                v = float(src[pos:k])
            except ValueError:
                return count
            pos = k
            if not suppress:
                p = args.u32()
                mc.write(p, struct.pack('<d', v) if 'l' in size else struct.pack('<f', v))
                count += 1
        elif conv == 's':
            k = pos
            while k < lim and not src[k].isspace():
                k += 1
            s = src[pos:k]
            pos = k
            if not suppress:
                p = args.u32()
                ww = wide if 'l' not in size and 'h' not in size else ('l' in size)
                mc.write(p, s.encode('utf-16-le') + b'\0\0' if ww else s.encode('latin-1', 'replace') + b'\0')
                count += 1
        elif conv == 'c':
            n = width or 1
            s = src[pos:pos + n]
            pos += n
            if not suppress:
                p = args.u32()
                mc.write(p, s.encode('utf-16-le') if wide else s.encode('latin-1', 'replace'))
                count += 1
        else:
            raise OracleError(f'scanf conversion %{conv} not modelled (format {fmt!r})')
    return count


def sscanf(mc, s, fmt, *_):
    return _scan(mc, _cstr(mc, s).decode('latin-1'), _cstr(mc, fmt).decode('latin-1'),
                 Args(mc, esp(mc) + 12), False)


def swscanf(mc, s, fmt, *_):
    return _scan(mc, ''.join(chr(x) for x in _wstr(mc, s)), ''.join(chr(x) for x in _wstr(mc, fmt)),
                 Args(mc, esp(mc) + 12), True)


def wcstol(mc, s, end, base, *_):
    text = ''.join(chr(x) for x in _wstr(mc, s))
    j = 0
    while j < len(text) and text[j].isspace():
        j += 1
    k = j
    if k < len(text) and text[k] in '+-':
        k += 1
    b = base or 10
    if base in (0, 16) and text[k:k + 2].lower() == '0x':
        k += 2
        b = 16
    elif base == 0 and text[k:k + 1] == '0':
        b = 8
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'[:b]
    m = k
    while m < len(text) and text[m].lower() in digits:
        m += 1
    if m == k:
        v, m = 0, 0
    else:
        v = int(text[j:m].replace('0x', '').replace('0X', ''), b) if b != 16 else \
            int(text[k:m], 16) * (-1 if text[j] == '-' else 1)
    v = max(-0x80000000, min(0x7fffffff, v))
    if end:
        mc.write(end, struct.pack('<I', s + 2 * m))
    return v & 0xffffffff


def strtod(mc, s, end, *_):
    """Returns the double in st0 is not possible from a Python import
    stand-in; the game's callers are checked when this is reached."""
    raise OracleError('strtod reached: returns in st0, not modelled')
