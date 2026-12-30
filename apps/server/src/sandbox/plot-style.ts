/**
 * How plots look when the code says nothing about it, in the format of Matplotlib. Any two of the
 * first three colours can be told apart, and each of the eight from the one after it, also by people
 * who see red or green badly. In Matplotlib's own, they see its green and its orange as one. After
 * eight, lines are dashed.
 */
export const MATPLOTLIBRC = `
font.size: 12
lines.linewidth: 2
axes.grid: True
axes.axisbelow: True
grid.alpha: 0.35
axes.spines.top: False
axes.spines.right: False
axes.prop_cycle: cycler('linestyle', ['-', '--']) * cycler('color', ['257de0', 'f47230', '00b894', 'f2a600', 'ee7fac', '008a17', '6a4ce2', 'ec4647'])
`;

/**
 * What a file of settings can't say, as a module of Python. The end of `pyplot.py` imports it
 * (`pyodide-worker.ts`).
 */
export const PLOT_STYLE = String.raw`
import os
import warnings

import matplotlib as mpl
from matplotlib import style
from matplotlib.axes import Axes
from matplotlib.axis import Axis, XAxis, YAxis
from matplotlib.transforms import Bbox

MAX_DPI = 144
MAX_SIDE = 1600
MARGIN = 0.1
SPACES = ("left", "right", "bottom", "top", "wspace", "hspace")

_ours = mpl.rc_params_from_file(os.environ["MATPLOTLIBRC"], use_default_template=False)
_use = style.core.use
_clear = Axes.clear
_grid = Axis.grid
_add_image = Axes.add_image
_make_twin_axes = Axes._make_twin_axes
_tick_right = YAxis.tick_right
_tick_top = XAxis.tick_top


def use(name):
    """A style with a name comes whole, with nothing of ours in it."""
    if not isinstance(name, dict):
        default = mpl.rcParamsDefault
        mpl.rcParams.update({key: default[key] for key in _ours if mpl.rcParams[key] == _ours[key]})
    _use(name)


def clear(self):
    _clear(self)
    # Only now: Matplotlib sets the grid for itself while it makes the axes.
    self._has_our_grid = mpl.rcParams["axes.grid"] == _ours["axes.grid"]


def drop_grid(axes):
    """Once the code says something about the grid, all is as if there had been none."""
    if getattr(axes, "_has_our_grid", False):
        axes._has_our_grid = False
        for axis in axes._axis_map.values():
            _grid(axis, False)


def axes_grid(self, visible=None, which="major", axis="both", **kwargs):
    mpl._api.check_in_list(["x", "y", "both"], axis=axis)
    # This is what there is already. pandas asks for it because of our settings.
    if not (visible is True and which == "major" and axis == "both" and not kwargs):
        drop_grid(self)
    for name in "xy" if axis == "both" else axis:
        _grid(self._axis_map[name], visible, which=which, **kwargs)


def axis_grid(self, visible=None, which="major", **kwargs):
    drop_grid(self.axes)
    _grid(self, visible, which=which, **kwargs)


def add_image(self, image):
    drop_grid(self)
    return _add_image(self, image)


def make_twin_axes(self, *args, **kwargs):
    """The lines of a second grid would not meet those of the first."""
    twin = _make_twin_axes(self, *args, **kwargs)
    drop_grid(twin)
    return twin


def tick_right(self):
    _tick_right(self)
    self.axes.spines["right"].set_visible(True)


def tick_top(self):
    _tick_top(self)
    self.axes.spines["top"].set_visible(True)


style.use = style.core.use = use
Axes.clear = clear
Axes.grid = axes_grid
Axis.grid = axis_grid
Axes.add_image = add_image
Axes._make_twin_axes = make_twin_axes
YAxis.tick_right = tick_right
XAxis.tick_top = tick_top


def needs_room(figure):
    """Whether it has several plots, and the code has not said where things go."""
    titles = {figure._suptitle, figure._supxlabel, figure._supylabel}
    if figure.get_layout_engine() or figure.subfigs or figure.legends or set(figure.texts) - titles:
        return False
    if any(getattr(figure.subplotpars, side) != mpl.rcParams["figure.subplot." + side] for side in SPACES):
        return False
    places = set()
    for axes in figure.axes:
        if not axes.get_subplotspec() or not axes.get_in_layout():
            return False
        spec = axes.get_subplotspec().get_topmost_subplotspec()
        if any(getattr(spec.get_gridspec(), side) is not None for side in SPACES):
            return False
        places.add((spec.num1, spec.num2))
    return len(places) > 1


def save(figure, path):
    """Without the empty margins, and with room between plots, whose labels would run into each other."""
    if needs_room(figure):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            figure.tight_layout()
    figure.draw_without_rendering()
    width, height = figure.get_size_inches()
    # A legend can be beside the plot. What is farther away is a text at a wrong place, say, and would
    # make all the rest tiny.
    around = Bbox.from_extents(-width / 2, -height / 2, 1.5 * width, 1.5 * height)
    box = figure.get_tightbbox()
    if not (around.contains(*box.min) and around.contains(*box.max)):
        near = around.transformed(figure.dpi_scale_trans)
        for artist in (*figure.texts, *(it for axes in figure.axes for it in axes.get_default_bbox_extra_artists())):
            place = artist.get_tightbbox()
            if place and not place.overlaps(near):
                artist.set_in_layout(False)
        box = figure.get_tightbbox()
    box = Bbox.intersection(box.padded(MARGIN), around) or figure.bbox_inches
    dpi = min(MAX_DPI, MAX_SIDE / max(box.width, box.height))
    figure.savefig(path, format="png", dpi=dpi, bbox_inches=box)
`;
