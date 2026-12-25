"""Shared look for every render: camera, light, materials and small modelling helpers.

One unit is the radius of a board hex. The board lies in the XY plane (y points away from the
viewer), z is up. Everything is seen through the same tilted orthographic camera.
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

TILT = 0.75                       # how much the ground is squashed on screen
ELEVATION = math.asin(TILT)       # camera angle above the board
HEIGHT = math.cos(ELEVATION)      # how much of a height is visible on screen
PX = 200                          # pixels per unit

TAU = math.tau


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIALS.clear()


# ── Materials ────────────────────────────────────────────────────────────────

def srgb(code):
    """'#rrggbb' to the linear colour Blender wants."""
    out = []
    for i in (1, 3, 5):
        c = int(code[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1)


# name: (colour, metallic, roughness, coat, emission strength)
LOOKS = {
    'mask': ('#45256f', 0, 0.38, 0.6, 0),
    'mask_dark': ('#1f1138', 0, 0.45, 0.4, 0),
    'mask_light': ('#5a3a8c', 0, 0.4, 0.5, 0),
    'gold': ('#e3a63a', 1, 0.24, 0, 0),
    'gold_dull': ('#b07d2c', 1, 0.42, 0, 0),
    'brass': ('#c98f34', 1, 0.33, 0, 0),
    'copper': ('#c8693f', 1, 0.3, 0, 0),
    'patina': ('#4fb894', 0.15, 0.5, 0.2, 0),
    'patina_dark': ('#25705c', 0.1, 0.55, 0.1, 0),
    'steel': ('#b9c2d2', 1, 0.3, 0, 0),
    'steel_dark': ('#596073', 1, 0.38, 0, 0),
    'silk': ('#f3ead6', 0, 0.6, 0, 0),
    'ceramic': ('#e6dfd2', 0, 0.35, 0.4, 0),
    'black': ('#17131f', 0, 0.42, 0.3, 0),
    'void': ('#07040c', 0, 0.9, 0, 0),
    'rubber': ('#211c2b', 0, 0.75, 0, 0),
    'red': ('#d63a22', 0, 0.35, 0.5, 0),
    'red_dark': ('#7d1c14', 0, 0.42, 0.3, 0),
    'orange': ('#ee7a2b', 0, 0.38, 0.4, 0),
    'yellow': ('#d88f1f', 0, 0.38, 0.4, 0),
    'blue': ('#2d56a0', 0, 0.38, 0.4, 0),
    'green': ('#4f9a4a', 0, 0.42, 0.3, 0),
    'bone': ('#cfc2a4', 0, 0.6, 0, 0),
    'pink': ('#d86a8c', 0, 0.42, 0.3, 0),
    'glow_mint': ('#7dffd2', 0, 0.4, 0, 5),
    'glow_red': ('#ff4a22', 0, 0.4, 0, 6),
    'glow_amber': ('#ffb13a', 0, 0.4, 0, 5),
    'ember': ('#ff4a08', 0, 0.5, 0, 1.3),
    'glow_blue': ('#5aa8ff', 0, 0.4, 0, 5),
    'glow_white': ('#fff2d8', 0, 0.4, 0, 4),
}
MATERIALS = {}


def mat(name):
    if name in MATERIALS:
        return MATERIALS[name]
    colour, metallic, rough, coat, glow = LOOKS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb(colour)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    if glow:
        b.inputs['Emission Color'].default_value = srgb(colour)
        b.inputs['Emission Strength'].default_value = glow
    MATERIALS[name] = m
    return m


# ── Shapes ───────────────────────────────────────────────────────────────────

def _finish(obj, material, bevel=0.0, smooth=True, rot=None, parent=None, segments=3):
    obj.data.materials.append(mat(material))
    if rot:
        obj.rotation_euler = [math.radians(a) for a in rot]
    if bevel:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(40)
        mod.harden_normals = True
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
        if not bevel:
            mod = obj.modifiers.new('split', 'EDGE_SPLIT')
            mod.split_angle = math.radians(45)
    if parent:
        obj.parent = parent
    return obj


def box(size, at, material, bevel=0.03, rot=None, parent=None):
    """`at` is the centre."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _finish(o, material, bevel, rot=rot, parent=parent)


def cyl(radius, height, at, material, bevel=0.02, rot=None, sides=48, top=None, parent=None):
    """Cylinder or, with `top`, a cone segment; `at` is the centre."""
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius if top is None else top, depth=height, location=at)
    return _finish(bpy.context.object, material, bevel, rot=rot, parent=parent)


def ball(radius, at, material, scale=(1, 1, 1), rot=None, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=radius, location=at)
    o = bpy.context.object
    o.scale = scale
    return _finish(o, material, rot=rot, parent=parent)


def torus(radius, thick, at, material, rot=None, parent=None, sides=16):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=thick, major_segments=64, minor_segments=sides, location=at)
    return _finish(bpy.context.object, material, rot=rot, parent=parent)


def prism(points, height, at, material, bevel=0.02, rot=None, parent=None):
    """Extrudes a flat outline (list of (x, y)) upwards from `at`."""
    mesh = bpy.data.meshes.new('prism')
    bm = bmesh.new()
    low = [bm.verts.new((x, y, 0)) for x, y in points]
    face = bm.faces.new(low)
    top = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, 0, height), verts=[v for v in top['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new('prism', mesh)
    o.location = at
    bpy.context.collection.objects.link(o)
    return _finish(o, material, bevel, smooth=False, rot=rot, parent=parent)


def tube(points, radius, material, parent=None, cyclic=False, smooth=True):
    """A cable, pipe or wire through the given points."""
    curve = bpy.data.curves.new('tube', 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 6
    curve.resolution_u = 10
    curve.use_fill_caps = True
    s = curve.splines.new('NURBS' if smooth else 'POLY')
    s.points.add(len(points) - 1)
    for p, co in zip(s.points, points):
        p.co = (*co, 1)
    if smooth:
        s.use_endpoint_u = not cyclic
        s.order_u = min(4, len(points))
    s.use_cyclic_u = cyclic
    o = bpy.data.objects.new('tube', curve)
    bpy.context.collection.objects.link(o)
    curve.materials.append(mat(material))
    if parent:
        o.parent = parent
    return o


def text(body, size, at, material, rot=None, depth=0.01, parent=None):
    """Lettering in Blender's built-in font, facing up unless rotated (rot=(90, 0, 0) faces the viewer)."""
    curve = bpy.data.curves.new('text', 'FONT')
    curve.body = body
    curve.size = size
    curve.extrude = depth
    curve.align_x = 'CENTER'
    curve.align_y = 'CENTER'
    o = bpy.data.objects.new('text', curve)
    o.location = at
    if rot:
        o.rotation_euler = [math.radians(a) for a in rot]
    curve.materials.append(mat(material))
    bpy.context.collection.objects.link(o)
    if parent:
        o.parent = parent
    return o


def group(at=(0, 0, 0), rot=None, scale=1.0):
    """An empty to hang parts on (`parent=`); their positions are then relative to it."""
    o = bpy.data.objects.new('group', None)
    o.location = at
    if rot:
        o.rotation_euler = [math.radians(a) for a in rot]
    o.scale = (scale, scale, scale)
    bpy.context.collection.objects.link(o)
    return o


def around(n, radius, start=0.0):
    """n points on a circle, with their angle in degrees."""
    for i in range(n):
        a = start + 360 * i / n
        yield radius * math.cos(math.radians(a)), radius * math.sin(math.radians(a)), a


def hexagon(radius):
    """Pointy side towards the viewer, like the hexes of the board."""
    return [(radius * math.cos(math.radians(60 * i - 30)), radius * math.sin(math.radians(60 * i - 30))) for i in range(6)]


def bolt(at, material='gold', radius=0.045, rot=None, parent=None):
    return cyl(radius, 0.04, at, material, 0.01, rot=rot, sides=6, parent=parent)


def eye(radius, at, glow, rot=(90, 0, 0), rim='black', parent=None):
    """A round lens that looks at the viewer: rim, glowing iris, highlight."""
    g = group(at, rot)
    if parent:
        g.parent = parent
    cyl(radius * 1.35, radius * 0.5, (0, 0, 0), rim, radius * 0.15, parent=g)
    ball(radius, (0, 0, radius * 0.18), glow, (1, 1, 0.45), parent=g)
    ball(radius * 0.24, (-radius * 0.34, radius * 0.36, radius * 0.55), 'glow_white', parent=g)
    return g


# ── Bases ────────────────────────────────────────────────────────────────────

def base(side, rank='normal'):
    """The foot of a figure. side: 'player' or 'enemy'. Returns the height to build on."""
    body, trim = ('patina', 'gold') if side == 'player' else ('red', 'steel_dark')
    r = 0.7 if rank == 'boss' else 0.62
    cyl(r, 0.1, (0, 0, 0.05), 'black', 0.02)
    cyl(r * 0.95, 0.07, (0, 0, 0.125), body, 0.025)
    cyl(r * 0.78, 0.04, (0, 0, 0.16), 'mask_dark', 0.01)
    if rank != 'normal':
        torus(r * 0.98, 0.035, (0, 0, 0.12), 'gold')
    if rank == 'boss':
        for x, y, a in around(12, r * 1.02):
            box((0.1, 0.14, 0.12), (x, y, 0.08), 'gold', 0.02, rot=(0, 0, a))
    elif side == 'enemy':
        for x, y, a in around(6, r * 0.98, 30):
            cyl(0.06, 0.14, (x, y, 0.1), trim, 0, rot=(0, 90, a), sides=4, top=0.0)
    else:
        for x, y, a in around(6, r * 0.86, 30):
            bolt((x, y, 0.165), trim, 0.04)
    return 0.18


# ── Scene ────────────────────────────────────────────────────────────────────

def area(at, target, size, power, colour, gloss=True):
    light = bpy.data.lights.new('area', 'AREA')
    light.size = size
    light.energy = power
    light.color = srgb(colour)[:3]
    o = bpy.data.objects.new('area', light)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_glossy = gloss
    bpy.context.collection.objects.link(o)


def lights(power=1.0, gloss=True):
    """`gloss=False` keeps the lamps from mirroring in large flat faces."""
    area((-4.5, -2.5, 6.5), (0, 0, 0.4), 3.2, 620 * power, '#ffe2b8', gloss)     # key: warm, from the upper left
    area((5.5, -3.5, 3.0), (0, 0, 0.5), 5.0, 170 * power, '#a58bff', gloss)      # fill: the mask colour
    area((1.5, 6.0, 4.0), (0, 0, 0.7), 3.0, 420 * power, '#9fdcff', gloss)       # rim: cold, from behind
    world = bpy.data.worlds.new('world')
    bpy.context.scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    # Metal needs something to mirror: a dark floor, a violet horizon and a bright warm ceiling.
    coord, sep = nodes.new('ShaderNodeTexCoord'), nodes.new('ShaderNodeSeparateXYZ')
    ramp = nodes.new('ShaderNodeValToRGB')
    remap = nodes.new('ShaderNodeMapRange')
    remap.inputs['From Min'].default_value = -1
    ramp.color_ramp.elements[0].color = srgb('#120a1e')
    ramp.color_ramp.elements[1].color = srgb('#ffe9c8')
    mid = ramp.color_ramp.elements.new(0.55)
    mid.color = srgb('#4a3568')
    links.new(coord.outputs['Generated'], sep.inputs[0])
    links.new(sep.outputs['Z'], remap.inputs['Value'])
    links.new(remap.outputs[0], ramp.inputs[0])
    links.new(ramp.outputs[0], nodes['Background'].inputs['Color'])
    nodes['Background'].inputs['Strength'].default_value = 0.55


def camera(width, height, centre=(0, 0, 0), px=PX, elevation=ELEVATION, turn=0.0):
    """Frames `width` x `height` units on screen around the point `centre`."""
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = max(width, height)
    o = bpy.data.objects.new('cam', cam)
    d = 30
    a = math.radians(turn)
    o.location = Vector(centre) + Vector((math.sin(a) * math.cos(elevation), -math.cos(a) * math.cos(elevation), math.sin(elevation))) * d
    o.rotation_euler = (math.pi / 2 - elevation, 0, a)
    bpy.context.collection.objects.link(o)
    scene.camera = o
    scene.render.resolution_x = round(width * px)
    scene.render.resolution_y = round(height * px)


def render(path, samples=96, quality=88):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    # The processor draws unless ART_DEVICE=gpu asks for the graphics card.
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI') if os.environ.get('ART_DEVICE') == 'gpu' else ():
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        found = [d for d in prefs.devices if d.type == kind]
        if found:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = 'GPU'
            break
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0.25
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = quality
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
