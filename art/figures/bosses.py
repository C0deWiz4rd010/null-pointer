"""Elites and bosses: oom-killer, mcelog, systemd, gc-daemon and the final boss kernel-panic."""
import kit
from kit import *

kit.LOOKS.update({
    'bosses_cloth': ('#4a5576', 0, 0.5, 0.35, 0),
    'bosses_pcb': ('#1f8a50', 0, 0.36, 0.5, 0),
    'bosses_slate': ('#3a4156', 0.1, 0.42, 0.4, 0),
    'bosses_slate_light': ('#59627c', 0.15, 0.42, 0.4, 0),
    'bosses_case': ('#d9c9a0', 0, 0.42, 0.35, 0),
    'bosses_paper': ('#fff6e2', 0, 0.7, 0, 0.12),
    'bosses_truck': ('#e8871c', 0, 0.36, 0.5, 0),
    'bosses_bluescreen': ('#1246e8', 0, 0.3, 0, 1.0),
    'bosses_lava': ('#ff2a00', 0, 0.5, 0, 1.1),
    'bosses_red': ('#ff1400', 0, 0.4, 0, 1.1),        # deeper than glow_red, which burns out to pink on big lenses
    'bosses_amber': ('#ff8a00', 0, 0.4, 0, 1.1),
    'bosses_blade': ('#dfe6f2', 0.35, 0.3, 0.3, 0),
})


# ── Helpers ──────────────────────────────────────────────────────────────────

def sub(parent, at=(0, 0, 0), rot=None, scale=1.0):
    g = group(at, rot, scale)
    g.parent = parent
    return g


def mesh_part(verts, faces, material, bevel=0.0, thick=0.0, parent=None):
    mesh = bpy.data.meshes.new('part')
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new('part', mesh)
    bpy.context.collection.objects.link(o)
    if thick:
        o.modifiers.new('solid', 'SOLIDIFY').thickness = thick
    return kit._finish(o, material, bevel, parent=parent)


def skirt(profile, folds, material, parent=None, n=108):
    """A draped cloak: profile is a list of (radius, height, fold depth)."""
    verts, faces = [], []
    for r, h, d in profile:
        for i in range(n):
            a = TAU * i / n
            w = 1 + d * math.cos(folds * a)
            verts.append((r * w * math.cos(a), r * w * math.sin(a) * 0.9, h + d * 0.35 * math.cos(folds * a)))
    for k in range(len(profile) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    return mesh_part(verts, faces, material, thick=0.03, parent=parent)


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


def crack(points, width, at, material='bosses_lava', rot=(90, 0, 0), parent=None):
    """A jagged gash through flat (x, y) points, widest in the middle."""
    n = len(points) - 1
    if material == 'bosses_lava':
        crack(points, width * 1.7 + 0.02, at, 'void', rot, parent)
    left, right = [], []
    for i, (x, y) in enumerate(points):
        w = width * (0.15 + math.sin(math.pi * i / n)) * 0.5
        ax, ay = points[max(i - 1, 0)]
        bx, by = points[min(i + 1, n)]
        d = math.hypot(bx - ax, by - ay)
        left.append((x - (by - ay) / d * w, y + (bx - ax) / d * w))
        right.append((x + (by - ay) / d * w, y - (bx - ax) / d * w))
    return prism(left + right[::-1], 0.02 if material == 'void' else 0.03, at, material, 0, rot=rot, parent=parent)


def spike(at, radius, length, material, rot, parent=None, sides=4):
    return cyl(radius, length, at, material, 0, rot=rot, sides=sides, top=0.0, parent=parent)


# ── Elites ───────────────────────────────────────────────────────────────────

def oom_killer():
    """The memory reaper: a hooded cloak and a scythe whose blade is a memory stick."""
    z = base('enemy', 'elite')
    skirt([(0.56, z + 0.03, 0.13), (0.46, z + 0.2, 0.1), (0.36, z + 0.48, 0.06), (0.3, z + 0.75, 0.02), (0.2, z + 0.9, 0)], 9, 'bosses_cloth')
    # mantle: a chip with its legs as ribs
    mantle = group((0, 0.02, z + 0.8), rot=(-12, 0, 0))
    box((0.66, 0.42, 0.16), (0, 0, 0), 'black', 0.05, parent=mantle)
    for x in (-0.36, 0.36):
        for y in (-0.13, 0, 0.13):
            box((0.12, 0.07, 0.05), (x, y, 0.0), 'gold', 0.01, parent=mantle)
            box((0.05, 0.07, 0.16), (x * 1.15, y, -0.07), 'gold', 0.01, parent=mantle)
    # hood
    hood = group((0, -0.08, z + 1.08), rot=(-32, 0, 0))
    ball(0.34, (0, 0.03, 0), 'bosses_cloth', (1, 1, 1.12), parent=hood)
    limb([(0, 0.05, 0.16), (0, 0.08, 0.44), (-0.08, 0.2, 0.52)], 0.25, 0.02, 'bosses_cloth', parent=hood)
    ball(0.27, (0, -0.13, -0.02), 'void', (0.95, 0.8, 1.08), parent=hood)
    rim = torus(0.27, 0.05, (0, -0.22, -0.02), 'bosses_cloth', (90, 0, 0), parent=hood)
    rim.scale = (0.98, 1.14, 1)
    torus(0.225, 0.022, (0, -0.265, -0.02), 'red', (90, 0, 0), parent=hood).scale = (0.98, 1.14, 1)
    for s in (-1, 1):
        prism([(s * 0.035, -0.04), (s * 0.1, -0.06), (s * 0.17, 0.0), (s * 0.175, 0.085), (s * 0.09, 0.045)], 0.03, (0, -0.33, 0.0), 'bosses_red', 0.008, rot=(90, 0, 0), parent=hood)
    # scythe
    s = group((0.6, -0.34, z), rot=(-17, 4, 0))
    cyl(0.04, 1.9, (0, 0, 0.98), 'brass', 0, parent=s)
    cyl(0.055, 0.1, (0, 0, 0.06), 'steel', 0.02, parent=s)
    box((0.2, 0.14, 0.24), (0, 0, 1.86), 'gold', 0.03, parent=s)
    tip = (-1.34, 1.02)
    outer = bezier((0.12, 2.05), (-0.95, 2.36), tip)
    inner = bezier((0.12, 1.75), (-0.78, 2.02), tip)
    edge = bezier((0.1, 1.61), (-0.7, 1.86), tip)
    prism(outer + inner[-2::-1], 0.07, (0, 0.035, 0), 'bosses_pcb', 0.012, rot=(90, 0, 0), parent=s)
    prism(inner + edge[-2::-1], 0.05, (0, 0.025, 0), 'bosses_blade', 0.008, rot=(90, 0, 0), parent=s)
    for i in (3, 5, 7, 9):
        (ax, ay), (bx, by) = outer[i], inner[i]
        a = math.degrees(math.atan2(outer[i + 1][1] - outer[i - 1][1], outer[i - 1][0] - outer[i + 1][0]))
        box((0.15, 0.05, 0.19 - i * 0.008), ((ax + bx) / 2, -0.05, (ay + by) / 2), 'black', 0.012, rot=(0, a, 0), parent=s)
    # arms and bony hands
    limb([(0.3, -0.02, z + 0.8), (0.46, -0.12, z + 0.72), (0.56, -0.24, z + 0.68)], 0.1, 0.15, 'bosses_cloth')
    for i in range(3):
        ball(0.06, (0.6, -0.31 + i * 0.012, z + 0.59 + i * 0.075), 'bone', (1.5, 1.1, 0.75))
    limb([(-0.3, -0.02, z + 0.8), (-0.46, -0.14, z + 0.66), (-0.54, -0.32, z + 0.6)], 0.1, 0.15, 'bosses_cloth')
    ball(0.085, (-0.56, -0.38, z + 0.6), 'bone')
    # lantern: the last process it caught
    lamp = group((-0.57, -0.44, z + 0.3))
    tube([(0, 0.03, 0.26), (0, 0, 0.12)], 0.015, 'gold', smooth=False, parent=lamp)
    box((0.2, 0.2, 0.2), (0, 0, 0), 'bosses_red', 0.03, parent=lamp)
    for h in (-0.11, 0.11):
        box((0.25, 0.25, 0.04), (0, 0, h), 'gold', 0.015, parent=lamp)


def mcelog():
    """The machine-check logger: an old line printer that sticks out a long tongue of paper."""
    z = base('enemy', 'elite')
    for x in (-0.27, 0.27):
        box((0.3, 0.5, 0.17), (x * 1.35, -0.16, z + 0.08), 'bosses_case', 0.06)
    b = group((0, 0.14, z + 0.14), rot=(-16, 0, 0), scale=1.1)
    box((1.0, 0.6, 0.72), (0, 0, 0.36), 'bosses_case', 0.1, parent=b)
    box((1.06, 0.64, 0.09), (0, 0, 0.1), 'steel_dark', 0.03, parent=b)
    # face
    box((0.82, 0.08, 0.34), (0, -0.28, 0.52), 'black', 0.05, parent=b)
    for x in (-0.2, 0.2):
        eye(0.115, (x, -0.34, 0.53), 'bosses_red', rot=(84, 0, 0), rim='steel_dark', parent=b)
        box((0.32, 0.12, 0.07), (x, -0.36, 0.7), 'bosses_case', 0.02, rot=(0, 22 if x < 0 else -22, 0), parent=b)
    # mouth with key teeth
    box((0.76, 0.08, 0.2), (0, -0.29, 0.24), 'void', 0.03, parent=b)
    for i in range(6):
        x = -0.3 + i * 0.12
        box((0.09, 0.07, 0.08), (x, -0.34, 0.33), 'silk', 0.02, parent=b)
    # platen with knobs
    cyl(0.13, 1.06, (0, 0.12, 0.76), 'rubber', 0.02, rot=(0, 90, 0), parent=b)
    for x in (-0.6, 0.6):
        cyl(0.17, 0.12, (x, 0.12, 0.76), 'black', 0.03, rot=(0, 90, 0), sides=12, parent=b)
        cyl(0.08, 0.16, (x, 0.12, 0.76), 'gold', 0.02, rot=(0, 90, 0), parent=b)
    # warning lamp
    cyl(0.17, 0.1, (0, 0.06, 0.92), 'steel_dark', 0.03, parent=b)
    ball(0.14, (0, 0.06, 0.97), 'bosses_amber', (1, 1, 1.25), parent=b)
    for x in (-0.13, 0.13):
        tube([(x, 0.06, 0.93), (x, 0.06, 1.12), (0, 0.06, 1.2)], 0.018, 'steel', parent=b)
    crack([(0.0, 0.0), (0.08, -0.1), (0.03, -0.16), (0.12, -0.27), (0.08, -0.36)], 0.06, (0.36, -0.29, 0.44), parent=b)
    # tongue
    path = bezier((0, -0.2, z + 0.44), (0, -0.56, z + 0.52), (0, -0.6, z + 0.14), 11) + bezier((0, -0.6, z + 0.1), (0, -0.61, 0.0), (0, -0.74, 0.1), 5)
    cyl(0.07, 0.52, (0, -0.71, 0.16), 'bosses_paper', 0.01, rot=(0, 90, 0))
    half = 0.26
    verts = [(s * half, y, h) for _, y, h in path for s in (-1, 1)]
    mesh_part(verts, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(path) - 1)], 'bosses_paper', thick=0.015)
    for k, i in enumerate((3, 5, 7, 9, 11)):
        (_, ya, ha), (_, yb, hb), (_, y, h) = path[i - 1], path[i + 1], path[i]
        a = math.degrees(math.atan2(hb - ha, yb - ya))
        w = (0.38, 0.26, 0.38, 0.32, 0.22)[k]
        box((w, 0.045, 0.035), ((w - 0.38) / 2, y, h), 'red' if k == 2 else 'black', 0, rot=(a, 0, 0))
    # arms: type bars
    for s in (-1, 1):
        limb([(s * 0.5, 0.0, z + 0.45), (s * 0.72, -0.08, z + 0.5), (s * 0.7, -0.34, z + 0.38)], 0.06, 0.06, 'steel_dark')
        box((0.2, 0.2, 0.2), (s * 0.7, -0.4, z + 0.36), 'black', 0.04, rot=(-20, 0, s * 12))
        box((0.13, 0.03, 0.13), (s * 0.715, -0.505, z + 0.4), 'silk', 0.01, rot=(-20, 0, s * 12))


# ── Bosses ───────────────────────────────────────────────────────────────────

def systemd():
    """PID 1: a crowned octopus that conducts every other process."""
    z = base('enemy', 'boss')
    cyl(0.4, 0.5, (0, 0.02, z + 0.25), 'red_dark', 0.05, top=0.26)
    for r, h in ((0.41, 0.06), (0.36, 0.2), (0.32, 0.34)):
        torus(r, 0.035, (0, 0.02, z + h), 'steel_dark')
    arms = [
        ([(0.15, -0.1, z + 0.45), (0.3, -0.45, z + 0.1), (0.62, -0.62, z + 0.0), (0.55, -0.75, z + 0.35)], 'blue'),
        ([(0.2, 0.05, z + 0.5), (0.6, 0.0, z + 0.1), (1.0, -0.12, z + 0.35), (0.82, -0.12, z + 0.8)], 'ceramic'),
        ([(0.15, 0.15, z + 0.5), (0.65, 0.3, z + 0.4), (0.95, 0.25, z + 0.95), (0.68, 0.2, z + 1.42)], 'green'),
    ]
    for pts, colour in arms:
        for s in (-1, 1):
            p = [(s * x, y, h) for x, y, h in pts]
            limb(p, 0.14, 0.065, 'red')
            for t in (0.3, 0.42, 0.54, 0.66, 0.78, 0.9):       # ribs of a cable sleeve
                u = 1 - t
                at = [u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d for a, b, c, d in zip(*p)]
                way = [u * u * (b - a) + 2 * u * t * (c - b) + t * t * (d - c) for a, b, c, d in zip(*p)]
                ring = torus(0.137 - 0.075 * t, 0.022, at, 'red_dark')
                ring.rotation_euler = Vector(way).to_track_quat('Z', 'Y').to_euler()
            x, y, h = p[-1]
            paint = {('blue', -1): 'yellow', ('green', -1): None, ('ceramic', -1): 'pink'}.get((colour, s), colour)
            torus(0.075, 0.03, (x, y, h - 0.04), 'gold')
            if paint is None:                       # the baton
                b = group((x, y, h), rot=(-8, -28, 0))
                cyl(0.03, 0.5, (0, 0, 0.2), 'silk', 0, top=0.018, parent=b)
                ball(0.07, (0, 0, -0.02), 'gold', parent=b)
                continue
            g = group((x, y, h + 0.12), rot=(-20, 0, s * 14))
            box((0.24, 0.24, 0.24), (0, 0, 0), paint, 0.04, parent=g)
            for e in (-0.05, 0.05):
                box((0.04, 0.03, 0.07), (e, -0.12, 0.02), 'black', 0.01, parent=g)
    # head
    head = group((0, -0.02, z + 0.92), rot=(-24, 0, 0))
    ball(0.45, (0, 0, 0), 'red', (1.06, 1, 0.96), parent=head)
    torus(0.455, 0.035, (0, 0, -0.16), 'gold', parent=head).scale = (1.0, 0.95, 1)
    for x in (-0.17, 0.17):
        eye(0.12, (x, -0.41, 0.03), 'bosses_amber', rot=(86, 0, 40 * x), parent=head)
        box((0.3, 0.14, 0.08), (x, -0.42, 0.19), 'gold', 0.025, rot=(0, 24 if x < 0 else -24, 60 * x), parent=head)
    # crown
    crown = sub(head, (0, 0.03, 0.36))
    cyl(0.33, 0.14, (0, 0, 0.03), 'gold', 0.03, parent=crown)
    cyl(0.27, 0.02, (0, 0, 0.105), 'red_dark', 0, parent=crown)
    for x, y, a in around(7, 0.3, -90):
        if a > -89:
            spike((x, y, 0.22), 0.09, 0.32, 'gold', (0, 0, a), parent=crown)
            ball(0.045, (x, y, 0.38), 'bosses_red', parent=crown)
    medal = sub(crown, (0, -0.33, 0.15), (90, 0, 0))
    cyl(0.2, 0.07, (0, 0, 0), 'gold', 0.025, parent=medal)
    cyl(0.155, 0.03, (0, 0, 0.035), 'ceramic', 0.01, parent=medal)
    prism([(-0.075, -0.1), (0.075, -0.1), (0.075, -0.06), (0.03, -0.06), (0.03, 0.11), (-0.02, 0.11), (-0.08, 0.06), (-0.06, 0.03), (-0.025, 0.05), (-0.025, -0.06), (-0.075, -0.06)],
          0.03, (0, 0, 0.045), 'black', 0.004, parent=medal)


def gc_daemon():
    """The garbage collector: half refuse lorry, half dustbin, and always hungry."""
    z = base('enemy', 'boss')
    for x in (-0.5, 0.5):
        for y in (-0.22, 0.3):
            cyl(0.23, 0.2, (x, y, z + 0.2), 'rubber', 0.05, rot=(0, 90, 0))
            cyl(0.11, 0.22, (x, y, z + 0.2), 'steel', 0.02, rot=(0, 90, 0))
    # throat and lower jaw
    box((0.98, 0.55, 0.95), (0, 0.26, z + 0.68), 'bosses_truck', 0.08)
    box((0.84, 0.3, 0.62), (0, 0.02, z + 0.72), 'red_dark', 0.02)
    box((1.04, 0.72, 0.36), (0, -0.24, z + 0.36), 'bosses_truck', 0.07)
    box((0.86, 0.54, 0.04), (0, -0.22, z + 0.54), 'void', 0)
    lip = group((0, -0.6, z + 0.4), rot=(-12, 0, 0))
    box((1.12, 0.1, 0.24), (0, 0, 0), 'yellow', 0.03, parent=lip)
    for i in range(5):
        x = -0.42 + i * 0.21
        prism([(x - 0.08, -0.1), (x - 0.01, -0.1), (x + 0.08, 0.1), (x + 0.01, 0.1)], 0.02, (0, -0.045, 0), 'black', 0, rot=(90, 0, 0), parent=lip)
    for i in range(6):
        spike((-0.44 + i * 0.176, 0.02, 0.2), 0.085, 0.2, 'silk', (0, 0, 45), parent=lip)
    # rubbish
    for at, size, colour, rot in [
        ((-0.26, -0.3, 0.64), (0.3, 0.03, 0.3), 'bone', (-50, 18, 12)),
        ((0.29, -0.28, 0.66), (0.32, 0.03, 0.26), 'pink', (-42, -25, -10)),
        ((-0.06, -0.14, 0.74), (0.26, 0.2, 0.08), 'bosses_pcb', (-35, 20, 30)),
        ((0.2, -0.1, 0.78), (0.18, 0.18, 0.18), 'ceramic', (10, 40, 30)),
        ((-0.28, -0.08, 0.76), (0.2, 0.2, 0.2), 'steel', (35, 10, 20)),
    ]:
        box(size, (at[0], at[1], z + at[2]), colour, 0.02, rot=rot)
    victim = group((0.05, -0.4, z + 0.68), rot=(-22, 12, 8))
    box((0.25, 0.22, 0.25), (0, 0, 0), 'blue', 0.03, parent=victim)
    for x in (-0.055, 0.055):
        box((0.05, 0.03, 0.08), (x, -0.11, 0.02), 'glow_white', 0.01, parent=victim)
    # upper jaw: the lid
    lid = group((0, 0.14, z + 1.14), rot=(-26, 0, 0))
    box((1.12, 0.72, 0.4), (0, -0.04, 0.14), 'bosses_truck', 0.1, parent=lid)
    box((1.16, 0.76, 0.07), (0, -0.04, -0.05), 'steel_dark', 0.02, parent=lid)
    for i in range(6):
        spike((-0.44 + i * 0.176, -0.36, -0.16), 0.085, 0.2, 'silk', (180, 0, 45), parent=lid)
    for x in (-0.28, 0.28):
        eye(0.14, (x, -0.42, 0.16), 'bosses_amber', rim='steel_dark', parent=lid)
        box((0.4, 0.16, 0.08), (x, -0.45, 0.36), 'black', 0.025, rot=(0, 20 if x < 0 else -20, 0), parent=lid)
    for x in (-0.3, 0, 0.3):
        box((0.1, 0.5, 0.06), (x, 0.05, 0.36), 'black', 0.02, parent=lid)
    cyl(0.1, 0.05, (0, -0.2, 0.41), 'steel_dark', 0.01, parent=lid)
    ball(0.085, (0, -0.2, 0.45), 'bosses_red', (1, 1, 1.3), parent=lid)
    # exhausts
    for x in (-0.42, 0.42):
        cyl(0.075, 1.0, (x, 0.52, z + 1.3), 'steel', 0.01)
        cyl(0.1, 0.12, (x, 0.52, z + 1.8), 'steel_dark', 0.02)
    # grippers
    for s in (-1, 1):
        ball(0.16, (s * 0.56, 0.16, z + 0.86), 'steel_dark')
        limb([(s * 0.58, 0.16, z + 0.86), (s * 0.95, 0.12, z + 0.9), (s * 0.92, -0.25, z + 0.72), (s * 0.82, -0.42, z + 0.66)], 0.08, 0.08, 'steel')
        hand = group((s * 0.82, -0.44, z + 0.64), rot=(70, 0, 0))
        cyl(0.12, 0.1, (0, 0, 0), 'steel_dark', 0.02, parent=hand)
        for _, _, a in around(3, 1, 90):
            f = sub(hand, rot=(0, 0, a))
            limb([(0.08, 0, 0.03), (0.24, 0, 0.12), (0.2, 0, 0.26), (0.06, 0, 0.32)], 0.05, 0.03, 'red', parent=f)


def kernel_panic():
    """The end of everything: a cracked monolith that wears the blue screen as its face."""
    z = base('enemy', 'boss')
    for x in (-0.28, 0.28):
        box((0.34, 0.46, 0.34), (x, 0.06, z + 0.16), 'bosses_slate', 0.07)
        box((0.38, 0.5, 0.09), (x, 0.03, z + 0.05), 'gold_dull', 0.03)
    b = group((0, 0.05, z + 0.26), rot=(-17, 0, 0))
    prism([(-0.38, 0), (0.38, 0), (0.56, 0.62), (0.56, 1.2), (0.46, 1.32), (-0.46, 1.32), (-0.56, 1.2), (-0.56, 0.62)], 0.44, (0, 0.22, 0), 'bosses_slate', 0.05, rot=(90, 0, 0), parent=b)
    # face
    box((0.98, 0.1, 0.68), (0, -0.24, 0.9), 'black', 0.06, parent=b)
    box((0.86, 0.06, 0.56), (0, -0.28, 0.9), 'bosses_bluescreen', 0.03, parent=b)
    for s in (-1, 1):
        prism([(s * 0.09, 0.02), (s * 0.31, 0.02), (s * 0.31, 0.18), (s * 0.09, 0.06)], 0.02, (0, -0.31, 0.93), 'glow_white', 0, rot=(90, 0, 0), parent=b)
    tube(bezier((-0.22, -0.325, 0.7), (0, -0.325, 0.94), (0.22, -0.325, 0.7)), 0.032, 'glow_white', parent=b)
    # chest: heat spreader with the melting core
    box((0.6, 0.08, 0.44), (0, -0.23, 0.29), 'bosses_blade', 0.04, parent=b)
    crack([(-0.24, 0.12), (-0.1, 0.03), (-0.05, 0.1), (0.05, -0.04), (0.11, 0.03), (0.25, -0.12)], 0.1, (0, -0.265, 0.29), parent=b)
    crack([(-0.02, 0.05), (-0.04, -0.06), (0.03, -0.1), (0.0, -0.2)], 0.06, (0, -0.265, 0.29), parent=b)
    # the case and the screen are split
    crack([(0.42, 0.62), (0.36, 0.46), (0.41, 0.36), (0.33, 0.22), (0.36, 0.1)], 0.06, (0.02, -0.22, 0.0), parent=b)
    crack([(-0.42, 0.62), (-0.38, 0.5), (-0.42, 0.42), (-0.35, 0.3)], 0.06, (0, -0.22, 0.0), parent=b)
    crack([(0.44, 0.29), (0.3, 0.2), (0.27, 0.24), (0.14, 0.12)], 0.035, (0, -0.31, 0.9), 'black', parent=b)
    crack([(0.27, 0.24), (0.24, 0.12), (0.3, 0.02), (0.27, -0.06)], 0.03, (0.05, -0.31, 0.9), 'black', parent=b)
    # horns: heatsink fins on a copper pipe
    for s in (-1, 1):
        path = bezier((s * 0.36, 0.02, 1.26), (s * 0.98, 0.02, 1.3), (s * 0.78, -0.08, 1.92), 11)
        limb(path, 0.07, 0.03, 'copper', parent=b)
        for i in range(1, 11):
            d = Vector(path[i + 1]) - Vector(path[i - 1])
            f = 0.38 - i * 0.026
            o = box((f, f, 0.046), path[i], 'bosses_blade', 0.012, parent=b)
            o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        spike(path[-1], 0.06, 0.2, 'gold', (0, s * -14, 0), parent=b, sides=12)
        # shoulders
        sh = sub(b, (s * 0.66, 0.02, 0.86), (0, s * 10, 0))
        box((0.36, 0.46, 0.4), (0, 0, 0), 'bosses_slate_light', 0.09, parent=sh)
        for y in (-0.12, 0.12):
            spike((s * 0.2, y, 0.16), 0.06, 0.26, 'gold', (0, s * 60, 0), parent=sh, sides=8)
        crack([(-0.1, 0.15), (0.0, 0.05), (-0.04, -0.02), (0.08, -0.16)], 0.075, (0, -0.225, 0), parent=sh)
        # arm and fist
        arm = bezier((s * 0.72, 0.0, z + 0.95), (s * 0.9, -0.1, z + 0.7), (s * 0.76, -0.38, z + 0.45), 8)
        limb(arm, 0.13, 0.15, 'black')
        for i, thick, colour in ((3, 0.035, 'bosses_lava'), (5, 0.035, 'bosses_lava'), (7, 0.055, 'gold')):
            ring = torus(0.128 + i * 0.002, thick, arm[i], colour)
            ring.rotation_euler = (Vector(arm[i + 1]) - Vector(arm[i - 1])).to_track_quat('Z', 'Y').to_euler()
        fist = group((s * 0.74, -0.46, z + 0.36), rot=(-14, 0, s * 8), scale=1.18)
        box((0.42, 0.38, 0.36), (0, 0, 0), 'bosses_slate', 0.09, parent=fist)
        crack([(-0.14, 0.06), (-0.05, -0.02), (0.02, 0.05), (0.14, -0.06)], 0.06, (0, 0.02, 0.17), rot=None, parent=fist)
        for i in range(3):
            x = -0.13 + i * 0.13
            box((0.115, 0.14, 0.28), (x, -0.17, -0.01), 'bosses_slate_light', 0.04, parent=fist)
            spike((x, -0.22, 0.17), 0.045, 0.14, 'gold', (45, 0, 0), parent=fist, sides=8)
    # ram pins along the crest
    for x in (-0.2, 0, 0.2):
        spike((x, 0.02, 1.42), 0.06, 0.26 if x else 0.36, 'gold', None, parent=b, sides=8)


FIGURES = {
    'oom-killer': oom_killer,
    'mcelog': mcelog,
    'systemd': systemd,
    'gc-daemon': gc_daemon,
    'kernel-panic': kernel_panic,
}
