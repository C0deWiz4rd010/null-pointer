"""Hex tiles and the circuit board they sit in."""
import math
import random

from kit import *

# Large flat faces are matt: a coat would mirror the lamps as bright squares.
for _name in ('black', 'mask', 'mask_dark', 'blue', 'patina_dark', 'yellow', 'steel_dark', 'red_dark'):
    _colour, _metal, _rough, _coat, _glow = LOOKS[_name]
    LOOKS['face_' + _name] = (_colour, 0, 0.6, 0, 0)

THICK = 0.2
TOP = THICK


KIT_LOOKS = dict(LOOKS)


def pad(top='face_mask', rim='gold', inner=True):
    """The body of every tile: a black carrier, a gold contact ring and the coloured face."""
    prism(hexagon(0.96), THICK - 0.05, (0, 0, 0), 'black', 0.03)
    prism(hexagon(0.93), 0.05, (0, 0, THICK - 0.055), rim, 0.02)
    prism(hexagon(0.87), 0.05, (0, 0, THICK - 0.045), top, 0.015)
    if inner:
        for i in range(6):
            a = math.radians(60 * i - 30)
            cyl(0.035, 0.02, (0.76 * math.cos(a), 0.76 * math.sin(a), TOP + 0.005), 'gold', 0.005, sides=20)


def label(body, material='silk', y=-0.66):
    text(body, 0.2, (0, y, TOP + 0.004), material, depth=0.004)


def trace(points, material='mask_light', width=0.018, z=TOP + 0.004):
    tube([(x, y, z) for x, y in points], width, material, smooth=False)


def plain(variant):
    pad()
    if variant == 0:
        trace([(-0.5, 0.42), (-0.2, 0.42), (0.1, 0.12), (0.52, 0.12)])
        trace([(-0.5, 0.3), (-0.25, 0.3), (0.05, 0.0), (0.52, 0.0)])
        trace([(-0.5, -0.4), (0.0, -0.4), (0.25, -0.15), (0.52, -0.15)])
    elif variant == 1:
        for x in (-0.18, 0, 0.18):
            trace([(x - 0.2, 0.55), (x - 0.2, 0.2), (x + 0.2, -0.2), (x + 0.2, -0.55)])
    else:
        trace([(0.5, 0.3), (0.2, 0.3), (-0.05, 0.05), (-0.05, -0.5)])
        trace([(0.5, 0.42), (0.14, 0.42), (-0.17, 0.11), (-0.17, -0.5)])
    for x, y in {0: [(0.52, 0.12), (-0.5, 0.42)], 1: [(-0.02, -0.55), (-0.38, 0.55)], 2: [(0.5, 0.3), (-0.17, -0.5)]}[variant]:
        cyl(0.045, 0.012, (x, y, TOP + 0.004), 'gold', 0, sides=24)


def carriage_return():
    """0x0D throws everyone back: a bumper ring with a return arrow."""
    pad('face_blue')
    torus(0.52, 0.055, (0, 0.04, TOP + 0.05), 'silk')
    for x, y, a in around(6, 0.52):
        cyl(0.07, 0.12, (x, y + 0.04, TOP + 0.05), 'steel', 0.02)
    tube([(0.2, 0.24, TOP + 0.02), (0.2, 0.0, TOP + 0.02), (-0.12, 0.0, TOP + 0.02)], 0.045, 'gold', smooth=False)
    prism([(-0.1, 0.15), (-0.3, 0.0), (-0.1, -0.15)], 0.06, (0, 0, TOP), 'gold', 0.01)
    label('0D')


def line_feed():
    """0x0A carries you on: a conveyor with chevrons."""
    pad('face_patina_dark')
    box((0.72, 0.86, 0.05), (0, 0.06, TOP + 0.02), 'black', 0.02)
    for i in range(3):
        y = 0.36 - i * 0.27
        prism([(-0.26, y), (0, y + 0.16), (0.26, y), (0.26, y - 0.1), (0, y + 0.06), (-0.26, y - 0.1)], 0.05, (0, -0.04, TOP + 0.03), 'glow_mint' if i == 0 else 'patina', 0.01)
    for x in (-0.4, 0.4):
        cyl(0.045, 0.9, (x, 0.06, TOP + 0.05), 'steel', 0.01, rot=(90, 0, 0))
    label('0A')


def high_bit():
    """0x80 doubles: a copper coil between two terminals."""
    pad('face_yellow')
    cyl(0.4, 0.05, (0, 0.06, TOP + 0.02), 'black', 0.02)
    for i in range(4):
        torus(0.31 - i * 0.012, 0.042, (0, 0.06, TOP + 0.07 + i * 0.07), 'copper')
    cyl(0.18, 0.3, (0, 0.06, TOP + 0.15), 'steel_dark', 0.03)
    cyl(0.1, 0.05, (0, 0.06, TOP + 0.31), 'glow_amber', 0.01)
    label('80', 'black')


def null_pointer():
    """0x00 is a hole in memory."""
    prism(hexagon(0.96), THICK - 0.05, (0, 0, 0), 'black', 0.03)
    ring = prism(hexagon(0.93), 0.07, (0, 0, THICK - 0.055), 'face_steel_dark', 0.02)
    hole = cyl(0.62, 1, (0, 0.04, 0), 'black', 0, sides=64)
    hole.hide_render = True
    for o in [x for x in bpy.data.objects if x is not hole and x.type == 'MESH']:
        cut = o.modifiers.new('hole', 'BOOLEAN')
        cut.object = hole
    ring.modifiers.move(1, 0)
    # The shaft is painted: every step is darker and shifted, as if it were deeper.
    for i, look in enumerate(['mask_light', 'mask', 'mask_dark', 'void', 'void']):
        cyl(0.63 - i * 0.095, 0.03, (0, 0.04 - i * 0.03, TOP - 0.06 + i * 0.004), look, 0, sides=64)
    for i in range(6):
        a = math.radians(60 * i - 30)
        bolt((0.8 * math.cos(a), 0.8 * math.sin(a), TOP + 0.02), 'steel', 0.05)
    label('00', y=-0.735)


def overflow():
    """0xFF runs hot: cracked plates over embers."""
    pad('ember', 'copper', inner=False)
    random.seed(7)
    plates = [
        [(-0.72, 0.36), (-0.3, 0.62), (-0.14, 0.3), (-0.42, 0.06), (-0.72, 0.1)],
        [(-0.24, 0.66), (0.0, 0.8), (0.36, 0.6), (0.26, 0.24), (-0.07, 0.3)],
        [(0.42, 0.56), (0.72, 0.38), (0.72, -0.02), (0.44, -0.04), (0.33, 0.22)],
        [(-0.72, 0.02), (-0.4, -0.02), (-0.2, -0.32), (-0.42, -0.58), (-0.72, -0.4)],
        [(-0.35, 0.03), (-0.1, 0.24), (0.25, 0.17), (0.36, -0.08), (0.14, -0.3), (-0.13, -0.32)],
        [(0.72, -0.1), (0.42, -0.11), (0.2, -0.34), (0.34, -0.6), (0.72, -0.4)],
        [(-0.34, -0.62), (-0.13, -0.4), (0.13, -0.4), (0.27, -0.63), (0.0, -0.81)],
    ]
    for p in plates:
        prism(p, 0.08 + random.random() * 0.05, (0, 0, TOP - 0.01), 'red_dark', 0.02, rot=(random.uniform(-3, 3), random.uniform(-3, 3), 0))
    text('FF', 0.2, (0, -0.58, TOP + 0.12), 'silk', depth=0.01)


def delete():
    """0x7F shreds: two rollers with teeth behind a slot."""
    pad('face_red_dark')
    box((1.02, 0.56, 0.06), (0, 0.1, TOP), 'black', 0.03)
    for y, shift in ((0.22, 0), (0.0, 0.07)):
        cyl(0.07, 0.94, (0, y, TOP + 0.03), 'steel_dark', 0, rot=(0, 90, 0))
        for i in range(7):
            cyl(0.13, 0.05, (-0.42 + i * 0.14 + shift / 2, y, TOP + 0.03), 'steel', 0.005, rot=(0, 90, 0), sides=10)
    for x in (-0.58, 0.58):
        box((0.1, 0.62, 0.12), (x, 0.1, TOP + 0.05), 'yellow', 0.02)
    label('7F', y=-0.5)


def wall():
    """A closed hex: a steel vault with a padlock on its lid."""
    pad('face_steel_dark', 'steel')
    prism(hexagon(0.76), 0.34, (0, 0, TOP - 0.02), 'steel_dark', 0.04)
    prism(hexagon(0.8), 0.07, (0, 0, TOP + 0.3), 'yellow', 0.025)
    prism(hexagon(0.66), 0.05, (0, 0, TOP + 0.35), 'face_black', 0.02)
    for i in range(6):
        a = math.radians(60 * i - 30)
        bolt((0.7 * math.cos(a), 0.7 * math.sin(a), TOP + 0.38), 'steel', 0.045)
    box((0.42, 0.34, 0.12), (0, -0.08, TOP + 0.44), 'gold', 0.04)
    torus(0.15, 0.045, (0, 0.12, TOP + 0.44), 'steel')
    cyl(0.05, 0.03, (0, -0.05, TOP + 0.505), 'black', 0.005)
    box((0.04, 0.13, 0.03), (0, -0.13, TOP + 0.5), 'black', 0.005)


TILES = {
    'tile-0': lambda: plain(0), 'tile-1': lambda: plain(1), 'tile-2': lambda: plain(2),
    'tile-0x0D': carriage_return, 'tile-0x0A': line_feed, 'tile-0x80': high_bit,
    'tile-wall': wall, 'tile-0x00': null_pointer, 'tile-0xFF': overflow, 'tile-0x7F': delete,
}


# ── The board around the tiles ───────────────────────────────────────────────

def chip(at, size, legs, name, rot=0):
    g = group(at, (0, 0, rot))
    w, d = size
    box((w, d, 0.24), (0, 0, 0.17), 'face_black', 0.03, parent=g)
    cyl(0.07, 0.01, (-w / 2 + 0.18, -d / 2 + 0.18, 0.292), 'steel_dark', 0, parent=g)
    text(name, min(w, d) * 0.17, (0, 0, 0.292), 'bone', depth=0.002, parent=g)
    for i in range(legs):
        x = -w / 2 + w * (i + 0.5) / legs
        for s in (-1, 1):
            box((w / legs * 0.45, 0.16, 0.04), (x, s * (d / 2 + 0.07), 0.05), 'gold', 0.01, parent=g)


def can(at, radius, height, stripe='silk'):
    x, y, _ = at
    cyl(radius, height, (x, y, height / 2 + 0.04), 'blue', 0.05)
    cyl(radius * 0.86, 0.02, (x, y, height + 0.045), 'steel', 0.005)
    box((radius * 1.2, 0.012, 0.01), (x, y, height + 0.058), 'steel_dark', 0)
    box((0.012, radius * 1.2, 0.01), (x, y, height + 0.058), 'steel_dark', 0)
    cyl(radius * 1.12, 0.06, (x, y, 0.03), 'black', 0.01)
    box((radius * 0.5, 0.02, height * 0.8), (x + radius * 0.35, y - radius * 0.94, height / 2 + 0.04), stripe, 0.005, rot=(0, 0, 20))


def small_part(at, look, rot=0):
    g = group(at, (0, 0, rot))
    box((0.34, 0.2, 0.12), (0, 0, 0.07), look, 0.02, parent=g)
    for x in (-0.18, 0.18):
        box((0.08, 0.21, 0.13), (x, 0, 0.07), 'steel', 0.015, parent=g)


def heatsink(at, size, fins):
    g = group(at)
    w, d = size
    box((w, d, 0.16), (0, 0, 0.1), 'steel_dark', 0.02, parent=g)
    for i in range(fins):
        box((w / fins * 0.32, d, 0.75), (-w / 2 + w * (i + 0.5) / fins, 0, 0.5), 'steel_dark', 0.012, parent=g)


# One board for each act: colours that replace those of the kit, the two lamps, names of the chips.
# The heap keeps the violet of the kit.
ACTS = {
    'board-heap': {
        'looks': {}, 'lamps': ('#ffd9a0', '#9a7dff'), 'seed': 20,
        'names': ('NP-2038', '0xDEAD', 'ROM', 'MMU', 'IRQ'), 'title': 'NULL_POINTER  REV 2', 'note': 'MEM 0x00-0xFF',
    },
    'board-userland': {
        'looks': {'mask': '#1f6a4c', 'mask_dark': '#0c3527', 'face_mask_dark': '#0c3527', 'mask_light': '#3f9a6c', 'blue': '#c9892b', 'face_blue': '#c9892b'},
        'lamps': ('#fff0c4', '#5fd0ff'), 'seed': 7,
        'names': ('/bin/sh', 'libc.so', 'USB', 'stdin', 'tty0'), 'title': 'USERLAND  RING 3', 'note': 'PID 1-32768',
    },
    'board-ring0': {
        'looks': {'mask': '#5c1a1f', 'mask_dark': '#150b10', 'face_mask_dark': '#150b10', 'mask_light': '#ff4a24', 'blue': '#33272f', 'face_blue': '#33272f', 'ceramic': '#6b5a5c', 'bone': '#a08c84'},
        'glow': {'mask_light': 1.6}, 'lamps': ('#ff8a5a', '#ff2d3c'), 'seed': 33,
        'names': ('KERNEL', 'NMI', 'GDT', 'SMP', 'CR3'), 'title': 'RING 0  NO WAY BACK', 'note': '0xFFFF8000',
    },
}


def vents(low):
    """Slits that glow from below: the core under the last board runs hot."""
    LOOKS['ember'] = ('#ff5a1f', 0, 0.5, 0, 4.0)
    for x, y, turn in [(-5.7, 3.8, 60), (5.7, 3.8, -60), (-5.7, -3.7, -60), (5.7, -3.7, 60)]:
        g = group((x, y, low), (0, 0, turn))
        box((2.7, 1.1, 0.12), (0, 0, 0.06), 'face_black', 0.03, parent=g)
        for i in range(5):
            box((2.3, 0.07, 0.03), (0, -0.4 + i * 0.2, 0.125), 'ember', 0.01, parent=g)


def sockets(low):
    """Plugs for everything a user hangs onto the machine."""
    for x, y in [(-6.6, 4.4), (5.9, 4.9), (-6.3, -3.4), (6.4, -4.0)]:
        g = group((x, y, low))
        box((1.7, 1.0, 0.5), (0, 0, 0.25), 'steel', 0.05, parent=g)
        box((1.4, 0.7, 0.06), (0, 0, 0.5), 'face_black', 0.02, parent=g)
        box((1.2, 0.26, 0.08), (0, 0.08, 0.53), 'ceramic', 0.01, parent=g)
        for i in range(4):
            box((0.14, 0.2, 0.03), (-0.42 + i * 0.28, 0.08, 0.58), 'gold', 0.005, parent=g)


def background(act):
    LOOKS.update(KIT_LOOKS)  # the act before left its colours
    random.seed(act['seed'])
    for name, colour in act['looks'].items():
        _, metal, rough, coat, glow = LOOKS[name]
        LOOKS[name] = (colour, metal, rough, coat, act.get('glow', {}).get(name, glow))
    names = act['names']
    box((40, 40, 0.2), (0, 0, -0.35), 'face_mask_dark', 0)
    # A frame around the 19 hexes, sunk into the board.
    frame = [(4.98 * math.cos(math.radians(60 * i)), 4.98 * math.sin(math.radians(60 * i))) for i in range(6)]
    prism([(x * 1.09, y * 1.09) for x, y in frame], 0.1, (0, 0, -0.27), 'gold', 0.03)
    prism([(x * 1.06, y * 1.06) for x, y in frame], 0.1, (0, 0, -0.25), 'mask', 0.03)
    prism(frame, 0.1, (0, 0, -0.235), 'void', 0.02)
    z = -0.245
    # Traces leave the frame in bundles and turn by 45 degrees, like on a real board.
    for side in (-1, 1):
        for bundle in range(5):
            y0 = -3.7 + bundle * 1.6
            bend = random.uniform(1.0, 2.6)
            drop = random.choice([-1, 1]) * random.uniform(0.6, 1.8)
            for k in range(random.randint(3, 6)):
                y = y0 + k * 0.16
                start = 5.2
                tube([(side * 2, y, z), (side * (start + bend + k * 0.066 * (1 if drop < 0 else -1)), y, z), (side * (start + bend + abs(drop)), y + drop, z), (side * 19, y + drop, z)], 0.03, random.choice(['mask', 'mask', 'mask_light']), smooth=False)
    for side in (-1, 1):
        for bundle in range(3):
            x0 = -2.5 + bundle * 1.9
            for k in range(random.randint(3, 5)):
                x = x0 + k * 0.16
                tube([(x, side * 2, z), (x, side * 7.2, z), (x + 1.2 * side, side * 8.4, z), (x + 1.2 * side, side * 19, z)], 0.03, random.choice(['mask', 'mask_light']), smooth=False)
    for _ in range(120):
        x, y = random.uniform(-14, 14), random.uniform(-10, 11)
        if abs(x) < 6.2 and abs(y) < 5.8:
            continue
        cyl(0.07, 0.03, (x, y, z), 'gold', 0, sides=20)
    low = -0.25
    chip((-9.6, 4.6, low), (3.4, 3.4), 12, names[0])
    chip((9.7, -2.6, low), (3.0, 2.0), 9, names[1])
    chip((-9.3, -3.4, low), (2.2, 3.4), 7, names[2])
    chip((8.6, 7.4, low), (4.2, 1.8), 14, names[3])
    chip((0.8, 8.6, low), (3.2, 1.5), 11, names[4])
    heatsink((-3.9, 8.6, low), (3.2, 2.2), 10)
    heatsink((10.6, 2.6, low), (2.4, 3.0), 8)
    for at, r, h in [((-7.0, 0.9), 0.5, 1.2), ((-8.3, 0.7), 0.5, 1.2), ((-7.6, 1.9), 0.42, 1.0), ((7.4, 4.2), 0.46, 1.1), ((8.1, -5.4), 0.5, 1.2), ((9.4, -5.6), 0.5, 1.2), ((-11.4, 0.6), 0.6, 1.4), ((5.4, 7.3), 0.4, 0.9), ((-6.9, -6.3), 0.46, 1.1)]:
        can((*at, low), r, h)
    for i in range(46):
        x, y = random.uniform(-13, 13), random.uniform(-8.5, 9.5)
        if (abs(x) < 6.6 and abs(y) < 6.0) or any(abs(x - a) < 2.4 and abs(y - b) < 2.2 for a, b in [(-9.6, 4.6), (9.7, -2.6), (-9.3, -3.4), (8.6, 7.4), (0.8, 8.6), (-3.9, 8.6), (10.6, 2.6), (-7.6, 1.2)]):
            continue
        small_part((x, y, low), random.choice(['bone', 'black', 'copper', 'ceramic']), random.choice([0, 90]))
    for x in (-5.6, -4.9, 4.9, 5.6):
        torus(0.2, 0.09, (x, -5.6, low + 0.08), 'copper')
    text(act['title'], 0.42, (-8.6, -7.6, z + 0.03), 'silk', depth=0.003)
    text('J1', 0.4, (6.6, -7.4, z + 0.03), 'silk', depth=0.003)
    text(act['note'], 0.34, (4.7, 6.35, z + 0.03), 'silk', depth=0.003)


def build(name):
    if name in ACTS:
        act = ACTS[name]
        background(act)
        if name == 'board-ring0':
            vents(-0.25)
        if name == 'board-userland':
            sockets(-0.25)
        lights(0.5)
        area((-11, 6, 11), (-3, 1, 0), 4, 4300, act['lamps'][0])
        area((13, -7, 9), (3, 0, 0), 8, 1500, act['lamps'][1])
        camera(27, 15.5, (0, 0.3, 0), px=100)
        return
    TILES[name]()
    lights()
    camera(1.9, 2.1, (0, 0.06, 0.1))
