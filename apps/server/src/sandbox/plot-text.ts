/**
 * Text from right to left in plots, as a module of Python. Matplotlib before 3.11 draws one character
 * after another from the left and joins none, so Arabic can't be read. The end of `backend_agg.py`
 * imports this (`pyodide-worker.ts`). Lines without such letters go the way they always did, and only
 * the first that has some loads `SHAPER`.
 */
export const PLOT_TEXT = String.raw`
import re

from matplotlib.backend_bases import RendererBase
from matplotlib.backends.backend_agg import RendererAgg
from matplotlib.font_manager import fontManager
from matplotlib.text import Text
from matplotlib.textpath import TextToPath

_first_letter = re.compile(r"[^\W\d_]").search
_is_rtl = re.compile("[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]").search
_path = TextToPath.get_text_path
_size = RendererAgg.get_text_width_height_descent
_draw = RendererAgg.draw_text
_align = Text._get_multialignment


def outline(prop, s, ismath):
    from _fairuz_shaper import outline
    return outline(prop.copy(), s, ismath, tuple(fontManager._find_fonts_by_props(prop)))


def get_text_path(self, prop, s, ismath=False):
    if ismath == "TeX" or not _is_rtl(s):
        return _path(self, prop, s, ismath)
    verts, codes, *_ = outline(prop, s, ismath)
    return verts, codes


def get_text_width_height_descent(self, s, prop, ismath):
    if ismath == "TeX" or not _is_rtl(s):
        return _size(self, s, prop, ismath)
    *_, width, bottom, top = outline(prop, s, ismath)
    scale = self.points_to_pixels(prop.get_size_in_points()) / TextToPath.FONT_SCALE
    return width * scale, (top - bottom) * scale, -bottom * scale


def draw_text(self, gc, x, y, s, prop, angle, ismath=False, mtext=None):
    draw = _draw if ismath == "TeX" or not _is_rtl(s) else RendererBase.draw_text
    draw(self, gc, x, y, s, prop, angle, ismath, mtext)


def get_multialignment(self):
    """Several lines begin on the right."""
    align = _align(self)
    if align == "left" and self._multialignment is None and _is_rtl(self._text):
        letter = _first_letter(self._text)
        if letter and _is_rtl(letter[0]):
            return "right"
    return align


Text._get_multialignment = get_multialignment
TextToPath.get_text_path = get_text_path
RendererAgg.get_text_width_height_descent = get_text_width_height_descent
RendererAgg.draw_text = draw_text
`;

/** Turns a line into the outline of its letters. What it knows of them is in Unicode and in the font. */
export const SHAPER = String.raw`
import functools
import re
import unicodedata

import numpy as np
from matplotlib import cbook, font_manager
from matplotlib._text_helpers import layout
from matplotlib.ft2font import LoadFlags
from matplotlib.path import Path
from matplotlib.textpath import TextToPath, text_to_path

from _fairuz_plot_text import _is_rtl, _path

MATH = "\ufffc"
LAM = "\u0644"
# The long line that makes a word wider, and the joiner without a width.
JOINERS = ("\u0640", "\u200d")
PAIRS = dict(zip("([{", ")]}"))
MIRRORED = "()[]{}<>\u00ab\u00bb\u2039\u203a\u2264\u2265\u226a\u226b\u27e8\u27e9"
MIRROR = {a: MIRRORED[i ^ 1] for i, a in enumerate(MIRRORED)}


@functools.cache
def forms():
    """How a letter looks where it is in a word, as Unicode lists it: {"b": {"initial": ...}}."""
    found = {}
    for code in (*range(0xFB50, 0xFC00), *range(0xFE80, 0xFEFD)):
        kind, *letters = unicodedata.decomposition(chr(code)).split() or [""]
        text = "".join(chr(int(letter, 16)) for letter in letters)
        found.setdefault(text, {}).setdefault(kind[1:-1], chr(code))
    return found


def ink(verts, codes):
    """Without the points that only close a shape. They are at 0, wherever that is."""
    return verts[np.asarray(codes) != Path.CLOSEPOLY]


def goes_back(char):
    """Whether the letter before can be joined to this one."""
    return char in JOINERS or "final" in forms().get(char, {})


def shape(text):
    """The letters of a line in the form that each has there, as [letter, marks]."""
    # Text of a PDF can have the forms in it already.
    text = re.sub("[\ufb50-\ufbff\ufe80-\ufefc]", lambda m: unicodedata.normalize("NFKC", m[0]), text)
    letters = []
    for char in unicodedata.normalize("NFC", text):
        if letters and unicodedata.combining(char) and _is_rtl(letters[-1][0]):
            letters[-1][1].append((char, 0))
        else:
            letters.append([char, []])

    # Lam and alef are one shape. A mark remembers on which of the two it is.
    for i in range(len(letters) - 2, -1, -1):
        (char, marks), (after, its_marks) = letters[i : i + 2]
        if char == LAM and LAM + after in forms():
            letters[i : i + 2] = [[char + after, marks + [(mark, 1) for mark, _ in its_marks]]]

    shaped = []
    goes_on = False
    for (char, marks), (after, _) in zip(letters, letters[1:] + [["", []]]):
        has = forms().get(char, {})
        joins_before = goes_on and "final" in has
        joins_after = "initial" in has and goes_back(after)
        kind = {
            (True, True): "medial",
            (True, False): "final",
            (False, True): "initial",
            (False, False): "isolated",
        }[joins_before, joins_after]
        goes_on = char in JOINERS or "initial" in has
        # The sign that doubles a letter goes under a vowel, in whichever order they were written.
        marks.sort(key=lambda mark: (mark[1], mark[0] != "\u0651"))
        shaped.append([has.get(kind, char), marks])
    return shaped


def levels(chars):
    """
    The level of each character: odd is from right to left. This is the bidirectional algorithm of
    Unicode (UAX 9) for one line without its control characters.
    """
    kinds = [unicodedata.bidirectional(char) or "L" for char in chars]
    base = next((int(kind != "L") for kind in kinds if kind in ("L", "R", "AL")), 0)
    around = "R" if base else "L"
    size = len(chars)

    def runs(wanted):
        start = None
        for i in range(size + 1):
            if i < size and kinds[i] in wanted:
                start = i if start is None else start
            elif start is not None:
                yield start, i
                start = None

    before = around
    for i, kind in enumerate(kinds):
        if kind in ("NSM", "BN"):
            kinds[i] = before
        before = kinds[i]
    strong = around
    for i, kind in enumerate(kinds):
        if kind in ("L", "R", "AL"):
            strong = kind
        elif kind == "EN" and strong == "AL":
            kinds[i] = "AN"
    kinds = ["R" if kind == "AL" else kind for kind in kinds]
    # Not in the algorithm, which lets programs decide such things: -5 would be 5- and °C would be C°.
    for i, char in enumerate(chars[:-1]):
        is_sign = (
            char in "+-\u2212\u00b1"
            and (i == 0 or kinds[i - 1] in ("WS", "ON"))
            and chars[i + 1].isascii()
            and kinds[i + 1] in ("EN", "AN")
        )
        if is_sign or char == "\u00b0" and kinds[i + 1] == "L":
            kinds[i] = kinds[i + 1]
    for i in range(1, size - 1):
        if kinds[i - 1] == kinds[i + 1] and (kinds[i], kinds[i + 1]) in (("ES", "EN"), ("CS", "EN"), ("CS", "AN")):
            kinds[i] = kinds[i + 1]
    for start, end in list(runs(("ET",))):
        if "EN" in (kinds[start - 1] if start else "", kinds[end] if end < size else ""):
            kinds[start:end] = ["EN"] * (end - start)
    strong = around
    for i, kind in enumerate(kinds):
        if kind in ("L", "R"):
            strong = kind
        elif kind == "EN" and strong == "L":
            kinds[i] = "L"
        elif kind in ("ES", "ET", "CS"):
            kinds[i] = "ON"

    side = {"L": "L", "R": "R", "EN": "R", "AN": "R"}
    open_ones, pairs = [], []
    for i, char in enumerate(chars):
        if kinds[i] != "ON":
            continue
        if char in PAIRS:
            open_ones.append((PAIRS[char], i))
        else:
            for depth in range(len(open_ones) - 1, -1, -1):
                if open_ones[depth][0] == char:
                    pairs.append((open_ones[depth][1], i))
                    del open_ones[depth:]
                    break
    for start, end in sorted(pairs):
        inside = {side.get(kind) for kind in kinds[start + 1 : end]} - {None}
        if around in inside:
            kinds[start] = kinds[end] = around
        elif inside:
            before = next((side[kind] for kind in kinds[start - 1 :: -1] if kind in side), around) if start else around
            kinds[start] = kinds[end] = before
    for start, end in list(runs(("ON", "WS", "S", "B"))):
        left = side[kinds[start - 1]] if start else around
        right = side[kinds[end]] if end < size else around
        kinds[start:end] = [left if left == right else around] * (end - start)
    found = [{"L": 2 * base, "R": 1}.get(kind, 2) for kind in kinds]
    for i in range(size - 1, -1, -1):
        if not chars[i].isspace():
            break
        found[i] = base
    return found


def from_left(levels):
    """The places of a line in the order in which they are drawn."""
    order = list(range(len(levels)))
    for level in (2, 1):
        start = 0
        while start < len(order):
            end = start
            while end < len(order) and levels[order[end]] >= level:
                end += 1
            order[start:end] = order[start:end][::-1]
            start = end + 1
    return order


def visual(text):
    """The letters from left to right, for where a mark can't be placed."""
    shaped = shape(text)
    found = levels([char for char, _ in shaped])
    line = [MIRROR.get(char, char) if level % 2 else char for (char, _), level in zip(shaped, found)]
    return "".join(line[i] for i in from_left(found) if unicodedata.category(line[i]) != "Cf")


@functools.cache
def anchors(path):
    """Finds how far a mark is from the start of what it is on, by what the font says."""
    from fontTools.ttLib import TTFont

    font = TTFont(path, lazy=True)
    names = font.getBestCmap()
    tables = {4: [], 5: [], 6: []}
    for lookup in font["GPOS"].table.LookupList.Lookup:
        for table in lookup.SubTable:
            table = getattr(table, "ExtSubTable", table)
            if table.LookupType in tables:
                tables[table.LookupType].append(table)

    def places(on, part, mark):
        on, mark = names.get(ord(on)), names.get(ord(mark))
        for table in tables[4]:
            if on in table.BaseCoverage.glyphs and mark in table.MarkCoverage.glyphs:
                record = table.BaseArray.BaseRecord[table.BaseCoverage.glyphs.index(on)].BaseAnchor
                yield table.MarkArray, table.MarkCoverage, record
        for table in tables[5]:
            if on in table.LigatureCoverage.glyphs and mark in table.MarkCoverage.glyphs:
                parts = table.LigatureArray.LigatureAttach[table.LigatureCoverage.glyphs.index(on)].ComponentRecord
                yield table.MarkArray, table.MarkCoverage, parts[min(part, len(parts) - 1)].LigatureAnchor
        for table in tables[6]:
            if on in table.Mark2Coverage.glyphs and mark in table.Mark1Coverage.glyphs:
                record = table.Mark2Array.Mark2Record[table.Mark2Coverage.glyphs.index(on)].Mark2Anchor
                yield table.Mark1Array, table.Mark1Coverage, record

    @functools.cache
    def offset(on, part, mark):
        for marks, coverage, record in places(on, part, mark):
            own = marks.MarkRecord[coverage.glyphs.index(names[ord(mark)])]
            anchor = record[own.Class]
            if anchor:
                scale = TextToPath.FONT_SCALE / font["head"].unitsPerEm
                return (
                    (anchor.XCoordinate - own.MarkAnchor.XCoordinate) * scale,
                    (anchor.YCoordinate - own.MarkAnchor.YCoordinate) * scale,
                )
        return None

    return offset


def math(prop, text):
    """The outline and the width of a formula. Words in it are drawn from the left, like all of it."""
    if _is_rtl(text):
        # The only letters for formulas that have these too, and only upright.
        prop.set_math_fontfamily("dejavusans")
        word = "[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u200c]+"
        text = re.sub(
            r"\\text\s*\{([^{}]*)\}|(" + word + r"(?:\s+" + word + ")*)",
            lambda found: r"\text{" + visual(found[1] or found[2] or "") + "}",
            text,
        )
    verts, codes = _path(text_to_path, prop, text, True)
    prop.set_size(TextToPath.FONT_SCALE)
    return verts, codes, text_to_path.mathtext_parser.parse(text, TextToPath.DPI, prop)[0]


@functools.lru_cache(1024)
def outline(prop, line, ismath, fonts):
    """
    The outline of a line, its width, and how far it goes below and above the line, at the size that
    TextToPath has. The fonts are in the key.
    """
    pieces = re.split(r"(?<!\\)\$", line) if ismath else [line]
    formulas = iter(pieces[1::2])
    text = MATH.join(piece.replace(r"\$", "$").replace(MATH, "") for piece in pieces[::2])
    shaped = shape(text)
    found = levels([char for char, _ in shaped])
    formula_at = {i: "$" + next(formulas) + "$" for i, (char, _) in enumerate(shaped) if ismath and char == MATH}

    # What has no such letters keeps the font that was asked for, and so do the numbers.
    weight = prop.get_weight()
    is_bold = font_manager.weight_dict.get(weight, weight) >= 600
    path = str(cbook._get_data_path("fonts/ttf", "DejaVuSans-Bold.ttf" if is_bold else "DejaVuSans.ttf"))
    runs = []
    for i in from_left(found):
        char, marks = shaped[i]
        if i in formula_at:
            runs.append(("math", formula_at[i]))
            continue
        if unicodedata.category(char) == "Cf":
            continue
        kind = "rtl" if _is_rtl(char) else "text"
        if not runs or runs[-1][0] != kind:
            runs.append((kind, []))
        runs[-1][1].append((MIRROR.get(char, char) if found[i] % 2 else char, marks))

    all_verts, all_codes = [np.empty((0, 2))], []
    x = 0

    def add(verts, codes, dx, dy=0):
        if len(verts):
            all_verts.append(np.asarray(verts) + [dx, dy])
            all_codes.extend(codes)

    for kind, run in runs:
        if kind == "math":
            verts, codes, width = math(prop.copy(), run)
            add(verts, codes, x)
            x += width
            continue
        if kind == "rtl":
            font = font_manager.get_font(path)
            font.set_size(TextToPath.FONT_SCALE, TextToPath.DPI)
        else:
            font = text_to_path._get_font(prop)
        end = x
        for item, (char, marks) in zip(layout("".join(char for char, _ in run), font), run):
            start = x + item.x
            add(*item.ft_object.get_path(), start)
            glyph = item.ft_object.load_glyph(item.glyph_idx, flags=LoadFlags.NO_HINTING)
            end = start + glyph.linearHoriAdvance / 65536
            # What a mark can be on: the letter, and the marks before it.
            below = [(char, None, start, 0)]
            for mark, part in marks:
                if not font.get_char_index(ord(mark)):
                    continue
                font.load_char(ord(mark), flags=LoadFlags.NO_HINTING)
                verts, codes = font.get_path()
                for on, its_part, on_x, on_y in reversed(below):
                    offset = anchors(path)(on, part, mark) if its_part in (None, part) else None
                    if offset:
                        at = on_x + offset[0], on_y + offset[1]
                        break
                else:
                    # The font has no place for it: in the middle, at the height it has by itself.
                    sides = ink(verts, codes)[:, 0]
                    at = (start + end - sides.min() - sides.max()) / 2, 0
                add(verts, codes, *at)
                below.append((mark, part, *at))
        x = end
    verts = np.concatenate(all_verts)
    heights = ink(verts, all_codes)[:, 1]
    return verts, all_codes, x, heights.min(initial=0), heights.max(initial=0)
`;
