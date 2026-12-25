"""Props for the stops between fights: market stall, repair bench, haunted terminal and the trophy."""
from kit import *

LOOKS['props_deck'] = ('#2b2d38', 0.1, 0.5, 0.2, 0)
LOOKS['props_wood'] = ('#a8622f', 0, 0.45, 0.35, 0)
LOOKS['props_hood'] = ('#1f7568', 0, 0.55, 0.15, 0)
LOOKS['props_case'] = ('#5d6c80', 0.1, 0.42, 0.4, 0)
LOOKS['props_pcb'] = ('#1f8a50', 0, 0.36, 0.5, 0)
LOOKS['props_amber'] = ('#f59a00', 0, 0.35, 0.3, 0.45)      # low emission, brighter burns out to pink
LOOKS['props_lamp'] = ('#e08a00', 0, 0.6, 0, 0.35)
LOOKS['props_lens'] = ('#e87c00', 0, 0.7, 0, 0.28)
LOOKS['props_mint'] = ('#2fd6a0', 0, 0.4, 0.2, 0.7)
LOOKS['props_shell'] = ('#c9b78c', 0, 0.45, 0.35, 0)
LOOKS['props_shell_dark'] = ('#8a7550', 0, 0.5, 0.25, 0)
LOOKS['props_screen'] = ('#0c4a30', 0, 0.22, 0.6, 0.55)
LOOKS['props_gold'] = ('#ffc540', 0.75, 0.25, 0.2, 0)      # keeps its colour on faces that mirror the dark floor
LOOKS['props_chip'] = ('#343947', 0.05, 0.4, 0.4, 0)
LOOKS['props_paper'] = ('#fff3da', 0, 0.65, 0, 0.1)
LOOKS['props_coffee'] = ('#3a1c0e', 0, 0.2, 0.6, 0)


# ── Helpers ──────────────────────────────────────────────────────────────────

def foot():
    """Neutral stand: black disc with a gold ring. Returns the height to build on."""
    cyl(0.74, 0.1, (0, 0, 0.05), 'black', 0.02)
    cyl(0.7, 0.08, (0, 0, 0.13), 'black', 0.025)
    torus(0.7, 0.034, (0, 0, 0.13), 'gold')
    cyl(0.63, 0.03, (0, 0, 0.17), 'props_deck', 0.01)
    return 0.18


def sub(parent, at=(0, 0, 0), rot=None, scale=1.0):
    g = group(at, rot, scale)
    g.parent = parent
    return g


def limb(points, start, end, material, parent=None):
    """A tube that changes its thickness from start to end."""
    o = tube(points, 1.0, material, parent)
    pts = o.data.splines[0].points
    for i, p in enumerate(pts):
        p.radius = start + (end - start) * i / (len(pts) - 1)
    return o


def bezier(a, c, b, n=14):
    """Points on a quadratic curve."""
    return [tuple((1 - t) ** 2 * p + 2 * t * (1 - t) * q + t * t * r for p, q, r in zip(a, c, b))
            for t in (i / n for i in range(n + 1))]


def rod(a, b, radius, material, parent=None, top=None, sides=48):
    """A straight cylinder from a to b."""
    a, b = Vector(a), Vector(b)
    o = cyl(radius, (b - a).length, (a + b) / 2, material, min(radius * 0.25, 0.015), top=top, sides=sides, parent=parent)
    o.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    return o


def glow(at, power, colour='#ffb050', size=0.06):
    """A small lamp that really lights its surroundings."""
    light = bpy.data.lights.new('glow', 'POINT')
    light.energy = power
    light.color = srgb(colour)[:3]
    light.shadow_soft_size = size
    o = bpy.data.objects.new('glow', light)
    o.location = at
    bpy.context.collection.objects.link(o)


def ram(at, rot, length=0.42, parent=None):
    """A memory stick standing on its contacts."""
    g = group(at, rot)
    if parent:
        g.parent = parent
    box((length, 0.045, 0.17), (0, 0, 0.1), 'props_pcb', 0.01, parent=g)
    box((length * 0.9, 0.05, 0.045), (0, 0, 0.02), 'gold', 0.005, parent=g)
    for i in range(3):
        box((length * 0.22, 0.08, 0.09), ((i - 1) * length * 0.3, 0, 0.115), 'black', 0.01, parent=g)
    return g


def chip(at, rot, size, material='black', parent=None):
    """A square chip lying flat, with legs on two sides."""
    g = group(at, rot)
    if parent:
        g.parent = parent
    box((size, size, size * 0.3), (0, 0, size * 0.2), material, size * 0.07, parent=g)
    for s in (-1, 1):
        for i in (-1, 0, 1):
            box((size * 0.24, size * 0.16, size * 0.1), (s * size * 0.56, i * size * 0.3, size * 0.12), 'gold', 0.005, parent=g)
    return g


# ── Props ────────────────────────────────────────────────────────────────────

def shop():
    """The black market: a chip on its legs as the counter, an awning and a hooded one-eyed trader."""
    z = foot()
    # back wall: a cartridge
    box((1.14, 0.12, 1.4), (0, 0.42, z + 0.7), 'props_case', 0.05)
    for s in (-1, 1):
        box((0.34, 0.2, 0.05), (s * 0.4, 0.3, z + 0.84), 'props_wood', 0.015)
        rod((s * 0.62, 0.22, z), (s * 0.62, 0.22, 1.76), 0.045, 'props_gold')
        cyl(0.075, 0.07, (s * 0.62, 0.22, z + 0.03), 'gold', 0.02)
    for x, w, h, c in ((-0.5, 0.1, 0.24, 'red'), (-0.37, 0.1, 0.2, 'yellow'), (0.36, 0.1, 0.22, 'blue'), (0.49, 0.1, 0.26, 'patina')):
        box((w, 0.14, h), (x, 0.28, z + 0.87 + h / 2), c, 0.02)
    # counter
    box((1.1, 0.4, 0.44), (0, -0.22, z + 0.32), 'props_chip', 0.05)
    for i in range(6):
        x = -0.44 + i * 0.176
        box((0.1, 0.12, 0.05), (x, -0.45, z + 0.42), 'props_gold', 0.015)
        box((0.1, 0.05, 0.42), (x, -0.55, z + 0.23), 'props_gold', 0.015, rot=(-14, 0, 0))
    box((1.24, 0.54, 0.08), (0, -0.24, z + 0.56), 'props_wood', 0.03)
    top = z + 0.6
    # awning
    outer = bezier((0.1, 1.72), (0.28, 1.94), (0.6, 1.98), 10)
    inner = [(y + 0.02, h - 0.06) for y, h in outer]
    for i in range(7):
        x = -0.77 + i * 0.22
        c = 'silk' if i % 2 else 'red'
        prism(outer + inner[::-1], 0.216, (x, 0, 0), c, 0.012, rot=(90, 0, 90))
        flap = [(0.108 * math.cos(a), 0.13 * math.sin(a)) for a in (-math.pi * k / 12 for k in range(13))]
        prism([(0.108, 0.04), (-0.108, 0.04), *flap[::-1]], 0.05, (x + 0.108, 0.14, 1.695), c, 0.012, rot=(90, 0, 0))
    rod((-0.8, 0.6, 1.96), (0.8, 0.6, 1.96), 0.045, 'props_gold')
    # trader
    cyl(0.33, 0.62, (0, 0.1, z + 0.6), 'props_hood', 0.05, top=0.2)
    torus(0.22, 0.085, (0, 0.0, z + 0.84), 'yellow', (-14, 0, 0))
    head = group((0, -0.06, z + 1.04), rot=(-34, 0, 0), scale=1.12)
    ball(0.27, (0, 0.03, 0), 'props_hood', (1.05, 1, 1.05), parent=head)
    limb([(0, 0.06, 0.12), (0, 0.12, 0.3), (0.1, 0.24, 0.34)], 0.2, 0.02, 'props_hood', parent=head)
    ball(0.225, (0, -0.1, -0.01), 'void', (1, 0.8, 1), parent=head)
    torus(0.225, 0.045, (0, -0.17, -0.01), 'props_hood', (90, 0, 0), parent=head)
    torus(0.2, 0.02, (0, -0.215, -0.01), 'yellow', (90, 0, 0), parent=head)
    eye(0.125, (0, -0.27, -0.02), 'props_lens', rim='black', parent=head)
    box((0.29, 0.13, 0.05), (0, -0.31, 0.09), 'steel_dark', 0.02, rot=(12, 10, 0), parent=head)
    # hands: one rests on the counter, one offers a chip
    for side, pts in ((-1, [(-0.24, 0.05, z + 0.86), (-0.5, -0.02, z + 0.86), (-0.42, -0.2, z + 0.7)]),
                      (1, [(0.24, 0.05, z + 0.86), (0.5, -0.04, z + 0.9), (0.33, -0.3, z + 0.76)])):
        limb(pts, 0.06, 0.05, 'steel_dark')
        ball(0.12, pts[0], 'props_hood')
        x, y, h = pts[-1]
        ball(0.075, (x, y, h), 'props_gold')
        for k in (-1, 0, 1):
            ball(0.036, (x + k * 0.045 - side * 0.02, y - 0.065, h - 0.005), 'props_gold')
    chip((0.19, -0.42, z + 0.75), (42, 0, 10), 0.21, 'props_mint')
    # goods
    ram((-0.33, -0.42, top), (-24, 0, 10), 0.48)
    for i in range(4):
        cyl(0.085, 0.032, (0.47 + 0.006 * (i % 2), -0.4, top + 0.018 + i * 0.034), 'gold', 0.008)
    # lantern
    tube([(0.62, 0.2, 1.36), (0.78, 0.0, 1.52), (0.95, -0.1, 1.48), (0.95, -0.1, 1.3)], 0.028, 'props_gold')
    lamp = group((0.95, -0.1, 1.06), scale=1.2)
    cyl(0.105, 0.2, (0, 0, 0), 'props_lamp', 0.02, parent=lamp)
    for x, y, _ in around(4, 0.12, 45):
        cyl(0.014, 0.24, (x, y, 0), 'black', 0, parent=lamp)
    cyl(0.145, 0.04, (0, 0, -0.12), 'props_gold', 0.012, parent=lamp)
    cyl(0.155, 0.1, (0, 0, 0.15), 'props_gold', 0.012, top=0.05, parent=lamp)
    glow((0.7, -0.35, 1.05), 4)
    glow((-0.1, -0.1, 1.6), 2.5)


def rest():
    """The repair bench: a robot arm with a kind face solders a broken board by lamplight."""
    z = foot()
    # bench
    box((1.12, 0.62, 0.6), (0, 0.0, z + 0.31), 'patina_dark', 0.04)
    for s in (-1, 1):
        for h in (0.17, 0.42):
            box((0.34, 0.06, 0.21), (s * 0.36, -0.32, z + h), 'patina', 0.03)
            ball(0.035, (s * 0.36, -0.365, z + h), 'props_gold')
    cyl(0.17, 0.06, (0, -0.33, z + 0.28), 'silk', 0.015, rot=(90, 0, 0))
    box((0.22, 0.05, 0.08), (0, -0.36, z + 0.28), 'red', 0.012)
    box((0.08, 0.05, 0.22), (0, -0.361, z + 0.28), 'red', 0.012)
    box((1.3, 0.72, 0.1), (0, 0.02, z + 0.67), 'props_wood', 0.035)
    top = z + 0.72
    # broken board
    mat_ = group((-0.04, -0.17, top), rot=(0, 0, 6))
    box((0.62, 0.42, 0.025), (0, 0, 0.012), 'props_case', 0.01, parent=mat_)
    pcb = sub(mat_, (0, 0, 0.055))
    box((0.5, 0.32, 0.05), (0, 0, 0), 'props_pcb', 0.012, parent=pcb)
    box((0.13, 0.13, 0.06), (-0.14, 0.04, 0.04), 'black', 0.012, parent=pcb)
    box((0.1, 0.07, 0.06), (0.17, -0.08, 0.04), 'black', 0.012, parent=pcb)
    for i in range(5):
        box((0.045, 0.06, 0.02), (-0.18 + i * 0.07, -0.13, 0.026), 'gold', 0.004, parent=pcb)
    tube([(0.02, 0.15, 0.03), (0.05, 0.06, 0.03), (0.02, 0.0, 0.03), (0.06, -0.09, 0.03)], 0.018, 'ember', smooth=False, parent=pcb)
    # robot arm
    cyl(0.18, 0.09, (0.43, 0.16, top + 0.045), 'steel_dark', 0.025)
    cyl(0.13, 0.12, (0.43, 0.16, top + 0.13), 'orange', 0.03)
    a, b, c = (0.43, 0.16, top + 0.24), (0.66, 0.22, top + 0.72), (0.22, 0.12, top + 0.86)
    rod(a, b, 0.075, 'orange')
    rod(b, c, 0.065, 'orange')
    tube([(0.5, 0.26, top + 0.1), (0.82, 0.34, top + 0.45), (0.7, 0.26, top + 0.86), (0.3, 0.2, top + 0.9)], 0.022, 'black')
    for at, r in ((a, 0.115), (b, 0.115)):
        cyl(r, 0.2, at, 'steel_dark', 0.03, rot=(90, 0, 0))
        cyl(r * 0.55, 0.23, at, 'gold', 0.015, rot=(90, 0, 0))
    head = group((0.08, 0.04, top + 0.8), rot=(-26, -6, 0))
    box((0.46, 0.32, 0.36), (0, 0, 0), 'ceramic', 0.09, parent=head)
    box((0.38, 0.08, 0.25), (0, -0.15, 0), 'black', 0.05, parent=head)
    for x in (-0.09, 0.09):
        ball(0.052, (x, -0.185, 0.035), 'props_mint', (1, 0.5, 1.2), parent=head)
    tube(bezier((-0.06, -0.195, -0.045), (0, -0.195, -0.1), (0.06, -0.195, -0.045), 6), 0.013, 'props_mint', parent=head)
    cyl(0.05, 0.08, (0, 0.02, 0.2), 'gold', 0.015, parent=head)
    # iron
    tip = (0.02, -0.16, top + 0.1)
    grip = (0.07, -0.05, top + 0.56)
    at = lambda t: tuple(p + (q - p) * t for p, q in zip(tip, grip))
    rod(at(0.42), at(1.1), 0.06, 'blue')
    rod(at(0.36), at(0.44), 0.07, 'gold')
    rod(at(0.36), at(0.1), 0.034, 'steel', top=0.024)
    rod(at(0.14), at(0), 0.024, 'glow_amber', top=0.008)
    ball(0.045, tip, 'glow_amber')
    glow((0.0, -0.24, top + 0.16), 1.2, '#ff9a3a', 0.02)
    # lamp
    cyl(0.12, 0.04, (-0.46, 0.2, top + 0.02), 'gold', 0.012)
    rod((-0.46, 0.2, top), (-0.46, 0.2, top + 0.5), 0.025, 'brass')
    cyl(0.235, 0.27, (-0.46, 0.2, top + 0.58), 'props_lamp', 0.012, top=0.14)
    torus(0.235, 0.018, (-0.46, 0.2, top + 0.45), 'gold')
    torus(0.14, 0.016, (-0.46, 0.2, top + 0.715), 'gold')
    glow((-0.42, 0.0, top + 0.34), 4.5)
    # a spool of solder on the floor
    spool = group((0.24, -0.5, z), rot=(0, 0, 0))
    for h in (0.02, 0.15):
        cyl(0.12, 0.03, (0, 0, h), 'props_wood', 0.01, parent=spool)
    for h in (0.05, 0.08, 0.11):
        torus(0.075, 0.021, (0, 0, h), 'steel', parent=spool)
    cyl(0.035, 0.03, (0, 0, 0.16), 'props_deck', 0.005, parent=spool)
    tube([(-0.07, 0, 0.06), (-0.16, -0.07, 0.02), (-0.3, 0.0, 0.015), (-0.42, -0.07, 0.015)], 0.013, 'steel', parent=spool)
    # mug
    mug = group((-0.47, -0.21, top), rot=(0, 0, 200))
    cyl(0.105, 0.21, (0, 0, 0.105), 'silk', 0.02, parent=mug)
    cyl(0.108, 0.05, (0, 0, 0.1), 'blue', 0.005, parent=mug)
    cyl(0.085, 0.01, (0, 0, 0.209), 'props_coffee', 0, parent=mug)
    torus(0.06, 0.022, (0.12, 0, 0.11), 'silk', (90, 0, 0), parent=mug)


def event():
    """The haunted terminal: half mailbox, half CRT, rooted to the board, with a question for you."""
    z = foot()
    # crooked stand
    post = [(0.0, 0.0, z - 0.02), (0.22, 0.0, z + 0.2), (0.16, -0.02, z + 0.42), (-0.22, 0.0, z + 0.52), (-0.02, 0.1, z + 0.9)]
    limb(post, 0.13, 0.1, 'props_wood')
    # cables as roots
    for pts, c, r in [
        ([(0.0, 0, 0.5), (-0.1, -0.16, 0.24), (-0.28, -0.26, 0.22), (-0.22, -0.5, 0.22), (-0.44, -0.62, 0.22), (-0.56, -0.68, 0.02)], 'copper', 0.065),
        ([(0.05, 0, 0.5), (0.18, -0.16, 0.24), (0.14, -0.4, 0.22), (0.36, -0.48, 0.22), (0.38, -0.66, 0.2), (0.5, -0.72, 0.03)], 'red', 0.055),
        ([(0.08, 0.04, 0.48), (0.3, 0.04, 0.24), (0.42, -0.18, 0.22), (0.62, -0.14, 0.22), (0.78, -0.3, 0.16), (0.9, -0.24, 0.02)], 'patina', 0.06),
        ([(-0.02, 0.05, 0.48), (-0.26, 0.06, 0.24), (-0.42, -0.12, 0.22), (-0.62, -0.04, 0.22), (-0.8, -0.18, 0.14), (-0.92, -0.08, 0.02)], 'patina', 0.06),
        ([(-0.02, 0.1, 0.5), (-0.24, 0.3, 0.24), (-0.5, 0.24, 0.22), (-0.66, 0.36, 0.18), (-0.84, 0.3, 0.02)], 'red', 0.05),
        ([(0.06, 0.1, 0.5), (0.3, 0.3, 0.24), (0.52, 0.2, 0.22), (0.68, 0.34, 0.18), (0.86, 0.26, 0.02)], 'copper', 0.055),
        ([(0.02, -0.03, 0.5), (0.02, -0.2, 0.24), (-0.06, -0.4, 0.22), (0.05, -0.5, 0.22), (-0.03, -0.58, 0.21), (0.02, -0.62, 0.2)], 'patina', 0.055),
    ]:
        limb(pts, r, r * 0.3, c)
    # housing with a round top
    t = group((-0.05, 0.1, z + 0.76), rot=(-24, 9, 0), scale=0.86)
    def arch(w, low, mid, n=48):
        return [(-w, low), (w, low)] + [(w * math.cos(math.pi * i / n), mid + w * 0.72 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    prism(arch(0.5, 0.0, 0.78), 0.56, (0, 0.34, 0), 'props_shell', 0.05, rot=(90, 0, 0), parent=t)
    prism(arch(0.55, -0.03, 0.78), 0.12, (0, -0.2, 0), 'props_shell_dark', 0.035, rot=(90, 0, 0), parent=t)
    # screen
    box((0.86, 0.08, 0.72), (0, -0.33, 0.68), 'black', 0.12, parent=t)
    box((0.74, 0.08, 0.6), (0, -0.355, 0.68), 'props_screen', 0.1, parent=t)
    q = [(-0.15, 0.1), (-0.13, 0.22), (0.02, 0.27), (0.17, 0.2), (0.16, 0.06), (0.02, 0.0), (0.0, -0.1)]
    tube([(x, -0.41, 0.67 + h) for x, h in q], 0.046, 'props_amber', parent=t)
    ball(0.055, (0.0, -0.41, 0.67 - 0.21), 'props_amber', parent=t)
    for s in (-1, 1):
        bolt((s * 0.46, -0.27, 0.07), 'props_gold', 0.04, (90, 0, 0), t)
    # slot with a letter
    box((0.62, 0.06, 0.13), (0, -0.33, 0.14), 'black', 0.03, parent=t)
    letter = sub(t, (-0.05, -0.45, 0.08), (20, -8, 0), 1.2)
    box((0.4, 0.03, 0.27), (0, 0, 0), 'props_paper', 0.008, parent=letter)
    tube([(-0.19, -0.02, 0.12), (0, -0.022, -0.02), (0.19, -0.02, 0.12)], 0.009, 'props_shell_dark', smooth=False, parent=letter)
    cyl(0.05, 0.03, (0, -0.02, -0.02), 'red', 0.01, rot=(90, 0, 0), parent=letter)
    # mailbox flag
    cyl(0.07, 0.08, (0.56, 0.02, 0.5), 'gold', 0.02, rot=(0, 90, 0), parent=t)
    box((0.045, 0.07, 0.5), (0.61, 0.02, 0.72), 'red', 0.015, parent=t)
    box((0.05, 0.26, 0.18), (0.61, -0.08, 0.9), 'red', 0.02, parent=t)
    # bent aerial
    tube([(-0.2, 0.1, 1.08), (-0.24, 0.1, 1.24), (-0.12, 0.1, 1.32), (-0.26, 0.1, 1.46)], 0.02, 'steel', smooth=False, parent=t)
    ball(0.055, (-0.26, 0.1, 1.46), 'props_mint', parent=t)
    glow((0, -0.6, 0.75), 2, '#8dff9a')


def leaf(at, angle, size, parent):
    """A laurel leaf in the XZ plane, seen from the front."""
    pts = [(size * i / 8, 0.36 * size * math.sin(math.pi * (i / 8) ** 0.8)) for i in range(9)]
    prism(pts + [(x, -y) for x, y in pts[-2:0:-1]], 0.05, at, 'patina', 0.012, rot=(90, -angle, 0), parent=parent)


def victory():
    """The trophy: a processor cast as a golden cup, crowned, inside a laurel of circuit traces."""
    z = foot()
    cyl(0.46, 0.12, (0, 0, z + 0.06), 'ceramic', 0.03)
    cyl(0.36, 0.22, (0, 0, z + 0.22), 'black', 0.03)
    cyl(0.41, 0.06, (0, 0, z + 0.35), 'props_gold', 0.02)
    plate = group((0, -0.36, z + 0.22), rot=(-8, 0, 0))
    box((0.34, 0.05, 0.13), (0, 0, 0), 'props_gold', 0.02, parent=plate)
    cyl(0.2, 0.08, (0, 0, z + 0.41), 'props_gold', 0.02, top=0.1)
    cyl(0.075, 0.2, (0, 0, z + 0.48), 'props_gold', 0.01)
    ball(0.11, (0, 0, z + 0.53), 'patina', (1, 1, 0.7))
    cup = group((0, 0.0, z + 0.6), rot=(-20, 0, 0))
    prism([(-0.14, 0), (0.14, 0), (0.34, 0.12), (0.43, 0.32), (0.46, 0.68), (-0.46, 0.68), (-0.43, 0.32), (-0.34, 0.12)], 0.5, (0, 0.25, 0), 'props_gold', 0.06, rot=(90, 0, 0), parent=cup)
    # processor
    for i in range(4):
        d = -0.15 + i * 0.1
        for s in (-1, 1):
            box((0.09, 0.04, 0.05), (s * 0.25, -0.27, 0.38 + d), 'steel', 0.01, parent=cup)
            box((0.05, 0.04, 0.09), (d, -0.27, 0.38 + s * 0.25), 'steel', 0.01, parent=cup)
    box((0.46, 0.08, 0.46), (0, -0.27, 0.38), 'black', 0.03, parent=cup)
    star = [((0.17 if i % 2 == 0 else 0.075) * math.sin(math.pi * i / 5), (0.17 if i % 2 == 0 else 0.075) * math.cos(math.pi * i / 5)) for i in range(10)]
    prism(star, 0.04, (0, -0.3, 0.37), 'props_mint', 0.01, rot=(90, 0, 0), parent=cup)
    # handles
    for s in (-1, 1):
        tube([(s * 0.42, 0, 0.58), (s * 0.7, 0, 0.66), (s * 0.76, 0, 0.36), (s * 0.58, 0, 0.16), (s * 0.34, 0, 0.18)], 0.05, 'props_gold', parent=cup)
    # crown
    crown = sub(cup, (0, 0, 0.7))
    cyl(0.37, 0.12, (0, 0, 0.05), 'props_gold', 0.03, parent=crown)
    ball(0.3, (0, 0, 0.1), 'red_dark', (1, 1, 0.4), parent=crown)
    for x, y, a in around(8, 0.35, -90):
        cyl(0.12, 0.34, (x, y, 0.23), 'props_gold', 0, rot=(0, 0, a), sides=4, top=0.0, parent=crown)
        ball(0.045, (x, y, 0.39), 'props_mint', parent=crown)
    # laurel
    wreath = group((0, 0.16, z + 0.55), rot=(-28, 0, 0))
    for s in (-1, 1):
        pts = []
        for i in range(9):
            a = math.radians(-82 + i * 15.5)
            pts.append((s * 0.88 * math.cos(a), 0, 0.42 + 0.82 * math.sin(a)))
        tube(pts, 0.032, 'copper', smooth=False, parent=wreath)
        for i, p in enumerate(pts[1:], 1):
            way = -82 + i * 15.5 + 90
            for side in (-1, 1) if i < 8 else (0,):
                a = way + side * 34
                leaf((p[0], 0.0, p[2]), a if s > 0 else 180 - a, 0.25, wreath)
            torus(0.036, 0.015, (p[0], -0.06, p[2]), 'props_gold', (90, 0, 0), parent=wreath)
    # flag
    pole = group((0.02, 0.05, 1.66), rot=(-20, 8, 0))
    cyl(0.018, 0.62, (0, 0, 0.3), 'steel', 0, parent=pole)
    ball(0.035, (0, 0, 0.62), 'props_gold', parent=pole)
    n = 10
    wave = [(0.36 * i / n, 0.035 * math.sin(TAU * i / n)) for i in range(n + 1)]
    prism(wave + [(x, y + 0.025) for x, y in wave[::-1]], 0.22, (0.01, 0, 0.37), 'orange', 0, parent=pole)


def cache():
    """The store: an open crate full of parts, with a chip on top that nobody has claimed."""
    top = foot()
    z = 0
    all = group((0, 0.02, top), scale=1.28)
    box((1.0, 0.7, 0.5), (0, 0.02, z + 0.27), 'props_wood', 0.04, parent=all)
    box((0.88, 0.58, 0.06), (0, 0.02, z + 0.51), 'void', 0.01, parent=all)
    for s in (-1, 1):
        box((0.1, 0.76, 0.56), (s * 0.47, 0.02, z + 0.28), 'props_gold', 0.025, parent=all)
        for h in (0.1, 0.46):
            bolt((s * 0.47, -0.37, z + h), 'steel', 0.035, (90, 0, 0), parent=all)
    for h in (0.14, 0.38):
        box((0.84, 0.03, 0.18), (0, -0.345, z + h), 'props_shell_dark', 0.015, parent=all)
    # lock plate with a small lamp: open
    box((0.24, 0.06, 0.26), (0, -0.38, z + 0.32), 'props_gold', 0.03, parent=all)
    ball(0.055, (0, -0.42, z + 0.34), 'props_mint', parent=all)
    # lid, thrown back
    lid = sub(all, (0, 0.4, z + 0.54), (-62, 0, 0))
    box((1.0, 0.7, 0.09), (0, 0.35, 0), 'props_wood', 0.03, parent=lid)
    for s in (-1, 1):
        box((0.1, 0.76, 0.13), (s * 0.47, 0.35, 0), 'props_gold', 0.025, parent=lid)
    # goods
    ram((-0.24, 0.12, z + 0.52), (-12, 8, 14), 0.44, parent=all)
    ram((-0.2, -0.1, z + 0.48), (-20, -6, -8), 0.44, parent=all)
    for x, y, h, c in ((0.3, 0.2, 0.4, 'red'), (0.16, 0.22, 0.34, 'blue'), (0.36, 0.0, 0.28, 'yellow')):
        cyl(0.075, h, (x, y, z + 0.48 + h / 2), c, 0.025, parent=all)
        cyl(0.06, 0.02, (x, y, z + 0.49 + h), 'steel', 0.005, parent=all)
    chip((0.1, -0.1, z + 0.72), (48, 0, -12), 0.3, 'props_mint', parent=all)
    for x, y, r in ((-0.55, -0.42, 20), (-0.42, -0.54, -30), (0.52, -0.46, 50)):
        cyl(0.085, 0.035, (x, y, z + 0.02), 'props_gold', 0.01, rot=(4, 6, r), parent=all)
    glow((0, -0.1, top + 0.86), 5, '#ffd27a', 0.1)


def signal():
    """The unknown signal: a dish on a mast that listens, and a screen with a question on it."""
    z = foot()
    box((0.86, 0.56, 0.42), (0, 0.12, z + 0.22), 'props_case', 0.06)
    box((0.5, 0.05, 0.28), (-0.1, -0.18, z + 0.24), 'black', 0.03)
    box((0.44, 0.04, 0.22), (-0.1, -0.2, z + 0.24), 'props_screen', 0.02)
    text('?', 0.24, (-0.1, -0.225, z + 0.24), 'props_mint', (90, 0, 0))
    for h, c in ((0.33, 'props_amber'), (0.2, 'props_gold')):
        cyl(0.05, 0.05, (0.28, -0.18, z + h), c, 0.012, rot=(90, 0, 0))
    # mast with a swivel
    rod((0.1, 0.16, z + 0.4), (0.1, 0.16, z + 0.98), 0.06, 'props_gold', top=0.045)
    torus(0.075, 0.03, (0.1, 0.16, z + 0.5), 'steel')
    ball(0.1, (0.1, 0.16, z + 1.0), 'steel_dark')
    dish = group((0.1, 0.1, z + 1.08), (52, 0, -28))
    profile = [(0.09, 0.0), (0.26, 0.05), (0.42, 0.14), (0.54, 0.27)]
    for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
        cyl(r0, h1 - h0, (0, 0, (h0 + h1) / 2), 'props_shell', 0, top=r1, parent=dish)
    # the bowl, in steps that get darker towards the middle
    for r, c in ((0.52, 'silk'), (0.4, 'props_shell'), (0.27, 'props_shell_dark'), (0.14, 'steel_dark')):
        cyl(r, 0.012, (0, 0, 0.276 - r * 0.02 + (0.52 - r) * 0.06), c, 0.003, parent=dish)
    torus(0.54, 0.035, (0, 0, 0.275), 'props_gold', parent=dish)
    tube(bezier((0, -0.5, 0.27), (0, -0.42, 0.66), (0, -0.06, 0.6)), 0.026, 'steel_dark', parent=dish)
    cyl(0.1, 0.12, (0, 0, 0.58), 'red', 0.03, parent=dish)
    ball(0.07, (0, 0, 0.5), 'props_lamp', parent=dish)
    # what it receives: two arcs above it
    for r in (0.2, 0.33):
        tube([(0.52 + r * math.cos(a), 0.05, z + 1.62 + r * math.sin(a)) for a in (math.radians(d) for d in range(5, 96, 10))], 0.026, 'props_mint')
    ball(0.05, (0.52, 0.05, z + 1.62), 'props_mint')
    # stray cable and a second, bent whip antenna
    tube(bezier((-0.36, 0.3, z + 0.42), (-0.5, 0.34, z + 1.0), (-0.62, 0.2, z + 1.4)), 0.016, 'steel')
    ball(0.045, (-0.62, 0.2, z + 1.41), 'red')
    tube(bezier((0.42, 0.1, z + 0.1), (0.78, -0.1, z + 0.02), (0.5, -0.46, z + 0.03)), 0.03, 'rubber')
    glow((-0.1, -0.4, z + 0.3), 2.5, '#58ffc0', 0.08)


FIGURES = {'prop-shop': shop, 'prop-rest': rest, 'prop-event': event, 'prop-victory': victory, 'prop-cache': cache, 'prop-signal': signal}
