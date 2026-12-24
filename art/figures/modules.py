"""Kernel modules, second set: ext4 (tank), nvidia (bruiser), wireguard (serpent), bpf (bee)."""
from kit import *

LOOKS['mod_nv'] = ('#74b81a', 0, 0.36, 0.5, 0)
LOOKS['mod_nv_dark'] = ('#2f5a16', 0, 0.42, 0.3, 0)
LOOKS['mod_shroud'] = ('#25232e', 0, 0.38, 0.5, 0)
LOOKS['mod_cable'] = ('#2f7fc8', 0, 0.42, 0.3, 0)
LOOKS['mod_cable_dark'] = ('#1c4278', 0, 0.45, 0.3, 0)
LOOKS['mod_bee'] = ('#dcc000', 0, 0.45, 0.15, 0)
LOOKS['mod_tooth'] = ('#f6c65a', 0.2, 0.35, 0.3, 0)
LOOKS['mod_wing'] = ('#d5f0f5', 0, 0.18, 0.8, 0)
LOOKS['mod_case'] = ('#8da2c2', 0.1, 0.4, 0.4, 0)
LOOKS['mod_case_dark'] = ('#4d5d78', 0.1, 0.45, 0.3, 0)
LOOKS['mod_halo'] = ('#b9cbe6', 0.45, 0.28, 0.5, 0)
LOOKS['mod_disk'] = ('#dfe6f0', 1, 0.16, 0, 0)


# ── Helpers ──────────────────────────────────────────────────────────────────

def smooth_path(points, steps=14):
    """Catmull-Rom samples through the points."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(steps):
            t = i / steps
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return [*out, p[-2]]


def cable(points, radius, core, wire, thick=0.02, pitch=0.42, strands=2, taper=6):
    """A braided cable: a core with wires wound around it both ways; thin at the first point."""
    path = smooth_path(points)
    n = len(path)
    size = [radius * min(1, 0.25 + 0.75 * i / (taper * 5)) for i in range(n)]
    c = tube(path, 1, core, smooth=False)
    for q, r in zip(c.data.splines[0].points, size):
        q.radius = r
    side = Vector((0, 0, 1))
    frames, length = [], 0
    for i in range(n):
        d = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        side = (side - d * side.dot(d)).normalized()
        if i:
            length += (path[i] - path[i - 1]).length
        frames.append((path[i], side.copy(), d.cross(side), size[i], length))
    fine = []
    for f, g in zip(frames, frames[1:]):
        for k in range(3):
            t = k / 3
            fine.append((f[0].lerp(g[0], t), f[1].lerp(g[1], t), f[2].lerp(g[2], t), f[3] + (g[3] - f[3]) * t, f[4] + (g[4] - f[4]) * t))
    for way in (1, -1):
        for s in range(strands):
            pts = []
            for at, u, v, r, l in fine:
                a = way * TAU * l / pitch + TAU * s / strands
                pts.append(at + (u * math.cos(a) + v * math.sin(a)) * r * 1.02)
            tube(pts, thick, wire, smooth=False)


def lathe(profile, material, at=(0, 0, 0), parent=None, sides=56):
    """Turns a list of (radius, height) around the z axis."""
    mesh = bpy.data.meshes.new('lathe')
    verts = [(r * math.cos(TAU * i / sides), r * math.sin(TAU * i / sides), h) for r, h in profile for i in range(sides)]
    faces = [(j * sides + i, j * sides + (i + 1) % sides, (j + 1) * sides + (i + 1) % sides, (j + 1) * sides + i)
             for j in range(len(profile) - 1) for i in range(sides)]
    mesh.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('lathe', mesh)
    o.location = at
    bpy.context.collection.objects.link(o)
    mesh.materials.append(mat(material))
    for p in mesh.polygons:
        p.use_smooth = True
    if parent:
        o.parent = parent
    return o


def oval(rx, ry, n=40):
    return [(rx * math.cos(TAU * i / n), ry * math.sin(TAU * i / n)) for i in range(n)]


def sub(parent, at=(0, 0, 0), rot=None):
    g = group(at, rot)
    g.parent = parent
    return g


# ── Figures ──────────────────────────────────────────────────────────────────

def ext4():
    """The tank: a barrel of disk platters in armour, a read arm and the journal as a shield."""
    z = base('player')
    for x in (-0.24, 0.24):
        box((0.32, 0.44, 0.16), (x, -0.06, z + 0.08), 'mod_case_dark', 0.05)
    body = group((0, 0.04, z + 0.14))
    cyl(0.47, 0.12, (0, 0, 0.06), 'mod_case', 0.04, parent=body)
    cyl(0.36, 0.6, (0, 0, 0.35), 'void', 0, parent=body)
    for h in (0.19, 0.34, 0.49):
        cyl(0.5, 0.075, (0, 0, h), 'mod_disk', 0.02, parent=body)
    cyl(0.43, 0.14, (0, 0, 0.63), 'mod_case', 0.05, parent=body)
    # corner armour: the drive housing
    for s in (-1, 1):
        box((0.2, 0.56, 0.6), (s * 0.46, 0.02, 0.33), 'mod_case', 0.06, parent=body)
        pad = sub(body, (s * 0.52, -0.02, 0.7), (-10, s * 16, 0))
        box((0.36, 0.44, 0.22), (0, 0, 0), 'mod_case', 0.08, parent=pad)
        box((0.38, 0.13, 0.24), (0, 0, 0), 'patina', 0.05, parent=pad)
        bolt((0, -0.13, 0.115), 'gold', 0.05, parent=pad)
    # a platter behind the head like a halo
    halo = sub(body, (0, 0.2, 1.06), (48, 0, 0))
    cyl(0.41, 0.05, (0, 0, 0), 'mod_halo', 0.015, parent=halo)
    torus(0.41, 0.03, (0, 0, 0), 'gold', parent=halo)
    cyl(0.15, 0.06, (0, 0, 0.04), 'mod_case_dark', 0.015, parent=halo)
    cyl(0.08, 0.05, (0, 0, 0.08), 'gold', 0.015, sides=6, parent=halo)
    # head
    head = sub(body, (0, -0.1, 0.68))
    cyl(0.27, 0.26, (0, 0, 0.13), 'patina', 0.07, top=0.24, parent=head)
    face = sub(head, (0, -0.2, 0.15), (-24, 0, 0))
    box((0.44, 0.12, 0.2), (0, 0, 0), 'black', 0.05, parent=face)
    for x in (-0.105, 0.105):
        ball(0.066, (x, -0.05, 0), 'glow_mint', parent=face)
    # read/write arm
    tube([(0.54, 0, 0.6), (0.72, -0.1, 0.44), (0.7, -0.28, 0.36)], 0.08, 'steel_dark', parent=body)
    arm = sub(body, (0.7, -0.3, 0.38), (70, 0, -8))
    cyl(0.15, 0.15, (0, 0, 0), 'gold', 0.03, parent=arm)
    cyl(0.07, 0.04, (0, 0, 0.09), 'patina', 0.01, parent=arm)
    prism([(-0.14, 0.05), (0.14, 0.05), (0.04, 0.78), (-0.04, 0.78)], 0.08, (0, 0, -0.03), 'ceramic', 0.015, parent=arm)
    prism([(-0.05, 0.2), (0.05, 0.2), (0.012, 0.56), (-0.012, 0.56)], 0.02, (0, 0, 0.04), 'mod_case_dark', 0.004, parent=arm)
    box((0.17, 0.14, 0.12), (0, 0.82, 0), 'gold', 0.03, parent=arm)
    ball(0.055, (0, 0.82, 0.06), 'glow_mint', parent=arm)
    # journal
    tube([(-0.54, 0, 0.58), (-0.7, -0.12, 0.42), (-0.55, -0.3, 0.34)], 0.08, 'steel_dark', parent=body)
    book = sub(body, (-0.5, -0.45, 0.3), (-16, 0, -14))
    box((0.44, 0.13, 0.54), (0.02, 0, 0), 'silk', 0.01, parent=book)
    for y in (-0.085, 0.085):
        box((0.5, 0.045, 0.6), (0, y, 0), 'blue', 0.015, parent=book)
    box((0.06, 0.2, 0.6), (-0.24, 0, 0), 'blue', 0.03, parent=book)
    for h in (-0.2, 0.2):
        box((0.08, 0.22, 0.06), (-0.24, 0, h), 'gold', 0.015, parent=book)
        box((0.12, 0.06, 0.12), (0.2, -0.09, h * 1.22), 'gold', 0.02, parent=book)
    box((0.27, 0.03, 0.23), (-0.02, -0.11, 0.05), 'silk', 0.01, parent=book)
    for h in (0.1, 0.0):
        box((0.18, 0.02, 0.045), (-0.02, -0.13, h), 'mask_dark', 0, parent=book)


def fan(parent, x, radius):
    """A card fan facing the viewer."""
    g = sub(parent, (x, -0.14, 0), (90, 0, 0))
    cyl(radius, 0.05, (0, 0, 0), 'void', 0, parent=g)
    torus(radius, 0.032, (0, 0, 0.03), 'mod_nv', parent=g)
    for i in range(7):
        blade = sub(g, (0, 0, 0.045), (0, 0, 360 * i / 7 + x * 60))
        prism([(0.04, -0.035), (radius * 0.6, -0.075), (radius * 0.9, -0.02), (radius * 0.86, 0.075), (radius * 0.45, 0.05), (0.04, 0.035)],
              0.014, (0, 0, 0), 'steel', 0.004, rot=(18, 0, 0), parent=blade)
    cyl(radius * 0.32, 0.07, (0, 0, 0.055), 'patina', 0.02, parent=g)
    cyl(radius * 0.15, 0.03, (0, 0, 0.1), 'gold', 0.01, parent=g)


def nvidia():
    """The bruiser: a graphics card for a chest, a mane of cooling fins and very big fists."""
    z = base('player')
    for x in (-0.22, 0.22):
        box((0.27, 0.36, 0.12), (x, -0.05, z + 0.06), 'mod_nv_dark', 0.04)
        cyl(0.1, 0.24, (x, 0.02, z + 0.2), 'steel_dark', 0.02)
    body = group((0, 0.02, z + 0.26))
    box((0.56, 0.34, 0.2), (0, 0.02, 0.06), 'mod_shroud', 0.06, parent=body)
    # mane of fins
    for a in (-78, -52, -26, 0, 26, 52, 78):
        fin = sub(body, (0, 0.26, 0.55), (-12, a, 0))
        box((0.05, 0.26, 0.5), (0, 0, 0.42), 'mod_case', 0.012, parent=fin)
        box((0.06, 0.28, 0.07), (0, 0, 0.67), 'gold', 0.015, parent=fin)
    # the card
    card = sub(body, (0, -0.06, 0.42), (-22, 0, 0))
    box((1.08, 0.26, 0.56), (0, 0, 0), 'mod_shroud', 0.07, parent=card)
    box((1.12, 0.12, 0.6), (0, 0.06, 0), 'mod_nv', 0.05, parent=card)
    for x in (-0.265, 0.265):
        fan(card, x, 0.215)
    box((0.62, 0.05, 0.12), (0, 0.0, -0.34), 'patina_dark', 0.01, parent=card)
    for i in range(7):
        box((0.055, 0.07, 0.1), (-0.24 + i * 0.08, 0, -0.35), 'gold', 0.008, parent=card)
    # head
    head = sub(body, (0, -0.04, 0.82), (-18, 0, 0))
    head.scale = (1.15, 1.15, 1.15)
    box((0.4, 0.36, 0.34), (0, 0, 0.1), 'mod_nv', 0.09, parent=head)
    box((0.34, 0.1, 0.15), (0, -0.16, 0.1), 'black', 0.04, parent=head)
    for x in (-0.085, 0.085):
        ball(0.05, (x, -0.205, 0.1), 'glow_mint', parent=head)
        box((0.17, 0.1, 0.05), (x, -0.2, 0.185), 'mod_nv_dark', 0.015, rot=(0, 14 if x < 0 else -14, 0), parent=head)
    # arms and fists
    for s in (-1, 1):
        ball(0.22, (s * 0.6, 0.02, 0.56), 'mod_nv', parent=body)
        torus(0.215, 0.03, (s * 0.6, 0.02, 0.56), 'gold', (0, s * 35, 0), parent=body)
        tube([(s * 0.62, 0, 0.5), (s * 0.76, -0.08, 0.3), (s * 0.68, -0.26, 0.14)], 0.1, 'steel_dark', parent=body)
        fist = sub(body, (s * 0.66, -0.36, 0.12), (-20, 0, s * -8))
        box((0.33, 0.32, 0.3), (0, 0, 0), 'mod_shroud', 0.08, parent=fist)
        box((0.35, 0.12, 0.32), (0, 0.12, 0), 'mod_nv', 0.05, parent=fist)
        for x in (-0.1, 0, 0.1):
            box((0.08, 0.06, 0.12), (x, -0.16, 0.03), 'gold', 0.02, parent=fist)


def wireguard():
    """The encrypted tunnel: a serpent of braided cable that comes out of its own ring."""
    z = base('player')
    ring = group((0, 0.24, z + 0.66), (-20, 0, 0))
    torus(0.61, 0.075, (0, 0, 0), 'gold', (90, 0, 0), parent=ring)
    torus(0.545, 0.014, (0, -0.05, 0), 'glow_mint', (90, 0, 0), parent=ring)
    for x, h, a in around(8, 0.62, 22.5):
        box((0.2, 0.2, 0.17), (x, 0, h), 'patina', 0.04, rot=(0, -a, 0), parent=ring)
    cable([(-0.74, -0.2, z + 0.5), (-0.6, -0.36, z + 0.24), (-0.22, -0.5, z + 0.14), (0.28, -0.44, z + 0.14), (0.5, -0.08, z + 0.15),
           (0.42, 0.36, z + 0.2), (0.05, 0.56, z + 0.45), (-0.06, 0.42, z + 0.82), (0, 0.12, z + 1.0), (0, -0.14, z + 0.94)],
          0.155, 'mod_cable', 'ceramic', 0.017)
    head = group((0, -0.27, z + 0.9), (-20, 0, 0), 1.3)
    box((0.46, 0.4, 0.3), (0, 0.02, 0.04), 'mod_cable', 0.1, parent=head)
    cyl(0.2, 0.1, (0, 0.24, 0.04), 'gold', 0.03, rot=(90, 0, 0), parent=head)
    # the snout is a plug; its contacts are the teeth
    box((0.38, 0.28, 0.22), (0, -0.25, -0.05), 'mod_case', 0.045, parent=head)
    box((0.3, 0.06, 0.13), (0, -0.375, -0.06), 'void', 0.01, parent=head)
    for x in (-0.099, -0.033, 0.033, 0.099):
        box((0.044, 0.05, 0.095), (x, -0.395, -0.04), 'mod_tooth', 0.008, parent=head)
    box((0.09, 0.3, 0.06), (0, -0.05, 0.2), 'patina', 0.02, parent=head)
    for s in (-1, 1):
        ball(0.1, (s * 0.135, -0.15, 0.13), 'void', parent=head)
        ball(0.072, (s * 0.135, -0.2, 0.155), 'glow_mint', parent=head)
        # angry lids
        box((0.23, 0.17, 0.05), (s * 0.14, -0.15, 0.225), 'mod_cable_dark', 0.02, rot=(-10, s * -24, 0), parent=head)
        horn = tube([(s * 0.17, 0.08, 0.18), (s * 0.3, 0.14, 0.28), (s * 0.31, 0.1, 0.52)], 0.07, 'gold', parent=head)
        for q, r in zip(horn.data.splines[0].points, (1, 0.8, 0.1)):
            q.radius = r
        prism([(0, 0.08), (0.22, 0.14), (0.16, 0.02), (0.2, -0.1), (0, -0.1)] if s > 0 else [(0, 0.08), (-0.22, 0.14), (-0.16, 0.02), (-0.2, -0.1), (0, -0.1)],
              0.05, (s * 0.2, 0.1, 0.0), 'ceramic', 0.01, rot=(80, 0, 0), parent=head)


def bpf():
    """The probe bee: hovers over its hook point and stings where you tell it."""
    z = base('player')
    torus(0.3, 0.025, (0, 0, z + 0.01), 'glow_mint')
    tube([(0, 0.2, z), (0, 0.24, z + 0.3), (0, 0.12, z + 0.5)], 0.025, 'steel', smooth=True)
    bee = group((0, -0.02, z + 0.62), (-36, 0, 0))
    # striped abdomen, cut out of one egg shape
    def egg(h):
        t = (h + 0.42) / 0.78
        return 0.36 * math.sqrt(max(0, 1 - (2 * t - 1) ** 2)) * (0.86 + 0.22 * t)
    cuts = [-0.42, -0.29, -0.17, -0.05, 0.07, 0.36]
    for i, (lo, hi) in enumerate(zip(cuts, cuts[1:])):
        dark = i % 2 == 0
        hs = [lo + (hi - lo) * k / 8 for k in range(9)]
        lathe([(egg(h) * (1 if dark else 1.05), h) for h in hs], 'black' if dark else 'mod_bee', parent=bee)
    # stinger: a test probe
    cyl(0.075, 0.12, (0, 0, -0.44), 'gold', 0.02, parent=bee)
    cyl(0.0, 0.24, (0, 0, -0.6), 'steel', 0, top=0.05, parent=bee)
    torus(0.2, 0.09, (0, 0, 0.32), 'silk', parent=bee)
    # wings with traces
    for s in (-1, 1):
        for size, tilt, h in ((1.0, 24, 0.34), (0.7, -14, 0.2)):
            wing = sub(bee, (s * 0.12, 0.26, h), (62, 0, 0))
            wing.rotation_euler = [math.radians(78), math.radians(-s * tilt), 0]
            cx = s * 0.42 * size
            prism([(x + cx, y) for x, y in oval(0.42 * size, 0.2 * size)], 0.03, (0, 0, 0), 'mod_wing', 0.01, parent=wing)
            tube([(x + cx, y, 0.03) for x, y in oval(0.42 * size, 0.2 * size, 24)], 0.018, 'gold', cyclic=True, parent=wing)
            tube([(0, 0, 0.03), (cx, 0.0, 0.035), (cx * 1.6, 0.05 * size, 0.035)], 0.012, 'gold', smooth=False, parent=wing)
    # head
    head = group((0, 0.12, z + 1.08), (-16, 0, 0), 0.94)
    ball(0.3, (0, 0, 0), 'mod_bee', (1.1, 0.95, 0.92), parent=head)
    ball(0.26, (0, -0.075, -0.015), 'black', (1.06, 0.95, 0.8), parent=head)
    for s in (-1, 1):
        eye(0.1, (s * 0.15, -0.275, 0.05), 'glow_mint', (72, 0, s * 26), rim='gold', parent=head)
        tube([(s * 0.1, 0, 0.24), (s * 0.16, -0.04, 0.42), (s * 0.28, -0.12, 0.5)], 0.022, 'black', parent=head)
        ball(0.055, (s * 0.28, -0.12, 0.5), 'gold', parent=head)
        # arms
        tube([(s * 0.3, -0.06, z + 0.74), (s * 0.46, -0.18, z + 0.62), (s * 0.4, -0.34, z + 0.6)], 0.04, 'black')
        ball(0.07, (s * 0.4, -0.35, z + 0.6), 'gold')


FIGURES = {'ext4': ext4, 'nvidia': nvidia, 'wireguard': wireguard, 'bpf': bpf}
