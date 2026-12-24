"""Common enemies and minions: daemons, wardens and crashed processes."""
from kit import *
import kit

LOOKS.update({
    'en_dial': ('#f2e2ba', 0, 0.5, 0.3, 0),
    'en_coat': ('#b08a58', 0, 0.6, 0.1, 0),
    'en_coat_dark': ('#6d4f31', 0, 0.6, 0.1, 0),
    'en_slate': ('#7486a3', 0.2, 0.42, 0.3, 0),
    'en_iron': ('#4a5666', 0.35, 0.32, 0.6, 0),
    'en_rot': ('#76854a', 0, 0.6, 0.1, 0),
    'en_acid': ('#9ed60a', 0, 0.25, 0.6, 0.45),
    'en_siren': ('#e8140a', 0, 0.2, 0.8, 0.5),
    # the kit's glows burn out to pale pink on eyes this large; these keep their colour
    'en_eye': ('#ff1c08', 0, 0.3, 0.5, 1.5),
    'en_volt': ('#ffae00', 0, 0.4, 0, 1.3),
    'en_sand': ('#ff7a08', 0, 0.5, 0, 0.9),
    'en_relay': ('#e09a2c', 0, 0.36, 0.5, 0),
    'en_guard': ('#6f9be0', 0, 0.35, 0.5, 0),
    'en_amber': ('#ff8a00', 0, 0.4, 0, 1.1),
    'en_wood': ('#7a3b22', 0, 0.42, 0.4, 0),
})


# ── Helpers ──────────────────────────────────────────────────────────────────

def glass(name='en_glass', colour='#d8ecff', alpha=0.2, glow=0):
    """See-through material; the kit has none, so it goes straight into its cache."""
    if name not in kit.MATERIALS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = srgb(colour)
        b.inputs['Roughness'].default_value = 0.08
        b.inputs['Coat Weight'].default_value = 1
        b.inputs['Alpha'].default_value = alpha
        b.inputs['Emission Color'].default_value = srgb(colour)
        b.inputs['Emission Strength'].default_value = glow
        kit.MATERIALS[name] = m
    return name


def face(at, pitch=60, turn=0, parent=None):
    """A plane to draw a face on: x to the right, y up, z towards the viewer. Smaller pitch looks further up."""
    g = group(at, (pitch, 0, turn))
    if parent:
        g.parent = parent
    return g


def brows(f, x, y, z, size, material, tilt=22):
    """Angry eyebrows: low in the middle."""
    for s in (-1, 1):
        box(size, (s * x, y, z), material, min(size) * 0.3, rot=(0, 0, s * tilt), parent=f)


def feet(z, x, height, leg, shoe, r=0.08, size=(0.24, 0.32, 0.1), y=0.0):
    for s in (-1, 1):
        cyl(r, height, (s * x, y + 0.03, z + height / 2), leg, 0.015)
        box(size, (s * x, y - 0.05, z + size[2] / 2), shoe, 0.04)


def key(length, parent, material='gold', at=(0, 0, 0), rot=None, k=1.0):
    """A key along local z: bow at the origin, teeth at the upper end towards +x."""
    g = group(at, rot, k)
    g.parent = parent
    torus(0.12, 0.04, (0, 0, 0), material, (90, 0, 0), parent=g)
    cyl(0.035, length, (0, 0, 0.12 + length / 2), material, 0.01, parent=g)
    cyl(0.06, 0.05, (0, 0, 0.17), material, 0.015, parent=g)
    box((0.16, 0.06, 0.08), (0.09, 0, 0.08 + length), material, 0.015, parent=g)
    box((0.12, 0.06, 0.07), (0.07, 0, length - 0.06), material, 0.015, parent=g)
    return g


# ── Normal enemies ───────────────────────────────────────────────────────────

def cron_d():
    """An alarm clock with a temper: the hands at ten past ten are its brows."""
    z = base('enemy')
    feet(z, 0.23, 0.3, 'steel_dark', 'brass')
    f = face((0, 0, z + 0.66), 62)
    cyl(0.5, 0.36, (0, 0, -0.06), 'red_dark', 0.06, parent=f)
    torus(0.47, 0.055, (0, 0, 0.13), 'gold', parent=f)
    cyl(0.44, 0.04, (0, 0, 0.12), 'en_dial', 0.01, parent=f)
    for x, y, a in around(12, 0.375):
        big = round(a) % 90 == 0
        box((0.09 if big else 0.06, 0.05 if big else 0.03, 0.03), (x, y, 0.145), 'black', 0.005, rot=(0, 0, a), parent=f)
    # hands: brows
    for s, length in ((-1, 0.27), (1, 0.31)):
        a = math.radians(28)
        box((length, 0.062, 0.04), (s * math.cos(a) * length / 2, 0.06 + math.sin(a) * length / 2, 0.21), 'black', 0.015, rot=(0, 0, s * 28), parent=f)
    cyl(0.06, 0.09, (0, 0.05, 0.19), 'gold', 0.02, parent=f)
    for s in (-1, 1):
        eye(0.085, (s * 0.19, -0.03, 0.16), 'en_eye', (0, 0, 0), parent=f)
    # mouth: a grille with teeth
    box((0.3, 0.1, 0.04), (0, -0.23, 0.15), 'black', 0.03, parent=f)
    for x in (-0.09, 0, 0.09):
        box((0.06, 0.06, 0.03), (x, -0.23, 0.17), 'silk', 0.01, parent=f)
    # bells and hammer
    for s in (-1, 1):
        g = group((s * 0.31, 0.44, -0.04), (-90, 0, -s * 32))
        g.parent = f
        cyl(0.03, 0.16, (0, 0, 0.04), 'steel', 0, parent=g)
        cyl(0.21, 0.16, (0, 0, 0.17), 'gold', 0.05, top=0.1, parent=g)
        ball(0.05, (0, 0, 0.27), 'steel_dark', parent=g)
    cyl(0.028, 0.34, (0, 0.62, -0.04), 'steel', 0, rot=(90, 0, 0), parent=f)
    box((0.26, 0.13, 0.13), (0, 0.79, -0.04), 'steel', 0.035, parent=f)
    # arms: fists
    tube([(-0.46, 0, z + 0.62), (-0.7, -0.06, z + 0.5), (-0.66, -0.26, z + 0.4)], 0.05, 'steel_dark')
    ball(0.115, (-0.66, -0.28, z + 0.4), 'brass')
    tube([(0.46, 0, z + 0.62), (0.72, -0.04, z + 0.62), (0.7, -0.14, z + 0.86)], 0.05, 'steel_dark')
    ball(0.115, (0.7, -0.15, z + 0.9), 'brass')


def heap_warden():
    """A jailer of stacked memory blocks; one eye behind bars, the keys on a ring."""
    z = base('enemy')
    for s in (-1, 1):
        box((0.3, 0.38, 0.2), (s * 0.21, -0.02, z + 0.1), 'black', 0.05)
    # memory blocks, each with its row of contacts
    for i, (w, d, h, x, look) in enumerate(((0.84, 0.52, 0.26, 0.02, 'en_slate'), (0.92, 0.54, 0.26, -0.02, 'en_iron'), (1.0, 0.56, 0.24, 0.01, 'en_slate'))):
        at = z + 0.31 + i * 0.27
        box((w, d, h), (x, 0, at), look, 0.05)
        for k in range(6):
            box((0.07, 0.03, 0.09), (x + (k - 2.5) * w / 7, -d / 2 - 0.005, at - 0.05), 'gold', 0.01)
    top = z + 0.96
    # head: a cell with one inmate
    f = face((0, -0.06, top + 0.22), 62)
    box((0.56, 0.42, 0.34), (0, 0, -0.08), 'en_iron', 0.06, parent=f)
    box((0.46, 0.3, 0.04), (0, -0.01, 0.085), 'void', 0.02, parent=f)
    ball(0.15, (0, -0.01, 0.09), 'en_eye', (1, 1, 0.5), parent=f)
    ball(0.05, (0, -0.01, 0.16), 'void', (1, 1, 0.4), parent=f)
    ball(0.03, (-0.06, 0.06, 0.155), 'glow_white', parent=f)
    for x in (-0.17, 0.17):
        cyl(0.028, 0.32, (x, -0.01, 0.15), 'steel', 0, rot=(90, 0, 0), parent=f)
    for y in (-0.17, 0.15):
        box((0.54, 0.05, 0.07), (0, y, 0.12), 'steel', 0.015, parent=f)
    # cap
    cap = group((0, 0.24, -0.08), (-62, 0, 0))
    cap.parent = f
    cyl(0.29, 0.14, (0, 0, 0.05), 'red_dark', 0.02, parent=cap)
    cyl(0.29, 0.1, (0, 0, 0.17), 'black', 0.03, top=0.36, parent=cap)
    cyl(0.33, 0.04, (0, -0.08, -0.01), 'black', 0.015, parent=cap)
    cyl(0.07, 0.05, (0, -0.31, 0.12), 'gold', 0.01, rot=(65, 0, 0), sides=6, parent=cap)
    # chain and lock across the chest
    links = 9
    for i in range(links):
        t = i / (links - 1)
        torus(0.055, 0.02, (-0.46 + 0.92 * t, -0.33, z + 0.86 - 0.34 * math.sin(math.pi * t)), 'steel', (90 if i % 2 else 25, 0, (t - 0.5) * 60), sides=8)
    box((0.26, 0.12, 0.22), (0, -0.37, z + 0.36), 'gold', 0.04)
    torus(0.08, 0.026, (0, -0.37, z + 0.48), 'steel', (90, 0, 0))
    cyl(0.035, 0.03, (0, -0.435, z + 0.38), 'void', 0, rot=(90, 0, 0))
    box((0.025, 0.03, 0.08), (0, -0.435, z + 0.33), 'void', 0)
    # arms
    for s in (-1, 1):
        ball(0.15, (s * 0.52, 0, z + 0.86), 'en_iron')
    tube([(-0.54, 0, z + 0.84), (-0.74, -0.06, z + 0.62), (-0.66, -0.28, z + 0.5)], 0.08, 'steel_dark')
    ball(0.12, (-0.65, -0.3, z + 0.5), 'black')
    tube([(0.54, 0, z + 0.84), (0.74, -0.08, z + 0.72), (0.7, -0.3, z + 0.74)], 0.08, 'steel_dark')
    ball(0.12, (0.69, -0.32, z + 0.74), 'black')
    # key ring
    torus(0.15, 0.028, (0.69, -0.44, z + 0.62), 'steel', (70, 0, 0))
    hub = group((0.69, -0.48, z + 0.5), (-28, 0, 0))
    for a in (-24, 24):
        key(0.34, hub, at=(-0.09 if a > 0 else 0.09, 0, -0.06), rot=(180, a, 0), k=1.0)


def ssh_agent():
    """A slim spy: trench coat, connector for a hat, private key in hand."""
    z = base('enemy')
    for s in (-1, 1):
        box((0.16, 0.28, 0.1), (s * 0.12, -0.12, z + 0.05), 'black', 0.04)
    cyl(0.33, 0.66, (0, 0, z + 0.4), 'en_coat', 0.03, top=0.2)
    cyl(0.225, 0.3, (0, 0, z + 0.86), 'en_coat', 0.04, top=0.25)
    # coat opening, belt, buttons
    box((0.05, 0.05, 0.62), (0.02, -0.262, z + 0.4), 'en_coat_dark', 0.01, rot=(-11, 0, 0))
    cyl(0.255, 0.09, (0, 0, z + 0.68), 'black', 0.015)
    box((0.13, 0.05, 0.12), (0, -0.25, z + 0.68), 'gold', 0.02)
    for x, h in ((-0.1, 0.52), (-0.11, 0.36)):
        ball(0.03, (x, -0.24 - (0.6 - h) * 0.2, z + h), 'gold')
    # collar turned up around a dark face
    c = face((0, -0.26, z + 0.88), 70)
    for k in (-1, 1):
        prism([(0, -0.1), (k * 0.2, 0.0), (k * 0.27, 0.26), (k * 0.13, 0.17)], 0.05, (0, 0, 0), 'en_coat_dark', 0.015, parent=c)
    f = face((0, -0.04, z + 1.16), 56)
    ball(0.21, (0, 0, -0.02), 'black', parent=f)
    eye(0.12, (0, -0.02, 0.17), 'en_eye', (0, 0, 0), rim='steel', parent=f)
    # hat: brim and a connector with its gold contacts
    h = group((0, 0.06, z + 1.32), (-20, 6, 0))
    cyl(0.37, 0.05, (0, 0, 0), 'black', 0.02, parent=h)
    box((0.4, 0.34, 0.24), (0, 0, 0.14), 'black', 0.05, parent=h)
    box((0.42, 0.36, 0.06), (0, 0, 0.06), 'red', 0.02, parent=h)
    for i in range(5):
        box((0.04, 0.22, 0.03), ((i - 2) * 0.07, -0.05, 0.262), 'gold', 0.008, parent=h)
    # arms, one in the pocket
    tube([(-0.22, 0, z + 0.92), (-0.46, -0.02, z + 0.74), (-0.28, -0.16, z + 0.54)], 0.075, 'en_coat')
    tube([(0.22, 0, z + 0.92), (0.44, -0.08, z + 0.76), (0.56, -0.28, z + 0.72)], 0.075, 'en_coat')
    ball(0.09, (0.58, -0.3, z + 0.72), 'black')
    key(0.8, group((0.6, -0.32, z + 0.42), (8, 12, 0)), k=1.25)


def dockerd():
    """A sea container on legs; something looks out through the doors."""
    z = base('enemy')
    for s in (-1, 1):
        for y in (-0.16, 0.2):
            cyl(0.09, 0.24, (s * 0.3, y, z + 0.12), 'steel_dark', 0.02)
        box((0.24, 0.3, 0.09), (s * 0.3, -0.2, z + 0.045), 'black', 0.035)
    c = group((0, 0.02, z + 0.22), (-16, 0, 0))
    w, d, h = 0.98, 0.6, 0.66
    # shell around a dark hold
    box((w, 0.06, h), (0, d / 2, h / 2), 'blue', 0.02, parent=c)
    box((w - 0.06, d - 0.1, h - 0.06), (0, 0.03, h / 2), 'void', 0, parent=c)
    for s in (-1, 1):
        box((0.06, d, h), (s * w / 2, 0, h / 2), 'blue', 0.02, parent=c)
        for y in (-0.18, -0.03, 0.12, 0.27):
            box((0.04, 0.07, h - 0.14), (s * (w / 2 + 0.035), y, h / 2), 'blue', 0.015, parent=c)
    box((w, d, 0.06), (0, 0, h), 'blue', 0.02, parent=c)
    for i in range(7):
        box((0.07, d - 0.12, 0.04), ((i - 3) * 0.13, 0, h + 0.035), 'blue', 0.015, parent=c)
    for x in (-w / 2, w / 2):
        for hh in (0, h):
            for y in (-d / 2, d / 2):
                box((0.12, 0.12, 0.12), (x, y, hh), 'steel', 0.025, parent=c)
    box((w, 0.08, 0.07), (0, -d / 2, h), 'orange', 0.02, parent=c)
    box((w, 0.08, 0.07), (0, -d / 2, 0), 'orange', 0.02, parent=c)
    # the thing inside
    for s in (-1, 1):
        ball(0.095, (s * 0.15, -0.26, 0.38), 'en_eye', (1, 0.6, 0.8), parent=c)
        ball(0.03, (s * 0.14, -0.32, 0.39), 'void', parent=c)
        box((0.22, 0.05, 0.08), (s * 0.15, -0.29, 0.475), 'void', 0.01, rot=(0, -s * 24, 0), parent=c)
    for x in (-0.18, -0.06, 0.06, 0.18):
        cyl(0.04, 0.1, (x, -0.3, 0.1), 'silk', 0, top=0.0, sides=4, parent=c)
    # doors
    for s in (-1, 1):
        g = group((s * (w / 2 - 0.02), -d / 2 - 0.03, 0.04), (0, 0, s * 62))
        g.parent = c
        box((0.42, 0.05, h - 0.08), (-s * 0.21, 0, h / 2 - 0.04), 'blue', 0.015, parent=g)
        for x in (0.1, 0.21, 0.32):
            box((0.05, 0.04, h - 0.2), (-s * x, -0.035, h / 2 - 0.04), 'blue', 0.012, parent=g)
        cyl(0.018, h - 0.1, (-s * 0.38, -0.05, h / 2 - 0.04), 'steel', 0, parent=g)
    # crane arm with hook
    m = group((0.3, 0.16, h + 0.04))
    m.parent = c
    cyl(0.13, 0.1, (0, 0, 0.05), 'steel_dark', 0.02, parent=m)
    tube([(0, 0, 0.05), (0.06, 0, 0.5)], 0.06, 'yellow', smooth=False, parent=m)
    tube([(0.06, 0, 0.5), (0.5, -0.2, 0.62)], 0.05, 'yellow', smooth=False, parent=m)
    ball(0.085, (0.06, 0, 0.5), 'steel_dark', parent=m)
    ball(0.065, (0.5, -0.2, 0.62), 'steel_dark', parent=m)
    tube([(0.5, -0.2, 0.62), (0.5, -0.32, 0.3)], 0.014, 'black', smooth=False, parent=m)
    k = group((0.5, -0.34, 0.24), (16, 0, 0))
    k.parent = m
    box((0.12, 0.08, 0.1), (0, 0, 0.03), 'yellow', 0.02, parent=k)
    tube([(0, 0, 0), (0, 0, -0.1), (0.1, 0, -0.16), (0.08, 0, -0.28), (-0.06, 0, -0.28), (-0.1, 0, -0.18)], 0.032, 'steel', parent=k)


def ksoftirqd():
    """A siren that cannot sit still: every arm is a bolt."""
    z = base('enemy')
    tube([(-0.12, 0, z + 0.4), (-0.24, -0.02, z + 0.22), (-0.2, -0.08, z + 0.04)], 0.05, 'steel_dark')
    box((0.2, 0.28, 0.08), (-0.2, -0.12, z + 0.04), 'black', 0.03)
    tube([(0.12, 0, z + 0.4), (0.32, -0.1, z + 0.34), (0.3, -0.12, z + 0.14)], 0.05, 'steel_dark')
    box((0.2, 0.28, 0.08), (0.32, -0.16, z + 0.14), 'black', 0.03, rot=(-20, 12, 0))
    b = group((0, 0, z + 0.36), (-10, 7, 0))
    cyl(0.27, 0.34, (0, 0, 0.17), 'yellow', 0.04, top=0.31, parent=b)
    for x, y, a in around(8, 0.292, 22):
        box((0.03, 0.09, 0.34), (x, y, 0.17), 'black', 0.005, rot=(28, 0, a), parent=b)
    cyl(0.36, 0.09, (0, 0, 0.38), 'black', 0.03, parent=b)
    cyl(0.33, 0.05, (0, 0, 0.44), 'steel', 0.015, parent=b)
    # the lamp
    cyl(0.29, 0.26, (0, 0, 0.57), 'en_siren', 0, parent=b)
    ball(0.29, (0, 0, 0.72), 'en_siren', (1, 1, 1.05), parent=b)
    cyl(0.07, 0.06, (0, 0, 1.03), 'black', 0.02, parent=b)
    # the turning light
    beam = glass('en_beam', '#ff5a3c', 0.3, 1.2)
    for s in (-1, 1):
        cyl(0.09, 0.42, (s * 0.46, 0.04, 0.84), beam, 0, rot=(0, s * 74, 0), top=0.21, parent=b)
    # wide eyes of different size
    f = face((0, -0.23, 0.72), 62, parent=b)
    eye(0.13, (-0.14, -0.05, 0.03), 'en_volt', (0, -10, 0), parent=f)
    eye(0.1, (0.15, -0.02, 0.03), 'en_volt', (0, 10, 0), parent=f)
    ball(0.045, (-0.12, -0.07, 0.1), 'void', parent=f)
    ball(0.035, (0.14, -0.03, 0.09), 'void', parent=f)
    # bolts: two pairs in front, one behind
    zig = [(0, 0.05), (0.2, 0.16), (0.17, 0.04), (0.44, 0.17), (0.22, -0.09), (0.25, 0.03), (0, -0.07)]
    for s in (-1, 1):
        for at, lift, size in (((0.24, -0.06, 0.3), 52, 1.0), ((0.28, -0.08, 0.2), 8, 1.05), ((0.24, -0.1, 0.1), -32, 0.8)):
            g = group((s * at[0], at[1], at[2]), (70, 0, 0) if s > 0 else (110, 0, 180), size)
            g.parent = b
            prism([(x * math.cos(math.radians(lift)) - y * math.sin(math.radians(lift)), x * math.sin(math.radians(lift)) + y * math.cos(math.radians(lift))) for x, y in zig], 0.07, (0, 0, -0.035), 'en_volt', 0.01, parent=g)


def rcu_gp():
    """An hourglass that waits for your grace period to end."""
    z = base('enemy')
    pane = glass()
    for s in (-1, 1):
        ball(0.12, (s * 0.26, -0.12, z + 0.06), 'gold', (1, 1.4, 0.8))
    g = group((0, 0.1, z + 0.1), (-20, 0, 0))
    for h, inner in ((0.05, 0.12), (1.33, 1.26)):
        cyl(0.42, 0.12, (0, 0, h), 'en_wood', 0.035, parent=g)
        torus(0.4, 0.03, (0, 0, inner), 'gold', parent=g)
    for s in (-1, 1):
        cyl(0.045, 1.2, (s * 0.4, 0.05, 0.69), 'gold', 0, parent=g)
        ball(0.07, (s * 0.4, 0.05, 0.69), 'gold', parent=g)
    # bulbs, sand
    ball(0.35, (0, 0, 0.36), pane, (1, 1, 0.86), parent=g)
    ball(0.35, (0, 0, 1.0), pane, (1, 1, 0.86), parent=g)
    cyl(0.085, 0.1, (0, 0, 0.68), 'gold', 0.02, parent=g)
    ball(0.31, (0, 0, 0.3), 'en_sand', (1, 1, 0.66), parent=g)
    cyl(0.025, 0.24, (0, 0, 0.55), 'en_volt', 0, parent=g)
    ball(0.315, (0, 0, 0.98), 'en_sand', (1, 1, 0.8), parent=g)
    # sleepy eyes on the upper bulb
    f = face((0, -0.32, 1.02), 74, parent=g)
    for s in (-1, 1):
        eye(0.12, (s * 0.15, 0, 0.02), 'en_eye', (0, s * 8, 0), parent=f)
        ball(0.04, (s * 0.14, -0.04, 0.085), 'void', parent=f)
        box((0.3, 0.13, 0.14), (s * 0.155, 0.095, 0.06), 'en_wood', 0.035, rot=(0, 0, s * 10), parent=f)
    # pincers
    hook = [(-0.05, 0), (-0.17, 0.12), (-0.19, 0.28), (-0.1, 0.42), (-0.02, 0.46), (-0.07, 0.34), (-0.06, 0.2), (0.03, 0.08)]
    for s in (-1, 1):
        tube([(s * 0.4, 0.0, z + 0.72), (s * 0.68, 0, z + 0.56), (s * 0.64, -0.24, z + 0.6)], 0.06, 'steel_dark')
        c = group((s * 0.64, -0.26, z + 0.6), (62, 0, -s * 8))
        ball(0.11, (0, 0, 0.02), 'gold', parent=c)
        for k in (-1, 1):
            prism([(k * x, y) for x, y in hook], 0.09, (0, 0, -0.02), 'bone', 0.02, parent=c)


# ── Minions ──────────────────────────────────────────────────────────────────

def proc_leak():
    """A pipe that throws up whatever it was given."""
    z = base('enemy')
    # puddle
    for x, y, r in ((0, -0.3, 0.28), (-0.26, -0.22, 0.17), (0.27, -0.26, 0.18), (0.12, -0.44, 0.14)):
        cyl(r, 0.05, (x, y, z + 0.02), 'en_acid', 0.02)
    # upright pipe, bent towards the viewer
    cyl(0.31, 0.08, (0, 0.24, z + 0.04), 'steel_dark', 0.02)
    tube([(0, 0.24, z), (0, 0.24, z + 0.4), (0, 0.24, z + 0.95), (0, -0.02, z + 0.98), (0, -0.2, z + 0.56)], 0.22, 'copper')
    f = face((0, -0.19, z + 0.6), 78)
    cyl(0.28, 0.11, (0, 0, 0), 'steel', 0.03, parent=f)
    cyl(0.2, 0.05, (0, 0, 0.045), 'void', 0, parent=f)
    for x in (-0.09, 0.09):
        cyl(0.05, 0.12, (x, 0.13, 0.07), 'silk', 0, rot=(90, 0, 0), sides=4, top=0, parent=f)
    # the spill
    tube([(0, -0.2, z + 0.55), (0, -0.36, z + 0.52), (0, -0.4, z + 0.25), (0, -0.4, z + 0.02)], 0.125, 'en_acid')
    for x, h in ((0.2, 0.2), (-0.19, 0.28)):
        ball(0.055, (x, -0.36, z + h), 'en_acid', (1, 1, 1.4))
    # eyes on the bend
    e = face((0, 0.0, z + 1.0), 58)
    for s in (-1, 1):
        cyl(0.14, 0.2, (s * 0.15, 0, -0.08), 'copper', 0.02, parent=e)
        eye(0.105, (s * 0.15, 0, 0.03), 'en_eye', (0, 0, 0), parent=e)
        ball(0.035, (s * 0.12, -0.03, 0.09), 'void', parent=e)
    brows(e, 0.15, 0.11, 0.09, (0.23, 0.06, 0.07), 'steel_dark', -16)
    # valve
    cyl(0.035, 0.2, (0.3, 0.22, z + 0.5), 'steel', 0, rot=(0, 90, 0))
    v = group((0.42, 0.22, z + 0.5), (0, 50, 0))
    torus(0.15, 0.035, (0, 0, 0), 'red', parent=v)
    for a in (0, 60, 120):
        box((0.28, 0.035, 0.035), (0, 0, 0), 'red', 0.008, rot=(0, 0, a), parent=v)


def zombie_proc():
    """A blown capacitor that has not noticed it is dead."""
    z = base('enemy')
    feet(z, 0.14, 0.24, 'steel', 'black', 0.045, (0.2, 0.26, 0.08))
    b = group((0, 0.06, z + 0.2), (-12, -11, 6), 1.1)
    cyl(0.29, 0.62, (0, 0, 0.31), 'en_rot', 0.05, parent=b)
    cyl(0.297, 0.12, (0, 0, 0.1), 'black', 0.02, parent=b)
    cyl(0.26, 0.06, (0, 0, 0.62), 'void', 0.0, parent=b)
    # the vent burst open
    for x, y, a in around(5, 0.24, 18):
        prism([(-0.02, -0.12), (0.2, -0.04), (0.22, 0.05), (-0.02, 0.12)], 0.03, (x, y, 0.61), 'ceramic', 0.006, rot=(0, -42, a), parent=b)
    for pts, look in (([(0.02, 0, 0.6), (0.06, 0.02, 0.85), (0.24, -0.04, 0.96), (0.32, -0.08, 0.86)], 'red'),
                      ([(-0.05, 0, 0.6), (-0.08, 0, 0.9), (-0.24, 0, 0.98)], 'yellow'),
                      ([(0, 0.06, 0.6), (0.02, 0.08, 0.96), (-0.02, 0.04, 1.06)], 'copper')):
        tube(pts, 0.024, look, parent=b)
    # face
    f = face((0, -0.27, 0.42), 72, parent=b)
    eye(0.11, (-0.12, 0.02, 0.02), 'en_eye', (0, 0, 0), parent=f)
    cyl(0.105, 0.05, (0.14, 0.02, 0.0), 'black', 0.015, parent=f)
    for a in (45, -45):
        box((0.17, 0.04, 0.03), (0.14, 0.02, 0.035), 'silk', 0.008, rot=(0, 0, a), parent=f)
    box((0.28, 0.09, 0.05), (0.01, -0.17, 0.02), 'void', 0.02, rot=(0, 0, -7), parent=f)
    for x in (-0.07, 0.05):
        box((0.05, 0.06, 0.03), (x, -0.155, 0.045), 'silk', 0.008, parent=f)
    # arms straight ahead
    for s, y, h in ((-1, -0.42, 0.62), (1, -0.36, 0.72)):
        tube([(s * 0.27, 0, 0.36), (s * 0.5, -0.1, h - 0.12), (s * 0.44, y, h)], 0.06, 'en_rot', parent=b)
        ball(0.085, (s * 0.44, y, h), 'steel', parent=b)
        for dx in (-0.06, 0, 0.06):
            tube([(s * 0.44 + dx, y - 0.04, h), (s * 0.44 + dx * 1.3, y - 0.14, h + 0.04), (s * 0.44 + dx * 1.3, y - 0.2, h - 0.05)], 0.027, 'steel', parent=b)


def _bomb(at, r, turn=0, tilt=0, crack=False, parent=None):
    g = group(at, (0, tilt, turn))
    if parent:
        g.parent = parent
    if crack:
        for s in (-1, 1):
            ball(r * 0.97, (s * r * 0.3, 0, 0), 'en_iron', parent=g)
        torus(r * 0.89, r * 0.1, (0, 0, 0), 'en_sand', (0, 90, 0), parent=g)
    else:
        ball(r, (0, 0, 0), 'en_iron', parent=g)
    f = face((0, -r * 0.72, r * 0.5), 56, parent=g)
    for s in (-1, 1):
        eye(r * 0.24, (s * r * 0.42, 0, r * 0.04), 'en_eye', (0, s * 14, 0), parent=f)
    brows(f, r * 0.42, r * 0.33, r * 0.2, (r * 0.56, r * 0.14, r * 0.16), 'black' if not crack else 'steel', 24)
    return g


def fork_bomb():
    """It splits, and the halves split again."""
    z = base('enemy')
    g = _bomb((0, 0, z + 0.4), 0.37, crack=True)
    # one neck and fuse per half
    for s in (-1, 1):
        n = group((s * 0.17, 0.04, 0.33), (0, s * 22, 0))
        n.parent = g
        cyl(0.09, 0.1, (0, 0, 0.04), 'steel', 0.02, parent=n)
        tube([(0, 0, 0.06), (0, 0, 0.2), (s * 0.08, 0, 0.26), (s * 0.14, -0.02, 0.36)], 0.028, 'silk', parent=n)
        ball(0.07, (s * 0.14, -0.02, 0.38), 'en_volt', parent=n)
        for x, y, a in around(5, 0.09, 90):
            cyl(0.03, 0.12, (s * 0.14 + x, -0.02, 0.38 + y), 'en_sand', 0, rot=(0, 90 - a, 0), sides=4, top=0, parent=n)
    # buds
    for s, h, r in ((-1, 0.26, 0.2), (1, 0.34, 0.17)):
        k = _bomb((s * 0.56, -0.16, z + h), r, tilt=s * 16)
        cyl(r * 0.28, r * 0.3, (0, 0, r * 0.98), 'steel', 0.01, parent=k)
        tube([(0, 0, r), (0, 0, r * 1.5), (s * r * 0.4, 0, r * 1.7)], 0.018, 'silk', parent=k)
        ball(0.045, (s * r * 0.4, 0, r * 1.75), 'en_volt', parent=k)


def watchdog_d():
    """A relay on four legs that lets nobody near its pack: one paw on the shield, the tail reports that all is well."""
    z = base('enemy')
    d = group((0.06, 0.1, z), (0, 0, -40))
    # body: relay housing with its contacts, a deep chest
    box((0.42, 0.62, 0.34), (0, 0.16, 0.47), 'en_relay', 0.08, parent=d)
    box((0.52, 0.34, 0.46), (0, -0.16, 0.52), 'en_relay', 0.1, parent=d)
    for s in (-1, 1):
        for y in (0.08, 0.2, 0.32):
            box((0.04, 0.06, 0.14), (s * 0.215, y, 0.35), 'gold', 0.012, parent=d)
    # heatsink along the back
    box((0.3, 0.6, 0.05), (0, 0.14, 0.65), 'black', 0.015, parent=d)
    for i in range(6):
        box((0.3, 0.04, 0.2 - 0.012 * i), (0, -0.1 + i * 0.1, 0.75 - 0.006 * i), 'steel', 0.012, parent=d)
    # legs; the left front paw rests on the shield
    for s in (-1, 1):
        ball(0.15, (s * 0.2, 0.38, 0.4), 'en_relay', (0.8, 1.1, 1.2), parent=d)
        tube([(s * 0.23, 0.42, 0.36), (s * 0.24, 0.5, 0.2), (s * 0.24, 0.42, 0.04)], 0.06, 'steel_dark', parent=d)
        box((0.18, 0.24, 0.1), (s * 0.24, 0.36, 0.05), 'black', 0.035, parent=d)
    cyl(0.085, 0.36, (-0.2, -0.2, 0.24), 'steel_dark', 0.02, parent=d)
    box((0.21, 0.28, 0.12), (-0.2, -0.26, 0.06), 'black', 0.04, parent=d)
    # tail with its status LED
    tube([(0, 0.44, 0.56), (0, 0.6, 0.62), (0, 0.66, 0.84), (0, 0.6, 1.02)], 0.045, 'black', parent=d)
    cyl(0.07, 0.05, (0, 0.6, 1.02), 'steel', 0.015, parent=d)
    ball(0.075, (0, 0.6, 1.08), 'en_eye', (1, 1, 1.25), parent=d)
    # collar: a pin header bent around the neck
    n = group((0, -0.3, 0.76), (38, 0, 0))
    n.parent = d
    cyl(0.2, 0.34, (0, 0, 0.02), 'en_relay', 0.03, parent=n)
    cyl(0.27, 0.11, (0, 0, 0.02), 'red', 0.025, parent=n)
    for x, y, a in around(10, 0.31, 18):
        cyl(0.045, 0.15, (x, y, 0.02), 'steel', 0, rot=(0, 90, a), sides=4, top=0.0, parent=n)
    # head, turned to the viewer
    f = face((-0.28, -0.3, z + 1.04), 66, -16)
    box((0.48, 0.38, 0.38), (0, 0.02, 0), 'en_relay', 0.1, parent=f)
    box((0.29, 0.2, 0.34), (0, -0.09, 0.28), 'black', 0.06, parent=f)
    box((0.27, 0.07, 0.3), (0, -0.225, 0.22), 'steel_dark', 0.025, parent=f)
    ball(0.065, (0, 0.0, 0.45), 'rubber', (1.25, 0.8, 0.7), parent=f)
    for s in (-1, 1):
        cyl(0.045, 0.17, (s * 0.095, -0.14, 0.42), 'silk', 0, rot=(-90, 0, 0), sides=4, top=0.0, parent=f)
        eye(0.08, (s * 0.145, 0.07, 0.19), 'en_eye', (0, s * 12, 0), parent=f)
        prism([(-0.1, 0), (0.1, 0), (0.07, 0.2), (0.0, 0.34), (-0.08, 0.18)], 0.07, (s * 0.18, 0.16, -0.08), 'black', 0.02, rot=(0, 0, -s * 14), parent=f)
    brows(f, 0.145, 0.165, 0.22, (0.2, 0.06, 0.07), 'black', 20)
    # shield
    k = face((0.3, -0.42, z + 0.3), 62, 8)
    plate = [(-0.25, 0.24), (0, 0.29), (0.25, 0.24), (0.25, -0.02), (0.15, -0.21), (0, -0.31), (-0.15, -0.21), (-0.25, -0.02)]
    prism(plate, 0.07, (0, 0, -0.04), 'steel', 0.02, parent=k)
    prism([(x * 0.78, y * 0.78) for x, y in plate], 0.03, (0, 0, 0.03), 'en_guard', 0.01, parent=k)
    ball(0.095, (0, -0.07, 0.06), 'gold', (1.15, 0.85, 0.35), parent=k)
    for x, y in ((-0.12, 0.03), (-0.045, 0.09), (0.045, 0.09), (0.12, 0.03)):
        ball(0.042, (x, y, 0.06), 'gold', (0.85, 1.15, 0.6), parent=k)
    tube([(0.1, -0.06, z + 0.5), (0.24, -0.22, z + 0.66), (0.29, -0.36, z + 0.66)], 0.1, 'en_relay')
    box((0.2, 0.2, 0.13), (0.3, -0.42, z + 0.66), 'black', 0.045, rot=(20, 0, 8))


def service():
    """One of the blocks systemd juggles, grown legs: ribbed arms, a gear for a crown, a star where PID 1 wears its number."""
    z = base('enemy')
    for s in (-1, 1):
        box((0.13, 0.07, 0.4), (s * 0.14, 0.03, z + 0.22), 'gold', 0.015)
        box((0.21, 0.29, 0.1), (s * 0.15, -0.04, z + 0.05), 'black', 0.04)
    b = group((0, 0.05, z + 0.4), (-14, 0, 0))
    box((0.5, 0.42, 0.1), (0, 0, 0.04), 'black', 0.03, parent=b)
    box((0.6, 0.5, 0.56), (0, 0, 0.36), 'red', 0.1, parent=b)
    box((0.62, 0.52, 0.05), (0, 0, 0.2), 'gold', 0.02, parent=b)
    eye(0.14, (0, -0.25, 0.41), 'en_amber', (84, 0, 0), parent=b)
    box((0.36, 0.12, 0.08), (0, -0.27, 0.61), 'gold', 0.025, parent=b)
    # gear and star
    c = group((0, -0.01, 0.7), (-14, 0, 0))
    c.parent = b
    cyl(0.17, 0.12, (0, 0, -0.02), 'red_dark', 0.02, parent=c)
    cyl(0.31, 0.11, (0, 0, 0.07), 'gold', 0.025, parent=c)
    for x, y, a in around(8, 0.34, 22.5):
        box((0.15, 0.13, 0.11), (x, y, 0.07), 'gold', 0.025, rot=(0, 0, a), parent=c)
    cyl(0.215, 0.03, (0, 0, 0.135), 'ceramic', 0.01, parent=c)
    for a in (30, 90, 150):
        box((0.32, 0.065, 0.03), (0, 0, 0.16), 'black', 0.008, rot=(0, 0, a), parent=c)
    # arms: cable sleeves like the big one's
    for pts in ([(-0.28, 0, z + 0.72), (-0.5, -0.02, z + 0.66), (-0.58, -0.12, z + 0.5), (-0.5, -0.24, z + 0.4)],
                [(0.28, 0, z + 0.72), (0.52, -0.02, z + 0.62), (0.66, -0.08, z + 0.74), (0.6, -0.14, z + 0.96)]):
        tube(pts, 0.065, 'red')
        for t in (0.25, 0.42, 0.59, 0.76):
            u = 1 - t
            at = [u ** 3 * p + 3 * u * u * t * q + 3 * u * t * t * r + t ** 3 * e for p, q, r, e in zip(*pts)]
            way = [u * u * (q - p) + 2 * u * t * (r - q) + t * t * (e - r) for p, q, r, e in zip(*pts)]
            ring = torus(0.068, 0.018, at, 'red_dark')
            ring.rotation_euler = Vector(way).to_track_quat('Z', 'Y').to_euler()
        ball(0.09, pts[-1], 'gold')
    # spanner
    w = group((0.6, -0.16, z + 0.96), (62, 0, -18))
    box((0.075, 0.46, 0.05), (0, 0.08, 0), 'steel', 0.015, parent=w)
    prism([(-0.05, 0), (0.05, 0), (0.12, 0.07), (0.12, 0.2), (0.05, 0.22), (0.05, 0.11), (-0.05, 0.11), (-0.05, 0.22), (-0.12, 0.2), (-0.12, 0.07)], 0.07, (0, 0.28, -0.035), 'steel', 0.012, parent=w)


FIGURES = {
    'cron-d': cron_d,
    'heap-warden': heap_warden,
    'ssh-agent': ssh_agent,
    'dockerd': dockerd,
    'ksoftirqd': ksoftirqd,
    'rcu-gp': rcu_gp,
    'proc-leak': proc_leak,
    'zombie-proc': zombie_proc,
    'fork-bomb': fork_bomb,
    'watchdog-d': watchdog_d,
    'service': service,
}
