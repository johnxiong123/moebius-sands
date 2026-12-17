#!/usr/bin/env python3
"""Build Moebius oasis GLB assets with Blender 4.3.2.

Outputs (assets/models/):
  * oasis_bridge.glb        - travertine arch footbridge (APPROVED v2 - unchanged)
  * umbrella_tree_a.glb     - wide classic umbrella acacia, LOD0  (<= 32k tris)
  * umbrella_tree_b.glb     - taller twin-tier leaning acacia, LOD0 (<= 32k tris)
  * umbrella_tree_lod1.glb  - lightweight shoreline / mid-distance LOD1 (<= 12k tris)

Trees are rebuilt as: overlapping tapered limb tubes -> Voxel Remesh (welds every
root flare / branch fork) -> fluted ridge relief -> Decimate -> limb-following
cylindrical UVs; crowns are terraced flat leaf shelves built purely from crisp
compound-leaf frond rosettes (no solid blob cores) with outward-blended normals
and baked vertex-colour AO + sun gradient.

Previews (Cycles, hand-inked textures x COLOR_0, for art review only):
  /tmp/moebius-v3-blender/oasis/{bridge_threequarter,bridge_closeup_arch,
                                 tree_a_full,tree_b_under_canopy,tree_lod1_check}.png

Run:
  Blender --background --python tools/build_oasis_assets_glb.py
Optional args after "--":
  --only trees|bridge|tree_a|tree_b|lod1   build only the selected target(s), comma separated
  --no-render                     skip preview renders
  --no-ao                         skip Cycles AO bake (fast geometry iteration)
  --debug                         render extra diagnostic views into /tmp/oasis_test/

Authoring space is Blender Z-up: X = bridge span, Y = bridge width (glTF Z = -Y),
Z = height (glTF Y = Z).  Every asset is authored with its origin at (0, 0, 0).
"""
import math
import os
import random
import sys
import time

import bmesh
import bpy
from mathutils import Quaternion, Vector
from mathutils import noise as mnoise

# ----------------------------------------------------------------------------
# Paths / configuration
# ----------------------------------------------------------------------------
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_DIR = os.path.join(PROJECT_ROOT, "assets", "models")
PREVIEW_DIR = "/tmp/moebius-v3-blender/oasis"
DEBUG_DIR = "/tmp/oasis_test"

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ONLY = "all"
if "--only" in ARGV:
    ONLY = ARGV[ARGV.index("--only") + 1]
NO_RENDER = "--no-render" in ARGV
NO_AO = "--no-ao" in ARGV
DEBUG = "--debug" in ARGV


def log(*a):
    print("[oasis]", *a, flush=True)


# ----------------------------------------------------------------------------
# Small math helpers
# ----------------------------------------------------------------------------
def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def lerp(a, b, t):
    return a + (b - a) * t


def vlerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(len(a)))


def smoothstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = clamp((x - a) / (b - a))
    return t * t * (3.0 - 2.0 * t)


# ----------------------------------------------------------------------------
# Scene / material / mesh helpers
# ----------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # cached preview materials belong to the previous scene and are now invalid RNA
    try:
        _PREVIEW_MAT_CACHE.clear()
    except NameError:
        pass
    try:
        _PREVIEW_TEX_CACHE.clear()
    except NameError:
        pass
    scn = bpy.context.scene
    scn.unit_settings.system = 'METRIC'
    scn.unit_settings.scale_length = 1.0
    return scn


def make_material(name, base, roughness=0.85, metallic=0.0, emission=None,
                  emission_strength=0.0, double_sided=False):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (base[0], base[1], base[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (emission[0], emission[1], emission[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.use_backface_culling = not double_sided
    return mat


def link_obj(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def mesh_object(name, verts, faces, mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    ob = bpy.data.objects.new(name, me)
    link_obj(ob)
    if mat is not None:
        me.materials.append(mat)
    return ob


def mesh_object_uv(name, verts, faces, uvs, mat=None):
    ob = mesh_object(name, verts, faces, mat)
    me = ob.data
    uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            uvl.data[li].uv = uvs[vi]
    me.update()
    return ob


def recalc_normals(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def apply_bevel(ob, width, segs=2, angle=30.0):
    """Bevel every edge whose dihedral angle exceeds `angle` degrees."""
    if width <= 0:
        return ob
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    edges = [e for e in bm.edges
             if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(angle)]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type='OFFSET',
                        segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def add_box(name, x0, x1, y0, y1, z0, z1, mat, bevel=0.0, segs=2, angle=30.0):
    if x0 > x1:
        x0, x1 = x1, x0
    if y0 > y1:
        y0, y1 = y1, y0
    if z0 > z1:
        z0, z1 = z1, z0
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    ob = mesh_object(name, v, f, mat)
    if bevel > 0:
        apply_bevel(ob, bevel, segs, angle)
    else:
        recalc_normals(ob)
    return ob


def add_frustum(name, bot, top, z0, z1, mat, bevel=0.0, segs=2):
    """bot/top = (x0, x1, y0, y1)."""
    bx0, bx1, by0, by1 = bot
    tx0, tx1, ty0, ty1 = top
    if z0 > z1:
        z0, z1 = z1, z0
        bx0, bx1, by0, by1, tx0, tx1, ty0, ty1 = tx0, tx1, ty0, ty1, bx0, bx1, by0, by1
    v = [(bx0, by0, z0), (bx1, by0, z0), (bx1, by1, z0), (bx0, by1, z0),
         (tx0, ty0, z1), (tx1, ty0, z1), (tx1, ty1, z1), (tx0, ty1, z1)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    ob = mesh_object(name, v, f, mat)
    if bevel > 0:
        apply_bevel(ob, bevel, segs, 30.0)
    else:
        recalc_normals(ob)
    return ob


def add_rect_loft(name, xs, y0_fn, y1_fn, zlo_fn, zhi_fn, mat, ny=1, nz=2):
    """Closed solid swept along X with a rectangular cross-section."""
    rings = []
    for x in xs:
        ya, yb = y0_fn(x), y1_fn(x)
        za, zb = zlo_fn(x), zhi_fn(x)
        pts = []
        for j in range(ny):
            pts.append((x, lerp(ya, yb, j / ny), za))
        for j in range(nz):
            pts.append((x, yb, lerp(za, zb, j / nz)))
        for j in range(ny):
            pts.append((x, lerp(yb, ya, j / ny), zb))
        for j in range(nz):
            pts.append((x, ya, lerp(zb, za, j / nz)))
        rings.append(pts)
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    for i in range(len(rings) - 1):
        a = i * n
        b = (i + 1) * n
        for j in range(n):
            j2 = (j + 1) % n
            faces.append((a + j, a + j2, b + j2, b + j))
    faces.append(tuple(range(n - 1, -1, -1)))
    last = (len(rings) - 1) * n
    faces.append(tuple(last + j for j in range(n)))
    ob = mesh_object(name, verts, faces, mat)
    recalc_normals(ob)
    return ob


def add_tube(name, points, radii, mat, sides=8, caps=True):
    """Sweep a round cross-section along a polyline (parallel-transport frames)."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    if isinstance(radii, (int, float)):
        radii = [radii] * n
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        tangents.append(t.normalized())
    t0 = tangents[0]
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    nrm = t0.cross(ref).normalized()
    frames = []
    for i in range(n):
        if i > 0:
            t_prev, t_cur = tangents[i - 1], tangents[i]
            axis = t_prev.cross(t_cur)
            if axis.length > 1e-8:
                q = Quaternion(axis.normalized(), t_prev.angle(t_cur))
                nrm = q @ nrm
            nrm = (nrm - tangents[i] * nrm.dot(tangents[i]))
            if nrm.length < 1e-8:
                nrm = tangents[i].cross(ref)
            nrm.normalize()
        b = tangents[i].cross(nrm).normalized()
        frames.append((nrm.copy(), b))
    verts = []
    faces = []
    for i in range(n):
        nn, bb = frames[i]
        r = radii[i]
        for k in range(sides):
            a = 2 * math.pi * k / sides
            verts.append(pts[i] + (nn * math.cos(a) + bb * math.sin(a)) * r)
    for i in range(n - 1):
        a = i * sides
        b = (i + 1) * sides
        for k in range(sides):
            k2 = (k + 1) % sides
            faces.append((a + k, a + k2, b + k2, b + k))
    if caps:
        c0 = len(verts)
        verts.append(pts[0])
        c1 = len(verts)
        verts.append(pts[-1])
        for k in range(sides):
            k2 = (k + 1) % sides
            faces.append((c0, k2, k))
            faces.append((c1, (n - 1) * sides + k, (n - 1) * sides + k2))
    ob = mesh_object(name, verts, faces, mat)
    recalc_normals(ob)
    return ob


def add_prism(name, n, r_bot, r_top, z0, z1, cx, cy, mat, rot=0.0, cap_bot=True, cap_top=True):
    """n-gon frustum around a vertical axis at (cx, cy)."""
    if z0 > z1:
        z0, z1 = z1, z0
        r_bot, r_top = r_top, r_bot
    verts = []
    for k in range(n):
        a = rot + 2 * math.pi * k / n
        verts.append((cx + r_bot * math.cos(a), cy + r_bot * math.sin(a), z0))
    for k in range(n):
        a = rot + 2 * math.pi * k / n
        verts.append((cx + r_top * math.cos(a), cy + r_top * math.sin(a), z1))
    faces = [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    if cap_bot:
        faces.append(tuple(range(n - 1, -1, -1)))
    if cap_top:
        faces.append(tuple(n + k for k in range(n)))
    ob = mesh_object(name, verts, faces, mat)
    recalc_normals(ob)
    return ob


def add_sphere(name, center, radii, mat, segs=16, rings=10):
    cx, cy, cz = center
    if isinstance(radii, (int, float)):
        radii = (radii, radii, radii)
    rx, ry, rz = radii
    verts = []
    faces = []
    # bottom pole, rings, top pole
    verts.append((cx, cy, cz - rz))
    for i in range(1, rings):
        phi = math.pi * i / rings
        z = -math.cos(phi)
        rr = math.sin(phi)
        for k in range(segs):
            a = 2 * math.pi * k / segs
            verts.append((cx + rx * rr * math.cos(a), cy + ry * rr * math.sin(a), cz + rz * z))
    verts.append((cx, cy, cz + rz))
    top = len(verts) - 1
    for k in range(segs):
        k2 = (k + 1) % segs
        faces.append((0, 1 + k, 1 + k2))
    for i in range(rings - 2):
        a = 1 + i * segs
        b = 1 + (i + 1) * segs
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((a + k, b + k, b + k2, a + k2))
    a = 1 + (rings - 2) * segs
    for k in range(segs):
        k2 = (k + 1) % segs
        faces.append((a + k, top, a + k2))
    ob = mesh_object(name, verts, faces, mat)
    recalc_normals(ob)
    return ob


def join_parts(obs, name):
    obs = [o for o in obs if o is not None]
    if not obs:
        return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def smooth_with_sharp(ob, angle_deg=38.0):
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    thr = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0.0) < thr
        else:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()
    me.update()


def box_uv(ob, scale=3.0):
    """World-scaled box projection: 1 UV unit == `scale` metres."""
    me = ob.data
    uvl = me.uv_layers.get("UVMap")
    if uvl is None:
        uvl = me.uv_layers.new(name="UVMap")
    me.update()
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            uvl.data[li].uv = (u / scale, v / scale)
    me.update()


def smart_uv(ob, angle_deg=66.0, margin=0.02):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=margin,
                             area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


# ----------------------------------------------------------------------------
# Cycles vertex-color AO bake
# ----------------------------------------------------------------------------
def bake_vertex_ao(objs, distance, samples=48, attr_name="Col"):
    """Bake ambient occlusion into a POINT-domain FLOAT_COLOR attribute per object."""
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.device = 'CPU'
    scn.cycles.samples = samples
    scn.cycles.use_denoising = False
    scn.cycles.max_bounces = 2
    scn.cycles.ao_bounces = 2
    if scn.world is None:
        scn.world = bpy.data.worlds.new("BakeWorld")
    scn.world.light_settings.distance = distance
    scn.render.bake.target = 'VERTEX_COLORS'
    scn.render.bake.use_clear = True
    scn.render.bake.margin = 0
    objs = [o for o in objs if o is not None]
    # every object must be visible while another one bakes (occluders)
    for ob in objs:
        ob.hide_render = False
        ob.hide_viewport = False
    t0 = time.time()
    for ob in objs:
        me = ob.data
        old = me.color_attributes.get(attr_name)
        if old is not None:
            me.color_attributes.remove(old)
        ca = me.color_attributes.new(attr_name, 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = ca
        me.color_attributes.render_color_index = me.color_attributes.find(attr_name)
        if not me.materials:
            me.materials.append(bpy.data.materials.new("BakeDummy"))
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO')
        ob.data.update()
    bpy.ops.object.select_all(action='DESELECT')
    log("  AO bake (%d objs, dist %.1f, %d spp) in %.1fs" % (len(objs), distance, samples, time.time() - t0))


def vertex_ao_values(ob, attr_name="Col"):
    ca = ob.data.color_attributes[attr_name]
    return [clamp(d.color[0]) for d in ca.data]


def ao_curve(ao):
    """Shape raw AO into a painterly multiplier in [0.28, 1.0]."""
    t = clamp((ao - 0.04) / 0.90)
    return 0.28 + 0.72 * (t ** 1.15)


def write_vertex_colors(ob, fn, attr_name="Col"):
    """fn(co, ao, index) -> (r, g, b); outputs linear FLOAT_COLOR (glTF COLOR_0)."""
    me = ob.data
    ca = me.color_attributes[attr_name]
    aos = [clamp(d.color[0]) for d in ca.data]
    for i, v in enumerate(me.vertices):
        r, g, b = fn(v.co, aos[i], i)
        ca.data[i].color = (clamp(r), clamp(g), clamp(b), 1.0)
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = me.color_attributes.find(attr_name)
    me.update()


def fill_flat_color(ob, col, attr_name="Col"):
    me = ob.data
    old = me.color_attributes.get(attr_name)
    if old is not None:
        me.color_attributes.remove(old)
    ca = me.color_attributes.new(attr_name, 'FLOAT_COLOR', 'POINT')
    for d in ca.data:
        d.color = (col[0], col[1], col[2], 1.0)
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = me.color_attributes.find(attr_name)


def export_glb(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
    )
    log("  exported %s (%.2f MB)" % (path, os.path.getsize(path) / 1e6))


# ============================================================================
# ASSET 1 - OASIS BRIDGE
# ============================================================================
BR_HALF_SPAN = 12.5
BR_HALF_W = 1.9          # deck width 3.8 m
BR_ARCH_HALF = 6.75      # clear arch span 13.5 m
BR_SPRING_Z = -1.6       # arch springing below water level
BR_CROWN = 2.85          # arch crown soffit
BR_DECK_CREST = 3.55     # paving crest
BR_PARAPET_CREST = 4.45  # parapet coping crest

# Arch circle: passes through (+-6.75, -1.6) and (0, 2.85)
_A = BR_ARCH_HALF
_H = BR_CROWN - BR_SPRING_Z
BR_R_IN = (_A * _A + _H * _H) / (2.0 * _H)        # 7.3437
BR_CY = BR_CROWN - BR_R_IN                        # -4.4937
BR_R_OUT = BR_R_IN + 0.36                         # extrados at crown = slab underside (3.21)
BR_TH_MAX = math.asin(_A / BR_R_IN)               # ~66.78 deg
BR_X_BASE = math.sqrt(BR_R_OUT ** 2 - (BR_SPRING_Z - BR_CY) ** 2)   # extrados meets springing (~7.10)


def br_deck_surf(x):
    """Paving surface height along the span."""
    return BR_DECK_CREST - 0.95 * (abs(x) / BR_HALF_SPAN) ** 1.9


def br_arch_extrados(x):
    if abs(x) >= BR_R_OUT:
        return None
    return BR_CY + math.sqrt(BR_R_OUT ** 2 - x * x)


def bridge_materials():
    return {
        'stone': make_material("Mat_Travertine", (0.80, 0.74, 0.62), roughness=0.88, metallic=0.0),
        'trim': make_material("Mat_TravertineTrim", (0.90, 0.85, 0.74), roughness=0.82, metallic=0.0),
        'iron': make_material("Mat_DarkBronze", (0.085, 0.072, 0.055), roughness=0.42, metallic=0.85),
        'glow': make_material("Mat_LanternGlow", (1.0, 0.72, 0.34), roughness=0.32,
                              emission=(1.0, 0.60, 0.22), emission_strength=4.0),
    }


# ---- 1a. Voussoir ring ------------------------------------------------------
def chip_vertex(ob, target, dist=0.07):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    v = min(bm.verts, key=lambda vv: (vv.co - Vector(target)).length)
    bmesh.ops.bevel(bm, geom=[v], offset=dist, offset_type='OFFSET',
                    segments=1, affect='VERTICES', clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def build_voussoirs(parts, mats):
    n = 27
    gap = 0.025
    r_mid = BR_R_IN + 0.18
    dth = 2.0 * BR_TH_MAX / n
    gap_th = gap / r_mid
    rng = random.Random(4242)
    # (voussoir index, theta-end 0/1, inner/outer, y side, chip size)
    chip_plan = {
        2: (1, 'outer', +1, 0.085),
        7: (0, 'inner', -1, 0.070),
        17: (1, 'inner', +1, 0.078),
        23: (0, 'outer', -1, 0.090),
    }
    for i in range(n):
        th0 = -BR_TH_MAX + i * dth + gap_th / 2.0
        th1 = -BR_TH_MAX + (i + 1) * dth - gap_th / 2.0
        r0, r1 = BR_R_IN, BR_R_OUT
        y0, y1 = -BR_HALF_W, BR_HALF_W
        keystone = (i == n // 2)
        if keystone:
            r1 = BR_R_OUT + 0.10
            y0, y1 = -1.95, 1.95
        corners = []
        for yy in (y0, y1):
            for th, rr in ((th0, r0), (th1, r0), (th1, r1), (th0, r1)):
                corners.append((rr * math.sin(th), yy, BR_CY + rr * math.cos(th)))
        v = corners
        f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        ob = mesh_object("Voussoir_%02d" % i, v, f, mats['stone'])
        recalc_normals(ob)
        if i in chip_plan:
            te, kind, ys, csz = chip_plan[i]
            th = th0 if te == 0 else th1
            rr = r0 if kind == 'inner' else r1
            target = (rr * math.sin(th), ys * BR_HALF_W, BR_CY + rr * math.cos(th))
            chip_vertex(ob, target, csz)
        apply_bevel(ob, 0.027 if keystone else 0.022, 2, 22.0)
        parts['stone'].append(ob)
        # Keystone gets a small carved lozenge crest on each face
        if keystone:
            for side in (-1, 1):
                yb = 1.945 * side
                yf = 1.995 * side
                zc = 3.10
                cv = [(-0.115, yb, zc), (0.115, yb, zc), (0.0, yb, zc - 0.16), (0.0, yb, zc + 0.16),
                      (0.0, yf, zc), (0.0, yb + 0.005 * side, zc)]
                cf = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4),
                      (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]
                cb = mesh_object("KeystoneCrest", cv, cf, mats['trim'])
                recalc_normals(cb)
                apply_bevel(cb, 0.008, 1, 30.0)
                parts['trim'].append(cb)


# ---- 1b. Spandrel walls / deck / parapets ----------------------------------
def build_spandrels(parts, mats):
    xs = set()
    x = -BR_HALF_SPAN
    while x <= BR_HALF_SPAN + 1e-6:
        xs.add(round(x, 4))
        x += 0.25
    for e in (-BR_X_BASE, -BR_ARCH_HALF, -3.375, 0.0, 3.375, BR_ARCH_HALF, BR_X_BASE):
        xs.add(round(e, 4))
    xs = sorted(xs)

    def low(xv):
        if abs(xv) < BR_X_BASE:
            return BR_CY + math.sqrt(max(0.0, BR_R_OUT ** 2 - xv * xv))
        return BR_SPRING_Z

    def high(xv):
        return br_deck_surf(xv) - 0.08

    for side in (1, -1):
        ya, yb = (1.62, 1.90) if side > 0 else (-1.90, -1.62)
        ob = add_rect_loft("Spandrel", xs, lambda xv: ya, lambda xv: yb, low, high,
                           mats['stone'], ny=1, nz=3)
        parts['stone'].append(ob)


def build_deck(parts, mats):
    xs = [round(-BR_HALF_SPAN + i * 0.25, 4) for i in range(int(2 * BR_HALF_SPAN / 0.25) + 1)]
    # deck slab: underside at surf-0.34, top at surf-0.035.  It is kept 0.20 m narrower than
    # the spandrel faces (Y = +-1.90) so the two never become coplanar; the spandrel walls
    # carry the visible outer face right up to the stringcourse.
    slab = add_rect_loft("DeckSlab", xs, lambda xv: -1.70, lambda xv: 1.70,
                         lambda xv: br_deck_surf(xv) - 0.34, lambda xv: br_deck_surf(xv) - 0.035,
                         mats['stone'], ny=2, nz=2)
    parts['stone'].append(slab)

    # recessed joint bed visible between flagstones
    xs2 = [round(-12.45 + i * 0.5, 4) for i in range(50)] + [12.45]
    bed = add_rect_loft("PavingBed", xs2, lambda xv: -1.615, lambda xv: 1.615,
                        lambda xv: br_deck_surf(xv) - 0.075, lambda xv: br_deck_surf(xv) - 0.035,
                        mats['trim'], ny=1, nz=1)
    parts['trim'].append(bed)

    # stepped stone walkway paving: running-bond flagstones with recessed joints
    n_rows = 24
    rowlen = (2 * BR_HALF_SPAN) / n_rows
    gap = 0.018
    even_cols = [-1.6, -0.8, 0.0, 0.8, 1.6]
    odd_cols = [-1.6, -1.2, -0.4, 0.4, 1.2, 1.6]
    for r in range(n_rows):
        xa = -BR_HALF_SPAN + r * rowlen + gap / 2.0
        xb = -BR_HALF_SPAN + (r + 1) * rowlen - gap / 2.0
        cols = even_cols if r % 2 == 0 else odd_cols
        for c in range(len(cols) - 1):
            ya = cols[c] + gap / 2.0
            yb = cols[c + 1] - gap / 2.0
            thick = 0.06
            z00 = br_deck_surf(xa) - thick
            z01 = br_deck_surf(xa)
            z10 = br_deck_surf(xb) - thick
            z11 = br_deck_surf(xb)
            v = [(xa, ya, z00), (xb, ya, z10), (xb, yb, z10), (xa, yb, z00),
                 (xa, ya, z01), (xb, ya, z11), (xb, yb, z11), (xa, yb, z01)]
            f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            tile = mesh_object("Flagstone_%02d_%d" % (r, c), v, f, mats['stone'])
            recalc_normals(tile)
            apply_bevel(tile, 0.013, 1, 35.0)
            parts['stone'].append(tile)

    # parapets, copings, stringcourses (both sides)
    for side in (1, -1):
        ypar_a, ypar_b = (1.62, 1.88) if side > 0 else (-1.88, -1.62)
        wall = add_rect_loft("Parapet", xs, lambda xv: ypar_a, lambda xv: ypar_b,
                             lambda xv: br_deck_surf(xv) + 0.22, lambda xv: br_deck_surf(xv) + 0.72,
                             mats['stone'], ny=1, nz=2)
        apply_bevel(wall, 0.014, 2, 40.0)
        parts['stone'].append(wall)

        ycop_a, ycop_b = (1.58, 1.92) if side > 0 else (-1.92, -1.58)
        cop = add_rect_loft("Coping", xs, lambda xv: ycop_a, lambda xv: ycop_b,
                            lambda xv: br_deck_surf(xv) + 0.72, lambda xv: br_deck_surf(xv) + 0.90,
                            mats['trim'], ny=1, nz=2)
        apply_bevel(cop, 0.024, 2, 40.0)
        parts['trim'].append(cop)

        ystr_a, ystr_b = (1.60, 2.00) if side > 0 else (-2.00, -1.60)
        stc = add_rect_loft("Stringcourse", xs, lambda xv: ystr_a, lambda xv: ystr_b,
                            lambda xv: br_deck_surf(xv) - 0.08, lambda xv: br_deck_surf(xv) + 0.22,
                            mats['trim'], ny=2, nz=1)
        apply_bevel(stc, 0.022, 2, 40.0)
        parts['trim'].append(stc)


# ---- 1c. Piers --------------------------------------------------------------
def add_panel_frame(prefix, x0, yface, side, z0, z1, half_w, mats, bar=0.05, out=0.03):
    """Raised rectangular frame on a pier's outer face (reads as recessed panel)."""
    yb = yface
    yf = yface + out

    def box(sx0, sx1, sz0, sz1, nm):
        ob = add_box(prefix + nm, sx0, sx1, side * yb, side * yf, sz0, sz1, mats['trim'])
        apply_bevel(ob, 0.008, 1, 35.0)
        return ob

    obs = [
        box(x0 - half_w, x0 - half_w + bar, z0 + bar, z1 - bar, "_FL"),
        box(x0 + half_w - bar, x0 + half_w, z0 + bar, z1 - bar, "_FR"),
        box(x0 - half_w + bar, x0 + half_w - bar, z0, z0 + bar, "_FB"),
        box(x0 - half_w + bar, x0 + half_w - bar, z1 - bar, z1, "_FT"),
    ]
    return obs


def add_lozenge(prefix, cx, cz, yface, side, half_w, half_h, depth, mats):
    yb = yface
    yf = yface + depth
    v = [(cx - half_w, side * yb, cz), (cx + half_w, side * yb, cz),
         (cx, side * yb, cz - half_h), (cx, side * yb, cz + half_h),
         (cx, side * yf, cz), (cx, side * yb, cz)]
    f = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4),
         (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]
    ob = mesh_object(prefix + "_Lozenge", v, f, mats['trim'])
    recalc_normals(ob)
    apply_bevel(ob, 0.008, 1, 25.0)
    return ob


def build_central_pier(x0, side, parts, mats):
    """Classical pier flanking the arch crown: chamfered plinth, panelled shaft, molded cornice."""
    stone, trim = mats['stone'], mats['trim']
    pre = "CPier_%s" % ("R" if x0 > 0 else "L") + ("_F" if side > 0 else "_B")
    z_surf = br_deck_surf(x0)
    z_neck = z_surf + 0.72
    z_top = z_neck + 0.09 + 0.13 + 0.07
    yc = side * 1.89

    # chamfered plinth base (sinks 1.6 m below waterline)
    parts['trim'].append(add_box(pre + "_Plinth", x0 - 0.46, x0 + 0.46, side * 1.66, side * 2.18,
                                 BR_SPRING_Z, 0.78, trim, bevel=0.032, segs=2))
    parts['trim'].append(add_frustum(pre + "_Chamfer",
                                     (x0 - 0.46, x0 + 0.46, side * 1.66, side * 2.18),
                                     (x0 - 0.36, x0 + 0.36, side * 1.70, side * 2.08),
                                     0.78, 0.90, trim, bevel=0.012, segs=1))
    # shaft
    parts['stone'].append(add_box(pre + "_Shaft", x0 - 0.36, x0 + 0.36, side * 1.70, side * 2.08,
                                  0.90, z_neck, stone, bevel=0.024, segs=2))
    # recessed relief panel
    pz0, pz1, phw = 1.08, 2.50, 0.235
    parts['trim'].extend(add_panel_frame(pre, x0, 2.08, side, pz0, pz1, phw, mats))
    parts['trim'].append(add_lozenge(pre, x0, (pz0 + pz1) * 0.5, 2.075, side, 0.10, 0.19, 0.06, mats))
    # necking, cornice, abacus
    parts['stone'].append(add_box(pre + "_Neck", x0 - 0.39, x0 + 0.39, side * 1.67, side * 2.11,
                                  z_neck, z_neck + 0.09, stone, bevel=0.018, segs=2))
    parts['trim'].append(add_box(pre + "_Cornice", x0 - 0.50, x0 + 0.50, side * 1.58, side * 2.22,
                                 z_neck + 0.09, z_neck + 0.22, trim, bevel=0.026, segs=2))
    parts['trim'].append(add_box(pre + "_Abacus", x0 - 0.46, x0 + 0.46, side * 1.60, side * 2.20,
                                 z_neck + 0.22, z_top, trim, bevel=0.022, segs=2))
    return z_top


def build_end_pier(x0, side, parts, mats):
    """End entrance plinth bollard with capped pyramid + sphere finial."""
    stone, trim = mats['stone'], mats['trim']
    pre = "EPier_%s" % ("R" if x0 > 0 else "L") + ("_F" if side > 0 else "_B")
    z_surf = br_deck_surf(x0)
    z_shaft_top = z_surf + 0.66
    parts['trim'].append(add_box(pre + "_Plinth", x0 - 0.52, x0 + 0.52, side * 1.64, side * 2.20,
                                 BR_SPRING_Z, 0.60, trim, bevel=0.034, segs=2))
    parts['trim'].append(add_frustum(pre + "_Chamfer",
                                     (x0 - 0.52, x0 + 0.52, side * 1.64, side * 2.20),
                                     (x0 - 0.42, x0 + 0.42, side * 1.68, side * 2.14),
                                     0.60, 0.74, trim, bevel=0.012, segs=1))
    parts['stone'].append(add_box(pre + "_Shaft", x0 - 0.42, x0 + 0.42, side * 1.68, side * 2.14,
                                  0.74, z_shaft_top, stone, bevel=0.026, segs=2))
    pz0, pz1, phw = 1.02, 2.36, 0.275
    parts['trim'].extend(add_panel_frame(pre, x0, 2.14, side, pz0, pz1, phw, mats))
    parts['trim'].append(add_lozenge(pre, x0, (pz0 + pz1) * 0.5, 2.135, side, 0.11, 0.20, 0.06, mats))
    z = z_shaft_top
    parts['stone'].append(add_box(pre + "_Neck", x0 - 0.46, x0 + 0.46, side * 1.65, side * 2.17,
                                  z, z + 0.09, stone, bevel=0.018, segs=2))
    parts['trim'].append(add_box(pre + "_Cornice", x0 - 0.54, x0 + 0.54, side * 1.59, side * 2.23,
                                 z + 0.09, z + 0.21, trim, bevel=0.026, segs=2))
    parts['trim'].append(add_box(pre + "_Abacus", x0 - 0.50, x0 + 0.50, side * 1.62, side * 2.20,
                                 z + 0.21, z + 0.28, trim, bevel=0.022, segs=2))
    zt = z + 0.28
    parts['trim'].append(add_frustum(pre + "_Pyramid",
                                     (x0 - 0.37, x0 + 0.37, side * 1.75, side * 2.07),
                                     (x0 - 0.12, x0 + 0.12, side * 1.85, side * 1.97),
                                     zt, zt + 0.15, trim, bevel=0.014, segs=1))
    parts['trim'].append(add_sphere(pre + "_Finial", (x0, yc := side * 1.91, zt + 0.15 + 0.085),
                                    (0.135, 0.135, 0.135), trim, segs=18, rings=10))
    return zt + 0.15 + 0.22


# ---- 1d. Gooseneck lanterns -------------------------------------------------
def build_lantern(x0, side, z0, parts, mats, idx=0):
    """Wrought-iron gooseneck post rising 2.5 m above the pier cap + hanging hex lantern."""
    iron, glow = mats['iron'], mats['glow']
    y0 = side * 1.72
    d = -1.0 if x0 > 0 else 1.0      # scroll curves inward toward the crown
    pre = "Lantern%d" % idx

    def iron_box(nm, hw, zlo, zhi, bevel=0.012):
        ob = add_box(pre + nm, x0 - hw, x0 + hw, y0 - hw, y0 + hw, zlo, zhi, iron, bevel=bevel, segs=1)
        parts['iron'].append(ob)

    def iron_prism(nm, n, r0, r1, zlo, zhi, rot=0.0, cx=x0, cy=y0):
        ob = add_prism(pre + nm, n, r0, r1, zlo, zhi, cx, cy, iron, rot=rot)
        parts['iron'].append(ob)

    # molded base plates
    iron_box("_BaseA", 0.105, z0, z0 + 0.040)
    iron_box("_BaseB", 0.080, z0 + 0.040, z0 + 0.075)
    iron_prism("_BaseCollar", 12, 0.068, 0.052, z0 + 0.075, z0 + 0.155)

    # tapered stanchion (straight up to the gooseneck arc start at z0 + 2.16)
    c_z = z0 + 2.16
    r_arc = 0.38
    post = add_tube(pre + "_Post", [(x0, y0, z0 + 0.14), (x0, y0, z0 + 1.10), (x0, y0, z0 + 2.18)],
                    [0.040, 0.034, 0.027], iron, sides=10)
    parts['iron'].append(post)
    for kz in (0.62, 1.42, 2.02):
        iron_prism("_Knop", 12, 0.056, 0.056, z0 + kz, z0 + kz + 0.035)
        iron_prism("_KnopCap", 12, 0.046, 0.060, z0 + kz - 0.028, z0 + kz)
        iron_prism("_KnopCap2", 12, 0.060, 0.046, z0 + kz + 0.035, z0 + kz + 0.062)

    # main crook arc (vertical tangent at the post, sweeps inward over the top)
    arc_pts = []
    arc_r = []
    n_arc = 30
    for k in range(n_arc + 1):
        t = k / n_arc
        a = t * math.pi * 1.08
        u = r_arc - r_arc * math.cos(a)
        zz = r_arc * math.sin(a)
        arc_pts.append((x0 + d * u, y0, c_z + zz))
        arc_r.append(lerp(0.027, 0.021, t))
    parts['iron'].append(add_tube(pre + "_Crook", arc_pts, arc_r, iron, sides=8))

    # scroll tip spiralling inside the crook
    sp_pts = []
    sp_r = []
    n_sp = 40
    turns = 1.45
    for k in range(n_sp + 1):
        s = k / n_sp
        th = -0.735 + s * turns * 2.0 * math.pi
        rr = 0.20 * (1.0 - 0.84 * s)
        u = 0.60 + rr * math.cos(th)
        zz = 2.20 + rr * math.sin(th)
        sp_pts.append((x0 + d * u, y0, z0 + zz))
        sp_r.append(lerp(0.021, 0.010, s))
    parts['iron'].append(add_tube(pre + "_Scroll", sp_pts, sp_r, iron, sides=8))

    # hang point on the arc
    a_h = 0.56 * math.pi * 1.08
    u_h = r_arc - r_arc * math.cos(a_h)
    z_h = r_arc * math.sin(a_h)
    x_h = x0 + d * u_h
    z_hang = 2.16 + z_h                       # arc height above the pier cap (c_z = z0 + 2.16)
    parts['iron'].append(add_sphere(pre + "_HookBoss", (x_h, y0, z0 + z_hang), (0.034, 0.034, 0.034), iron,
                                    segs=10, rings=6))
    z_l = z_hang - 0.16                       # lantern reference top above the pier cap
    parts['iron'].append(add_tube(pre + "_HangRod",
                                  [(x_h, y0, z0 + z_hang), (x_h, y0, z0 + z_hang - 0.07), (x_h, y0, z0 + z_l + 0.01)],
                                  [0.010, 0.011, 0.014], iron, sides=8))

    # ---- hanging hexagonal lantern ----
    zt = z0 + z_l                      # lantern reference top
    rot_h = math.pi / 6.0              # flat faces face the cardinal directions
    H = 0.46                           # glass body height

    iron_prism("_LFinialRing", 10, 0.042, 0.042, zt - 0.028, zt + 0.012, cx=x_h, cy=y0)
    iron_prism("_LTopCollar", 8, 0.050, 0.040, zt - 0.06, zt - 0.025, cx=x_h, cy=y0)
    # flared hexagonal roof + eaves flange
    roof = add_prism(pre + "_LRoof", 6, 0.196, 0.068, zt - 0.168, zt - 0.055, x_h, y0, iron, rot=rot_h)
    parts['iron'].append(roof)
    flange = add_prism(pre + "_LFlange", 6, 0.205, 0.205, zt - 0.190, zt - 0.162, x_h, y0, iron, rot=rot_h)
    parts['iron'].append(flange)

    z_gt = zt - 0.185
    z_gb = zt - 0.185 - H
    glass = add_prism(pre + "_LGlass", 6, 0.120, 0.152, z_gb, z_gt, x_h, y0, glow, rot=rot_h)
    parts['glow'].append(glass)

    # six bronze corner bars
    for k in range(6):
        a = rot_h + 2.0 * math.pi * k / 6.0
        ct, st = math.cos(a), math.sin(a)
        p_top = (x_h + 0.158 * ct, y0 + 0.158 * st, z_gt + 0.012)
        p_bot = (x_h + 0.128 * ct, y0 + 0.128 * st, z_gb - 0.012)
        parts['iron'].append(add_tube(pre + "_LBar%d" % k, [p_top, p_bot], [0.012, 0.012], iron, sides=6))

    # bottom rim, tray, finial drop
    parts['iron'].append(add_prism(pre + "_LRimB", 6, 0.155, 0.153, z_gb - 0.042, z_gb, x_h, y0, iron, rot=rot_h))
    parts['iron'].append(add_prism(pre + "_LTray", 6, 0.058, 0.152, z_gb - 0.105, z_gb - 0.042, x_h, y0, iron, rot=rot_h))
    parts['iron'].append(add_sphere(pre + "_LFinial", (x_h, y0, z_gb - 0.135), (0.040, 0.040, 0.048), iron,
                                    segs=10, rings=6))
    parts['iron'].append(add_prism(pre + "_LDrop", 8, 0.0, 0.028, z_gb - 0.225, z_gb - 0.165, x_h, y0, iron))

    # inner flame core (glowing teardrop)
    fz = (z_gt + z_gb) * 0.5 + 0.005
    parts['glow'].append(add_sphere(pre + "_Flame", (x_h, y0, fz), (0.045, 0.045, 0.105), glow, segs=12, rings=8))
    parts['glow'].append(add_sphere(pre + "_FlameTip", (x_h, y0, fz + 0.085), (0.026, 0.026, 0.060), glow,
                                    segs=10, rings=6))


def build_bridge():
    reset_scene()
    mats = bridge_materials()
    parts = {'stone': [], 'trim': [], 'iron': [], 'glow': []}

    log("bridge: voussoirs / spandrels / deck")
    build_voussoirs(parts, mats)
    build_spandrels(parts, mats)
    build_deck(parts, mats)

    log("bridge: piers / lanterns")
    cap_z = {}
    for x0 in (6.2, -6.2):
        for side in (1, -1):
            cap_z[(x0, side)] = build_central_pier(x0, side, parts, mats)
    for x0 in (12.2, -12.2):
        for side in (1, -1):
            build_end_pier(x0, side, parts, mats)
    idx = 0
    for px in (6.2, -6.2):
        for side in (1, -1):
            build_lantern(6.0 if px > 0 else -6.0, side, cap_z[(px, side)], parts, mats, idx)
            idx += 1

    log("bridge: joining")
    stone = join_parts(parts['stone'], "Bridge_Stone")
    trim = join_parts(parts['trim'], "Bridge_Trim")
    iron = join_parts(parts['iron'], "Bridge_Ironwork")
    glow = join_parts(parts['glow'], "Bridge_LanternGlow")

    box_uv(stone, 3.0)
    box_uv(trim, 3.0)
    box_uv(iron, 1.0)
    box_uv(glow, 0.6)

    smooth_with_sharp(stone, 36.0)
    smooth_with_sharp(trim, 36.0)
    smooth_with_sharp(iron, 52.0)
    smooth_with_sharp(glow, 52.0)

    if not NO_AO:
        log("bridge: Cycles vertex AO bake")
        bake_vertex_ao([stone, trim, iron], distance=3.0, samples=56)
    else:
        for ob in (stone, trim, iron):
            fill_flat_color(ob, (1.0, 1.0, 1.0))

    def col_ao(col):
        return lambda co, ao, i: (col[0] * ao_curve(ao), col[1] * ao_curve(ao), col[2] * ao_curve(ao))

    write_vertex_colors(stone, col_ao((1.0, 1.0, 1.0)))
    write_vertex_colors(trim, col_ao((1.0, 1.0, 1.0)))
    write_vertex_colors(iron, col_ao((1.0, 1.0, 1.0)))
    fill_flat_color(glow, (1.0, 1.0, 1.0))

    objs = [stone, trim, iron, glow]
    out_path = os.path.join(OUT_DIR, "oasis_bridge.glb")
    export_glb(out_path, objs)
    log("bridge: stats", ", ".join("%s %d tris / %d verts" % (
        o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), len(o.data.vertices)) for o in objs))

    if not NO_RENDER:
        preview_bridge(objs, mats)


# ============================================================================
# ASSETS 2 & 3 - UMBRELLA DESERT TREES (v3)
#   * Bark : overlapping tapered limb tubes -> Voxel Remesh (seamless welds) ->
#            fluted ridge relief along every limb -> Decimate to budget ->
#            limb-following cylindrical UVs (+ fine twig tubes).
#   * Crown: ZERO solid blobs.  Each tree is a stack of flat terraced leaf
#            shelves built purely from overlapping compound-leaf frond rosettes
#            (3 leaflet pairs + terminal leaflet, slightly cupped, crisp notched
#            silhouette).  Normals blended 70% toward the shelf-outward radial
#            so the cel shader paints clean sunlit tiers / cool undersides.
# ============================================================================
TREE_COOL = (0.30, 0.54, 0.50)    # shaded inner / underside canopy: deep jade-teal
TREE_WARM = (1.00, 0.95, 0.55)    # sunlit terrace tops: chartreuse-gold
BARK_TEX = os.path.join(PROJECT_ROOT, "assets", "textures", "tex_bark_fluted.png")
FOLIAGE_TEX = os.path.join(PROJECT_ROOT, "assets", "textures", "tex_foliage_canopy.png")


def tree_materials():
    return {
        'bark': make_material("Mat_Bark", (0.55, 0.42, 0.30), roughness=0.92, metallic=0.0),
        'foliage': make_material("Mat_Foliage", (0.82, 0.85, 0.58), roughness=0.86, metallic=0.0,
                                 double_sided=True),
    }


def catmull_chain(ctrl, n_out):
    """Resample [(Vector, radius), ...] control points into n_out smooth samples."""
    P = [c[0] for c in ctrl]
    R = [c[1] for c in ctrl]
    m = len(P)
    out = []
    for k in range(n_out):
        t = k / (n_out - 1) * (m - 1)
        i = min(int(t), m - 2)
        u = t - i
        p0 = P[max(i - 1, 0)]
        p1 = P[i]
        p2 = P[i + 1]
        p3 = P[min(i + 2, m - 1)]
        pos = 0.5 * ((2.0 * p1) + (-p0 + p2) * u + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * (u * u)
                     + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * (u * u * u))
        out.append((pos, max(0.006, lerp(R[i], R[i + 1], u))))
    return out


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


# ----------------------------------------------------------------------------
# Tree specifications: skeleton (trunk / roots / boughs / secondaries / twigs)
# plus terraced leaf shelves (flat sub-crowns with sky gaps between levels).
# ----------------------------------------------------------------------------
def _shelf(name, c, r, rot, bough, nsec=2, ntwig=2):
    return dict(name=name, c=Vector(c), r=r, rot=rot, bough=bough, nsec=nsec, ntwig=ntwig)


def _tree_a_spec(rng):
    """Wide classic umbrella acacia: ~14.5 m span, ~10 m tall, graceful lean toward +X."""
    spec = {'key': 'a', 'seed': 11}
    hub = Vector((0.78, 0.0, 4.72))
    spec['trunk'] = [((0.00, 0.00, 0.05), 0.74), ((0.06, 0.02, 0.78), 0.62), ((0.14, -0.02, 1.60), 0.52),
                     ((0.28, 0.03, 2.40), 0.46), ((0.46, -0.04, 3.20), 0.41), ((0.64, 0.02, 4.00), 0.38),
                     ((0.78, 0.00, 4.72), 0.36)]
    spec['trunk_n'] = 11
    spec['roots'] = [dict(az=az, r=0.42, reach=2.85, bend=0.46) for az in (16, 76, 138, 198, 258, 318)]
    spec['root_levels'] = (0.62, 1.15, 1.72)
    chains, shelves = [], []

    # --- terraced shelves: 1 top crown / 3 upper / 5 lower outer / 2 drooping skirt
    top = Vector((0.98, 0.05, 8.80))
    shelves.append(_shelf('top', top, (2.20, 2.10, 0.60), 20.0, 'crown_top', nsec=2, ntwig=3))
    chains.append(dict(name='crown_top', parent='trunk', attach=-1, to=top - Vector((0.05, 0.0, 0.44)),
                       r0=0.36, r1=0.10, bulge=0.36, gnarl=0.16, amp=0.75))

    def ring(prefix, azs, R, z, r, tlevel_hint=None, **kw):
        out = []
        for i, az in enumerate(azs):
            a = math.radians(az)
            c = Vector((hub.x + math.cos(a) * R, hub.y + math.sin(a) * R, z))
            out.append((i, az, c))
        return out

    mid = ring('b_mid', [25, 145, 265], 2.92, 7.56, (1.90, 1.80, 0.55))
    for i, az, c in mid:
        nm = 'b_mid%d' % i
        shelves.append(_shelf('mid%d' % i, c, (1.90, 1.80, 0.55), az, nm, nsec=2, ntwig=2))
        chains.append(dict(name=nm, parent='trunk', attach=[-1, -2, -2][i], to=c - Vector((0, 0, 0.26)),
                           r0=0.30, r1=0.07, bulge=0.46, gnarl=0.30, amp=0.8))
    outer = ring('b_out', [0, 85, 160, 220, 300], 4.10, 6.74, (1.78, 1.68, 0.52))
    for i, az, c in outer:
        nm = 'b_out%d' % i
        shelves.append(_shelf('out%d' % i, c, (1.78, 1.68, 0.52), az, nm, nsec=3, ntwig=3))
        chains.append(dict(name=nm, parent='trunk', attach=[-1, -2, -2, -3, -3][i], to=c - Vector((0, 0, 0.25)),
                           r0=0.28, r1=0.058, bulge=0.62, gnarl=0.42, amp=0.8))
    skirt = ring('b_skirt', [120, 250], 4.78, 6.06, (1.32, 1.26, 0.46))
    for i, az, c in skirt:
        nm = 'b_skirt%d' % i
        shelves.append(_shelf('skirt%d' % i, c, (1.32, 1.26, 0.46), az, nm, nsec=2, ntwig=2))
        chains.append(dict(name=nm, parent='trunk', attach=[-2, -3][i], to=c - Vector((0, 0, 0.14)),
                           r0=0.16, r1=0.04, bulge=0.30, gnarl=0.30, amp=0.8))

    spec['chains'] = chains
    spec['shelves'] = shelves
    spec['frond_total'] = 680
    return spec


def _tree_b_spec(rng):
    """Taller sculptural leaning twin-tier acacia: ~14.5 m span, ~12 m tall, double-forked trunk."""
    spec = {'key': 'b', 'seed': 23}
    spec['trunk'] = [((0.00, 0.00, 0.05), 0.80), ((-0.05, 0.03, 0.86), 0.68), ((-0.18, 0.00, 1.76), 0.58),
                     ((-0.36, -0.03, 2.66), 0.50), ((-0.52, 0.02, 3.46), 0.45), ((-0.64, 0.00, 4.06), 0.43)]
    spec['trunk_n'] = 10
    spec['roots'] = [dict(az=az, r=0.46, reach=2.95, bend=0.48) for az in (8, 70, 130, 192, 252, 312)]
    spec['root_levels'] = (0.66, 1.20, 1.78)
    chains, shelves = [], []
    HL = Vector((-2.05, 0.42, 6.52))
    HR = Vector((-0.05, -0.32, 7.40))
    chains.append(dict(name='leaderL', parent='trunk', attach=-1, to=HL, r0=0.36, r1=0.24, bulge=0.16, gnarl=0.16, amp=0.85))
    chains.append(dict(name='leaderR', parent='trunk', attach=-1, to=HR, r0=0.36, r1=0.25, bulge=0.20, gnarl=0.14, amp=0.85))

    def tier(prefix, hub, top_c, top_r, up_azs, up_R, up_z, up_r, lo_azs, lo_R, lo_z, lo_r):
        shelves.append(_shelf(prefix + '_top', top_c, top_r, 20.0 if prefix == 'L' else 8.0, 'crown_' + prefix, nsec=2, ntwig=3))
        chains.append(dict(name='crown_' + prefix, parent='leader' + prefix, attach=-1,
                           to=top_c - Vector((0.05, 0.0, 0.46)), r0=0.30, r1=0.10, bulge=0.34, gnarl=0.18, amp=0.8))
        for i, az in enumerate(up_azs):
            a = math.radians(az)
            c = Vector((hub.x + math.cos(a) * up_R, hub.y + math.sin(a) * up_R, up_z))
            nm = 'b%s_up%d' % (prefix, i)
            shelves.append(_shelf('%s_up%d' % (prefix, i), c, up_r, az, nm, nsec=2, ntwig=2))
            chains.append(dict(name=nm, parent='leader' + prefix, attach=[-1, -2, -2][i], to=c - Vector((0, 0, 0.25)),
                               r0=0.27, r1=0.065, bulge=0.44, gnarl=0.30, amp=0.8))
        for i, az in enumerate(lo_azs):
            a = math.radians(az)
            c = Vector((hub.x + math.cos(a) * lo_R, hub.y + math.sin(a) * lo_R, lo_z))
            nm = 'b%s_lo%d' % (prefix, i)
            shelves.append(_shelf('%s_lo%d' % (prefix, i), c, lo_r, az, nm, nsec=3, ntwig=3))
            chains.append(dict(name=nm, parent='leader' + prefix, attach=[-2, -2, -3][i], to=c - Vector((0, 0, 0.24)),
                               r0=0.22, r1=0.052, bulge=0.48, gnarl=0.34, amp=0.8))

    tier('L', HL, Vector((-2.28, 0.46, 9.46)), (2.40, 2.28, 0.62),
         [160, 240, 95], 2.78, 8.70, (1.92, 1.82, 0.56),
         [185, 250, 118], 3.26, 7.98, (1.72, 1.62, 0.52))
    tier('R', HR, Vector((0.26, -0.10, 10.98)), (2.46, 2.34, 0.64),
         [25, 300, 80], 2.86, 10.16, (1.96, 1.86, 0.56),
         [8, 318, 62], 3.52, 9.44, (1.78, 1.66, 0.52))
    spec['chains'] = chains
    spec['shelves'] = shelves
    spec['frond_total'] = 700
    return spec


def _finalize_spec(spec, rng):
    """Derive secondary branches + fine twigs that fan out under every shelf; assign tier levels."""
    zs = [s['c'].z for s in spec['shelves']]
    zmin, zmax = min(zs), max(zs)
    for s in spec['shelves']:
        s['tlevel'] = clamp((s['c'].z - zmin) / max(1e-6, zmax - zmin), 0.04, 1.0)
    secondaries, twigs = [], []
    for s in spec['shelves']:
        C = s['c']
        rx, ry, rz = s['r']
        a = math.radians(s['rot'])
        radial = Vector((math.cos(a), math.sin(a), 0.0))
        tang = Vector((-math.sin(a), math.cos(a), 0.0))
        for k in range(s.get('nsec', 2)):
            t = 0.56 + 0.11 * k
            if k == 2:
                off = radial * (rx * 0.55) + tang * (rx * 0.22)
            else:
                off = tang * ((1.0 if k == 0 else -1.0) * rx * 0.58) - radial * (rx * 0.10)
            to = C + off + Vector((0.0, 0.0, -0.08 + 0.03 * k))
            secondaries.append(dict(parent=s['bough'], t=t, to=to, bside=(1 if k == 0 else -1),
                                    bow=0.26, up=0.26, r0=0.10))
        for k in range(s.get('ntwig', 2)):
            ang = 0.95 + k * 2.25
            ca2, sa2 = math.cos(ang), math.sin(ang)
            off = radial * (ca2 * rx * 0.62) + tang * (sa2 * ry * 0.62)
            to = C + off + Vector((0.0, 0.0, -0.29 + 0.04 * math.sin(k * 1.7)))
            twigs.append(dict(parent=s['bough'], t=0.84 + 0.05 * (k % 3), to=to,
                              bside=(1 if k % 2 == 0 else -1), bow=0.10, up=0.05, r0=0.05, r1=0.013))
    spec['secondaries'] = secondaries
    spec['twigs'] = twigs
    return spec


# ----------------------------------------------------------------------------
# Bark: limb tubes -> voxel remesh -> fluted relief -> decimate -> limb UVs
# ----------------------------------------------------------------------------
RELIEF = {
    'trunk': (7.0, 0.040), 'root': (6.0, 0.036), 'leader': (6.0, 0.032),
    'bough': (5.0, 0.024), 'secondary': (4.0, 0.013), 'twig': (3.0, 0.0),
}


def limb_frames(samples):
    pts = [p for p, _ in samples]
    n = len(pts)
    tans = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        tans.append(t.normalized())
    t0 = tans[0]
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    nrm = t0.cross(ref).normalized()
    frames = []
    arc = 0.0
    for i in range(n):
        if i > 0:
            tp, tc = tans[i - 1], tans[i]
            ax = tp.cross(tc)
            if ax.length > 1e-8:
                nrm = Quaternion(ax.normalized(), tp.angle(tc)) @ nrm
            nrm = nrm - tans[i] * nrm.dot(tans[i])
            if nrm.length < 1e-8:
                nrm = tans[i].cross(ref)
            nrm.normalize()
            arc += (pts[i] - pts[i - 1]).length
        b = tans[i].cross(nrm).normalized()
        frames.append(dict(p=pts[i], r=samples[i][1], T=tans[i], N=nrm.copy(), B=b, s=arc))
    return frames


def tube_from_frames(name, frames, sides, mat):
    verts = []
    faces = []
    n = len(frames)
    for f in frames:
        for k in range(sides):
            a = 2.0 * math.pi * k / sides
            verts.append(f['p'] + (f['N'] * math.cos(a) + f['B'] * math.sin(a)) * f['r'])
    for i in range(n - 1):
        a = i * sides
        b = (i + 1) * sides
        for k in range(sides):
            k2 = (k + 1) % sides
            faces.append((a + k, a + k2, b + k2, b + k))
    c0 = len(verts)
    verts.append(frames[0]['p'])
    for k in range(sides):
        faces.append((c0, (k + 1) % sides, k))
    c1 = len(verts)
    verts.append(frames[-1]['p'])
    a = (n - 1) * sides
    for k in range(sides):
        faces.append((c1, a + k, a + (k + 1) % sides))
    ob = mesh_object(name, verts, faces, mat)
    recalc_normals(ob)
    return ob


def build_tree_limbs(spec, rng):
    """Create every limb as a smooth tapered tube.  Returns (limbs, twig_limbs)."""
    limbs, twig_limbs = [], []
    chains = {}

    def add(name, kind, samples, sides, remesh, amp):
        L = dict(name=name, kind=kind, samples=samples, frames=limb_frames(samples), sides=sides,
                 remesh=remesh, amp=amp)
        (limbs if remesh else twig_limbs).append(L)
        if remesh:
            chains[name] = L
        return L

    trunk_samples = catmull_chain([(Vector(p), r) for p, r in spec['trunk']], spec.get('trunk_n', 10))
    add('trunk', 'trunk', trunk_samples, 14, True, 1.0)

    def chain_at(cname, t):
        f = chains[cname]['frames']
        u = clamp(t) * (len(f) - 1)
        i = min(int(u), len(f) - 2)
        w = u - i
        a, b = f[i], f[i + 1]
        return a['p'].lerp(b['p'], w), lerp(a['r'], b['r'], w), a['T'].lerp(b['T'], w).normalized()

    def trunk_at(zq):
        pts = [s[0] for s in trunk_samples]
        for p0, p1 in zip(pts, pts[1:]):
            if p0.z <= zq <= p1.z:
                u = (zq - p0.z) / max(1e-6, p1.z - p0.z)
                return p0.lerp(p1, u)
        return pts[-1] if zq > pts[-1].z else pts[0]

    # --- buttress roots: start on the trunk axis inside the wood, flare out, dive below grade
    for k, rs in enumerate(spec['roots']):
        az = math.radians(rs['az'] + rng.uniform(-5, 5))
        dirv = Vector((math.cos(az), math.sin(az), 0.0))
        perp = Vector((-dirv.y, dirv.x, 0.0))
        level = rs.get('level', k % 3)
        z_a = spec.get('root_levels', (0.62, 1.15, 1.70))[level]
        axis_p = trunk_at(z_a)
        r0 = rs['r'] * (1.0 - 0.10 * level)
        reach = rs.get('reach', 2.8) * rng.uniform(0.94, 1.07)
        bend = rs.get('bend', 0.42) * (1.0 if k % 2 == 0 else -1.0)
        rad_f = [-0.10, 0.06, 0.24, 0.48, 0.74, 0.96, 1.10]
        zs = [z_a + 0.16, z_a + 0.02, z_a - 0.22, lerp(z_a, 0.30, 0.70), 0.30, -0.30, -0.88]
        r_f = [0.86, 1.00, 0.97, 0.84, 0.67, 0.44, 0.20]
        bt = [0.0, 0.04, 0.14, 0.34, 0.60, 0.90, 1.12]
        ctrl = []
        for j in range(len(rad_f)):
            p = Vector((axis_p.x + dirv.x * (rad_f[j] * reach) + perp.x * bend * bt[j],
                        axis_p.y + dirv.y * (rad_f[j] * reach) + perp.y * bend * bt[j], zs[j]))
            ctrl.append((p, max(0.06, r0 * r_f[j])))
        add('root%d' % k, 'root', catmull_chain(ctrl, 13), 10, True, 1.2)

    # --- fork leaders, primary boughs and crown leaders
    for ch in spec['chains']:
        parent = ch.get('parent', 'trunk')
        pf = chains[parent]['frames']
        ai = ch.get('attach', -1)
        if ai < 0:
            ai = len(pf) + ai
        ai = max(0, min(len(pf) - 1, ai))
        H, rH = pf[ai]['p'], pf[ai]['r']
        T = Vector(ch['to'])
        r1 = ch['r1']
        r0 = min(ch.get('r0', rH * 0.80), rH * 0.94)
        v = T - H
        perp = Vector((-v.y, v.x, 0.0))
        if perp.length > 1e-6:
            perp.normalize()
        bulge = ch.get('bulge', 0.35)
        gnarl = ch.get('gnarl', 0.25)
        ts = [0.0, 0.24, 0.52, 0.78, 1.0]
        zb = [0.0, bulge, bulge * 1.05, bulge * 0.55, 0.0]
        gl = [0.0, gnarl * 0.9, gnarl * 0.5, -gnarl * 0.35, 0.0]
        rr = [rH, r0, lerp(r0, r1, 0.36), lerp(r0, r1, 0.68), r1]
        ctrl = []
        for j in range(5):
            base = H + v * ts[j]
            ctrl.append((Vector((base.x + perp.x * gl[j], base.y + perp.y * gl[j], base.z + zb[j])),
                         max(0.035, rr[j])))
        add(ch['name'], ch.get('kind', 'bough'), catmull_chain(ctrl, 9), ch.get('sides', 10), True,
            ch.get('amp', 0.8))

    # --- secondary branches (part of the welded bark) and fine outer twigs (separate tubes)
    def add_branch(sd, default_r1, cap_r0, n_new, remesh, sides, kind, amp):
        ap, ar, aT = chain_at(sd['parent'], sd.get('t', 0.6))
        T = Vector(sd['to'])
        r1 = sd.get('r1', default_r1)
        r0 = min(sd.get('r0', cap_r0), ar * 0.82)
        v = T - ap
        perp = Vector((-v.y, v.x, 0.0))
        if perp.length > 1e-6:
            perp.normalize()
        bs = sd.get('bside', 1)
        bow = sd.get('bow', 0.24)
        up = sd.get('up', 0.24)
        ctrl = [
            (ap - aT * (ar * 0.45), max(0.02, ar * 0.96)),
            (ap + v * 0.24 + perp * (bow * 0.55 * bs) + Vector((0, 0, up * 0.55)), r0),
            (ap + v * 0.62 + perp * (-bow * 0.38 * bs) + Vector((0, 0, up * 1.02)), lerp(r0, r1, 0.60)),
            (T, r1),
        ]
        add(sd['name'], kind, catmull_chain(ctrl, n_new + 1), sides, remesh, amp)

    for i, sd in enumerate(spec['secondaries']):
        sd['name'] = 'sec%02d' % i
        add_branch(sd, 0.052, 0.105, 6, True, 8, 'secondary', 0.7)
    keep = spec.get('twig_keep', 1)
    twig_nnew = 3 if spec.get('lod', 0) == 0 else 2
    for i, sd in enumerate(spec['twigs']):
        if i % keep != 0:
            continue
        sd['name'] = 'twig%02d' % i
        add_branch(sd, 0.012, 0.05, twig_nnew, False, 4, 'twig', 0.0)
    return limbs, twig_limbs


class LimbIndex:
    """Fast nearest-limb lookup (KD-tree over limb sample points + exact segment projection)."""

    def __init__(self, limbs):
        from mathutils import kdtree
        self.limbs = limbs
        self.pts = []
        for li, L in enumerate(limbs):
            for f in L['frames']:
                self.pts.append((f['p'], li))
        kd = kdtree.KDTree(len(self.pts))
        for i, (co, li) in enumerate(self.pts):
            kd.insert(co, i)
        kd.balance()
        self.kd = kd
        self.limb_segs = []
        self.limb_w = []
        wtab = {'trunk': 1.8, 'leader': 1.55, 'bough': 1.35, 'root': 1.0, 'secondary': 0.9, 'twig': 0.8}
        for L in limbs:
            fr = L['frames']
            self.limb_segs.append([(fr[i]['p'], fr[i + 1]['p'], i) for i in range(len(fr) - 1)])
            self.limb_w.append(wtab.get(L['kind'], 1.0))

    def locate(self, p):
        cands = set(self.pts[idx][1] for (co, idx, dist) in self.kd.find_n(p, 10))
        best = None
        bscore = 1e18
        bd2 = 1e18
        for li in cands:
            for a, b, i in self.limb_segs[li]:
                ab = b - a
                L2 = ab.length_squared
                t = 0.0 if L2 < 1e-12 else clamp((p - a).dot(ab) / L2)
                c = a + ab * t
                d2 = (p - c).length_squared
                score = d2 / (self.limb_w[li] ** 2)
                if score < bscore - 1e-9 or (abs(score - bscore) <= 1e-9 and d2 < bd2):
                    bscore = score
                    bd2 = d2
                    best = (li, i, t)
        return best


def _limb_cyl(limbs, li, i, t, p):
    """Return (axis point, tangent, radial dir, radius, phi, arc length) for p near limb segment."""
    fr = limbs[li]['frames']
    fa, fb = fr[i], fr[i + 1]
    c = fa['p'].lerp(fb['p'], t)
    T = fa['T'].lerp(fb['T'], t)
    if T.length < 1e-6:
        T = fa['T']
    T.normalize()
    N = fa['N'].lerp(fb['N'], t)
    N = N - T * N.dot(T)
    if N.length < 1e-6:
        N = T.cross(Vector((0, 0, 1)))
    if N.length < 1e-6:
        N = Vector((1, 0, 0))
    N.normalize()
    B = T.cross(N)
    rv = p - c
    radial = rv - T * rv.dot(T)
    rl = radial.length
    rdir = radial / rl if rl > 1e-6 else N
    phi = math.atan2(radial.dot(B), radial.dot(N))
    return c, T, N, rdir, rl, phi, lerp(fa['s'], fb['s'], t)


def apply_bark_relief(ob, idx, seed, amp_scale=1.0):
    """Fluted bark ridges running along every limb (crisp longitudinal grooves, not smooth tubes)."""
    me = ob.data
    me.update()
    normals = [vn.vector.copy() for vn in me.vertex_normals]
    rng = random.Random(seed)
    limbs = idx.limbs
    offs = [(rng.uniform(0.0, 40.0), rng.uniform(0.0, 40.0)) for _ in limbs]
    for v, n in zip(me.vertices, normals):
        p = v.co.copy()
        li, i, t = idx.locate(p)
        L = limbs[li]
        c, T, N, rdir, rl, phi, s_arc = _limb_cyl(limbs, li, i, t, p)
        n_phi, amp = RELIEF.get(L['kind'], (4.0, 0.012))
        amp *= L.get('amp', 1.0) * amp_scale
        if amp <= 0.0:
            continue
        o1, o2 = offs[li]
        warp = mnoise.noise(Vector((s_arc * 0.30 + o1, phi * 0.9, o2 * 0.17)))
        ridge = math.sin(n_phi * phi + 1.7 * warp + o2)
        ridge2 = 0.42 * math.sin((2.0 * n_phi + 1.0) * phi - 1.2 * warp + 1.9 * o1)
        nse = mnoise.noise(Vector((p.x * 1.9 + 4.0, p.y * 1.9, p.z * 1.2)))
        disp = amp * (0.46 * ridge + 0.28 * ridge2 + 0.55 * nse)
        d = rdir * 0.78 + n * 0.22
        if d.length > 1e-6:
            v.co = p + d.normalized() * disp
    me.update()


def decimate_to(ob, target_tris):
    cur = tri_count(ob)
    if cur <= target_tris:
        return cur
    mod = ob.modifiers.new("Decimate", 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = max(0.01, target_tris / float(cur))
    mod.use_collapse_triangulate = True
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return tri_count(ob)


def assign_bark_uv(ob, idx, nu=3.0, v_tile=1.35):
    """Cylindrical UVs that follow each limb: U = around the limb, V = along it (bark ridges run vertically)."""
    me = ob.data
    me.update()
    nv = len(me.vertices)
    us = [0.0] * nv
    vs = [0.0] * nv
    for vi in range(nv):
        p = me.vertices[vi].co
        li, i, t = idx.locate(p)
        c, T, N, rdir, rl, phi, s_arc = _limb_cyl(idx.limbs, li, i, t, p)
        us[vi] = phi / (2.0 * math.pi) * nu
        vs[vi] = s_arc / v_tile
    uvl = me.uv_layers.get("UVMap")
    if uvl is None:
        uvl = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        lis = list(poly.loop_indices)
        uvals = [us[me.loops[li].vertex_index] for li in lis]
        if max(uvals) - min(uvals) > 0.5 * nu:
            uvals = [u + nu if u < 0.0 else u for u in uvals]
        for li, uu in zip(lis, uvals):
            uvl.data[li].uv = (uu, vs[me.loops[li].vertex_index])
    me.update()


def build_bark(spec, mat, name, budget_tris, voxel_size, rng):
    """Welded, fluted, decimated bark object (limb tubes -> voxel remesh -> relief -> decimate -> + twigs)."""
    limbs, twig_limbs = build_tree_limbs(spec, rng)
    parts = [tube_from_frames(L['name'], L['frames'], L['sides'], mat) for L in limbs]
    ob = join_parts(parts, name)
    me = ob.data
    me.remesh_voxel_size = voxel_size
    me.remesh_voxel_adaptivity = 0.0
    me.use_remesh_fix_poles = True
    me.use_remesh_preserve_volume = True
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    t0 = time.time()
    bpy.ops.object.voxel_remesh()
    ob.data.name = name
    log("  bark voxel remesh (voxel %.3f m): %d verts / %d tris (%.1fs)"
        % (voxel_size, len(ob.data.vertices), tri_count(ob), time.time() - t0))

    # relax voxel stair-stepping
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for _ in range(2):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()

    # fluted bark relief along every limb
    idx_main = LimbIndex(limbs)
    apply_bark_relief(ob, idx_main, seed=spec['seed'] + 7, amp_scale=spec.get('relief_amp', 1.0))

    # decimate the welded shell to budget, leaving room for the separate twig tubes
    twig_tris = sum(((len(L['frames']) - 1) * L['sides'] * 2 + 2 * L['sides']) for L in twig_limbs)
    main_target = max(600, budget_tris - twig_tris)
    tris_main = decimate_to(ob, main_target)
    log("  bark decimate: %d tris (+ %d tris in %d twigs = %d / budget %d)"
        % (tris_main, twig_tris, len(twig_limbs), tris_main + twig_tris, budget_tris))

    # fine outer twigs as crisp low-poly tapered tubes
    twig_obs = [tube_from_frames(L['name'], L['frames'], L['sides'], mat) for L in twig_limbs]
    if twig_obs:
        ob = join_parts([ob] + twig_obs, name)

    # smooth shading, limb-following UVs
    me = ob.data
    for poly in me.polygons:
        poly.use_smooth = True
    for e in me.edges:
        e.use_edge_sharp = False
    assign_bark_uv(ob, LimbIndex(limbs + twig_limbs))
    me.update()
    return ob


# ----------------------------------------------------------------------------
# Foliage: terraced leaf shelves built ONLY from compound-leaf frond rosettes
# ----------------------------------------------------------------------------
def _add_leaflet(V, META, F, UV, base, f_dir, s_dir, n_dir, L, W, cup, meta, uv_rect):
    """One crisp cupped, notched olive/acacia leaflet: 6 vertices, 4 triangles."""
    b = len(V)
    r_u, r_v, r_w, r_h = uv_rect
    pts = (
        (base, (0.5, 0.0)),
        (base + f_dir * (0.36 * L) - s_dir * W + n_dir * (L * 0.10 * 0.95 - L * cup), (0.08, 0.36)),
        (base + f_dir * (0.36 * L) + s_dir * W + n_dir * (L * 0.10 * 0.95 - L * cup), (0.92, 0.36)),
        (base + f_dir * (0.78 * L) - s_dir * (0.56 * W) + n_dir * (L * 0.10 * 0.64 - L * cup * 0.30), (0.24, 0.78)),
        (base + f_dir * (0.78 * L) + s_dir * (0.56 * W) + n_dir * (L * 0.10 * 0.64 - L * cup * 0.30), (0.76, 0.78)),
        (base + f_dir * L + n_dir * (L * 0.015), (0.5, 1.0)),
    )
    for p, (uu, vv) in pts:
        V.append(tuple(p))
        META.append(meta)
        UV.append((r_u + r_w * uu, r_v + r_h * vv))
    F.append((b + 0, b + 2, b + 1))
    F.append((b + 1, b + 2, b + 4))
    F.append((b + 1, b + 4, b + 3))
    F.append((b + 3, b + 4, b + 5))


def _add_frond(V, META, F, UV, origin, w_dir, u_dir, n_dir, scale, rng, pairs=3, meta=(0, 2), uv_patch=None):
    """Compound leaf frond fan: `pairs` opposite leaflet pairs + terminal leaflet along a short rachis.
    (w_dir, u_dir, n_dir) must be right-handed: w x u = n.  Leaflet count = 2*pairs+1."""
    pu, pv, ps = uv_patch
    rach = 0.72 * scale
    if pairs == 3:
        fracs = (0.20, 0.48, 0.72)
        facs = (0.84, 0.99, 0.88)
    else:
        fracs = (0.27, 0.63)
        facs = (0.93, 0.97)
    sub_w = 0.60
    for fr, fac in zip(fracs, facs):
        s = rach * fr
        for side in (-1.0, 1.0):
            ang = math.radians(55.0 + rng.uniform(-7.0, 7.0)) * side
            ca, sa = math.cos(ang), math.sin(ang)
            f_dir = (w_dir * ca + u_dir * sa).normalized()
            s_dir = (-w_dir * sa + u_dir * ca).normalized()
            base = origin + w_dir * s + u_dir * (side * 0.012 * scale) + n_dir * (0.035 * scale * math.sin(math.pi * fr * 0.9))
            L = 0.38 * scale * fac * rng.uniform(0.90, 1.10)
            W = 0.104 * scale * rng.uniform(0.92, 1.10)
            du = rng.uniform(0.0, 1.0 - sub_w)
            dv = rng.uniform(0.0, 1.0 - sub_w)
            rect = (pu + du * ps, pv + dv * ps, sub_w * ps, sub_w * ps)
            _add_leaflet(V, META, F, UV, base, f_dir, s_dir, n_dir, L, W, rng.uniform(0.10, 0.18), meta, rect)
    # terminal leaflet continuing the rachis
    base = origin + w_dir * (rach * 0.985) + n_dir * (0.012 * scale)
    du = rng.uniform(0.0, 1.0 - sub_w)
    dv = rng.uniform(0.0, 1.0 - sub_w)
    rect = (pu + du * ps, pv + dv * ps, sub_w * ps, sub_w * ps)
    _add_leaflet(V, META, F, UV, base, w_dir, u_dir, n_dir, 0.38 * scale * 0.92, 0.104 * scale,
                 rng.uniform(0.10, 0.18), meta, rect)


def _shelf_frond(sc, rng, kind, frond_scale, pairs, ci, V, META, F, UV):
    """Place one frond on a flat terraced shelf. kind: 'top' | 'rim' | 'under'."""
    C = sc['c']
    rx, ry, rz = sc['r']
    rot = math.radians(sc.get('rot', 0.0))
    cr, sr = math.cos(rot), math.sin(rot)
    up = Vector((0.0, 0.0, 1.0))

    def to_world(vx, vy, vz):
        return Vector((C.x + vx * cr - vy * sr, C.y + vx * sr + vy * cr, C.z + vz))

    def dir_world(ux, uy, uz):
        return Vector((ux * cr - uy * sr, ux * sr + uy * cr, uz))

    if kind == 2:      # TOP: sunlit terrace fronds fanning outward from the shelf centre
        rho = math.sqrt(rng.random()) * 0.93
        a = rng.uniform(0.0, 2.0 * math.pi)
        ca, sa = math.cos(a), math.sin(a)
        zz = rz * math.sqrt(max(0.0, 1.0 - rho * rho))
        origin = to_world(rho * ca * rx, rho * sa * ry, zz + rng.uniform(-0.04, 0.06))
        out_h = dir_world(ca, sa, 0.0)
        w = (out_h + up * (0.28 - 0.46 * rho * rho)).normalized()
        n = up + out_h * (0.92 * rho ** 1.4) + Vector((rng.uniform(-0.16, 0.16), rng.uniform(-0.16, 0.16), 0.0))
        sc_v = frond_scale * rng.uniform(0.90, 1.22) * (1.0 - 0.10 * rho)
    elif kind == 1:    # RIM: outer lacy fringe extending the terrace silhouette
        a = rng.uniform(0.0, 2.0 * math.pi)
        ca, sa = math.cos(a), math.sin(a)
        rho = rng.uniform(0.80, 0.95)
        origin = to_world(rho * ca * rx, rho * sa * ry, rz * rng.uniform(-0.60, 0.56))
        out_h = dir_world(ca, sa, 0.0)
        w = (out_h + up * rng.uniform(-0.42, 0.16)).normalized()
        n = up + out_h * 0.46 + Vector((rng.uniform(-0.24, 0.24), rng.uniform(-0.24, 0.24), 0.0))
        sc_v = frond_scale * rng.uniform(0.82, 1.10)
    else:              # UNDER: hanging underside sprigs drooping from the flat bottom
        rho = math.sqrt(rng.random()) * 0.92
        a = rng.uniform(0.0, 2.0 * math.pi)
        ca, sa = math.cos(a), math.sin(a)
        zz = -rz * (0.50 + 0.12 * rng.random()) * math.sqrt(max(0.0, 1.0 - rho * rho))
        origin = to_world(rho * ca * rx, rho * sa * ry, zz - 0.02)
        out_h = dir_world(ca, sa, 0.0)
        down = Vector((0.0, 0.0, -1.0))
        w = (out_h * (0.66 - 0.16 * rho) + down * (0.50 + 0.34 * rho)).normalized()
        n = down + out_h * 0.52 + Vector((rng.uniform(-0.16, 0.16), rng.uniform(-0.16, 0.16), 0.0))
        sc_v = frond_scale * rng.uniform(0.84, 1.14)
    # orthogonalise the frond frame: n _|_ w,  u = n x w  ->  w x u = n
    n = n - w * n.dot(w)
    if n.length < 1e-5:
        n = up - w * up.dot(w)
        if n.length < 1e-5:
            n = Vector((1, 0, 0))
    n.normalize()
    q = Quaternion(w, rng.uniform(-0.30, 0.30))
    n = (q @ n).normalized()
    u = n.cross(w).normalized()
    # n = w x u  <=>  w x u = w x (n x w) = n (w.w) - w(w.n) = n  (since n _|_ w)
    ps = rng.uniform(0.30, 0.44)
    uv_patch = (rng.uniform(0.02, 0.98 - ps), rng.uniform(0.02, 0.98 - ps), ps)
    _add_frond(V, META, F, UV, origin, w, u, n, sc_v, rng, pairs=pairs, meta=(ci, kind), uv_patch=uv_patch)


def build_foliage(spec, rng, mat, name, pairs, frond_total, max_tris, frond_scale):
    shelves = spec['shelves']
    V, META, F, UV = [], [], [], []
    tris_per_frond = (2 * pairs + 1) * 4
    n_fronds = min(frond_total, max_tris // tris_per_frond)
    weights = [((s['r'][0] * s['r'][1]) ** 0.92) * (0.82 + 0.18 * s['tlevel']) for s in shelves]
    wsum = sum(weights)
    counts = [max(20, int(round(n_fronds * w / wsum))) for w in weights]
    while sum(counts) > n_fronds:
        k = max(range(len(counts)), key=lambda j: counts[j])
        counts[k] -= 1
    made = 0
    for ci, sc in enumerate(shelves):
        n = counts[ci]
        n_top = int(round(n * 0.42))
        n_rim = int(round(n * 0.25))
        n_und = n - n_top - n_rim
        for _ in range(n_und):
            _shelf_frond(sc, rng, 0, frond_scale, pairs, ci, V, META, F, UV)
            made += 1
        for _ in range(n_rim):
            _shelf_frond(sc, rng, 1, frond_scale, pairs, ci, V, META, F, UV)
            made += 1
        for _ in range(n_top):
            _shelf_frond(sc, rng, 2, frond_scale, pairs, ci, V, META, F, UV)
            made += 1
    ob = mesh_object_uv(name, V, F, UV, mat)
    log("  foliage: %d shelves -> %d fronds x %d leaflets = %d tris / %d verts"
        % (len(shelves), made, 2 * pairs + 1, tri_count(ob), len(V)))
    return ob, META


def canopy_context(shelves):
    cx = sum(s['c'].x for s in shelves) / len(shelves)
    cy = sum(s['c'].y for s in shelves) / len(shelves)
    R = max(math.hypot(s['c'].x - cx, s['c'].y - cy) + 0.55 * (s['r'][0] + s['r'][1]) for s in shelves)
    return dict(cx=cx, cy=cy, R=R)


def set_foliage_normals(ob, shelves, meta):
    """Blend every vertex normal 70% toward the shelf-outward radial (tilted up on terraces,
    down under the shelves) so the cel shader paints clean sunlit tops and cool undersides."""
    me = ob.data
    me.update()
    geo = [vn.vector.copy() for vn in me.vertex_normals]
    out = []
    for vi, v in enumerate(me.vertices):
        ci, kind = meta[vi]
        sc = shelves[ci]
        C = sc['c']
        rx, ry, rz = sc['r']
        p = v.co
        radial = Vector(((p.x - C.x) / max(rx, 0.3), (p.y - C.y) / max(ry, 0.3),
                         (p.z - C.z) / max(rz, 0.15) * 0.50))
        if radial.length < 1e-6:
            radial = Vector((0.0, 0.0, 1.0 if kind != 0 else -1.0))
        radial.normalize()
        tilt = {2: 0.30 + 0.24 * sc['tlevel'], 1: 0.05, 0: -0.34}[kind]
        target = Vector((radial.x, radial.y, radial.z + tilt)).normalized()
        g = geo[vi]
        if g.dot(target) < 0.0:
            g = -g
        n = target * 0.70 + g * 0.30
        if n.length < 1e-6:
            n = target
        out.append(n.normalized())
    for poly in me.polygons:
        poly.use_smooth = True
    me.update()
    me.normals_split_custom_set_from_vertices(out)
    me.update()


def write_foliage_colors(ob, shelves, meta, ctx, attr="Col"):
    me = ob.data
    ca = me.color_attributes[attr]
    aos = [clamp(d.color[0]) for d in ca.data]
    top_tab = (0.10, 0.55, 1.00)
    for i, v in enumerate(me.vertices):
        ci, kind = meta[i]
        sc = shelves[ci]
        p = v.co
        t = sc['tlevel']
        rf = clamp(math.hypot(p.x - ctx['cx'], p.y - ctx['cy']) / ctx['R'])
        sun = 0.42 * t + 0.24 * rf + 0.46 * top_tab[kind] - 0.04
        nz = 0.045 * mnoise.noise(Vector((p.x * 0.6 + 2.3, p.y * 0.6, p.z * 0.6)))
        s = smoothstep(0.08, 0.90, clamp(sun + nz))
        col = vlerp(TREE_COOL, TREE_WARM, s)
        f = 0.50 + 0.50 * ao_curve(aos[i])
        ca.data[i].color = (clamp(col[0] * f), clamp(col[1] * f), clamp(col[2] * f), 1.0)
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = me.color_attributes.find(attr)
    me.update()


# ----------------------------------------------------------------------------
# Tree assembly
# ----------------------------------------------------------------------------
TREE_CONFIG = {
    'a': dict(prefix="UmbrellaTreeA", file="umbrella_tree_a.glb", shelves_from='a',
              bark_budget=10000, voxel=0.062, pairs=3, frond_total=680, foliage_max_tris=19000,
              frond_scale=1.62, twig_keep=1, lod=0),
    'b': dict(prefix="UmbrellaTreeB", file="umbrella_tree_b.glb", shelves_from='b',
              bark_budget=11000, voxel=0.066, pairs=3, frond_total=700, foliage_max_tris=19600,
              frond_scale=1.62, twig_keep=1, lod=0),
    'lod1': dict(prefix="UmbrellaTreeLOD1", file="umbrella_tree_lod1.glb", shelves_from='a',
                 bark_budget=4200, voxel=0.090, pairs=2, frond_total=400, foliage_max_tris=7500,
                 frond_scale=1.80, twig_keep=3, lod=1),
}


def build_tree(kind):
    t_start = time.time()
    cfg = TREE_CONFIG[kind]
    reset_scene()
    mats = tree_materials()
    spec_rng = random.Random(20261 if kind == 'a' else 20262)
    if cfg['shelves_from'] == 'a':
        spec = _tree_a_spec(spec_rng)
    else:
        spec = _tree_b_spec(spec_rng)
    spec['lod'] = cfg['lod']
    spec['twig_keep'] = cfg['twig_keep']
    if cfg['lod'] != 0:
        spec['relief_amp'] = 1.0
    spec = _finalize_spec(spec, spec_rng)
    rng = random.Random(spec['seed'] + 555)
    prefix = cfg['prefix']

    log("tree %s: bark (voxel-welded, fluted, decimated)" % kind)
    bark = build_bark(spec, mats['bark'], prefix + "_Bark", cfg['bark_budget'], cfg['voxel'], random.Random(spec['seed'] + 101))

    log("tree %s: terraced leaf-cloud canopy" % kind)
    foliage, meta = build_foliage(spec, rng, mats['foliage'], prefix + "_Foliage", cfg['pairs'],
                                  cfg['frond_total'], cfg['foliage_max_tris'], cfg['frond_scale'])
    set_foliage_normals(foliage, spec['shelves'], meta)

    if not NO_AO:
        log("tree %s: Cycles vertex AO bake" % kind)
        bake_vertex_ao([bark, foliage], distance=1.8, samples=40 if cfg['lod'] == 0 else 28)
    else:
        fill_flat_color(bark, (1.0, 1.0, 1.0))
        fill_flat_color(foliage, (1.0, 1.0, 1.0))

    def bark_col(co, ao, i):
        f = 0.40 + 0.60 * ao_curve(ao)
        g = 1.0 + 0.10 * smoothstep(3.0, 8.5, co.z)
        return (f * g, f * g, f * g)

    write_vertex_colors(bark, bark_col)
    ctx = canopy_context(spec['shelves'])
    write_foliage_colors(foliage, spec['shelves'], meta, ctx)
    fz = [v.co.z for v in foliage.data.vertices]
    bz = [v.co.z for v in bark.data.vertices]
    log("  z-range: bark %.2f..%.2f  foliage %.2f..%.2f" % (min(bz), max(bz), min(fz), max(fz)))

    objs = [bark, foliage]
    out_path = os.path.join(OUT_DIR, cfg['file'])
    export_glb(out_path, objs)
    total = sum(tri_count(o) for o in objs)
    log("tree %s: stats %s  TOTAL %d tris (%.2f MB, %.1fs)" % (
        kind, ", ".join("%s %d tris / %d verts" % (o.name, tri_count(o), len(o.data.vertices)) for o in objs),
        total, os.path.getsize(out_path) / 1e6, time.time() - t_start))

    if not NO_RENDER:
        preview_tree(kind, objs)


# ============================================================================
# PREVIEW RENDERING (Cycles, for art review only - never exported)
# ============================================================================
_PREVIEW_MAT_CACHE = {}


def preview_material(orig, attr="Col", emission_boost=None):
    key = (orig.name, attr, emission_boost)
    cached = _PREVIEW_MAT_CACHE.get(key)
    if cached is not None:
        try:
            if cached.name in bpy.data.materials:
                return cached
        except ReferenceError:
            pass
    m = orig.copy()
    m.name = orig.name + "_prev"
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if attr:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = attr
        mix = nt.nodes.new("ShaderNodeMixRGB")
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Fac'].default_value = 1.0
        bc = bsdf.inputs['Base Color']
        if bc.is_linked:
            nt.links.new(bc.links[0].from_socket, mix.inputs['Color1'])
        else:
            mix.inputs['Color1'].default_value = bc.default_value[:]
        nt.links.new(vc.outputs['Color'], mix.inputs['Color2'])
        nt.links.new(mix.outputs['Color'], bc)
    if emission_boost is not None:
        bsdf.inputs['Emission Strength'].default_value = emission_boost
    _PREVIEW_MAT_CACHE[key] = m
    return m


def previewize(objs):
    for ob in objs:
        for slot in ob.material_slots:
            if slot.material is None:
                continue
            boost = 11.0 if slot.material.name == 'Mat_LanternGlow' else None
            slot.material = preview_material(slot.material, "Col", boost)


def setup_preview_render(res, samples):
    scn = bpy.context.scene
    scn.render.engine = 'CYCLES'
    scn.cycles.device = 'CPU'
    scn.cycles.samples = samples
    scn.cycles.use_denoising = True
    scn.cycles.max_bounces = 4
    scn.cycles.diffuse_bounces = 2
    scn.cycles.glossy_bounces = 2
    scn.cycles.transmission_bounces = 2
    scn.cycles.caustics_reflective = False
    scn.cycles.caustics_refractive = False
    scn.render.resolution_x, scn.render.resolution_y = res
    scn.render.resolution_percentage = 100
    scn.render.image_settings.file_format = 'PNG'
    scn.render.film_transparent = False
    try:
        scn.view_settings.view_transform = 'AgX'
        scn.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        try:
            scn.view_settings.look = 'AgX - Punchy'
        except Exception:
            pass
    scn.view_settings.exposure = 0.05
    return scn


def world_sky(scn, elev=32.0, rot=210.0, strength=0.55, dust=1.6):
    w = bpy.data.worlds.new("PrevSky")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    sky = nt.nodes.new("ShaderNodeTexSky")
    try:
        sky.sky_type = 'NISHITA'
    except Exception:
        pass
    sky.sun_elevation = math.radians(elev)
    sky.sun_rotation = math.radians(rot)
    sky.altitude = 40.0
    sky.air_density = 1.0
    sky.dust_density = dust
    sky.ozone_density = 1.0
    try:
        sky.sun_disc = False
    except Exception:
        pass
    nt.links.new(sky.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength
    scn.world = w
    return w


def add_sun(scn, to_sun, energy=4.0, color=(1.0, 0.86, 0.68), angle_deg=3.0):
    ld = bpy.data.lights.new("PrevSun", 'SUN')
    ld.energy = energy
    ld.color = color
    ld.angle = math.radians(angle_deg)
    ob = bpy.data.objects.new("PrevSun", ld)
    link_obj(ob)
    d = Vector(to_sun).normalized()
    ob.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    return ob


def add_camera(scn, name, loc, target, lens=45.0):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.sensor_width = 36.0
    cd.clip_start = 0.03
    cd.clip_end = 500.0
    cam = bpy.data.objects.new(name, cd)
    link_obj(cam)
    cam.location = loc
    d = (Vector(target) - Vector(loc)).normalized()
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scn.camera = cam
    return cam


def add_plane(name, center, size_x, size_y, mat):
    cx, cy, cz = center
    v = [(cx - size_x / 2, cy - size_y / 2, cz), (cx + size_x / 2, cy - size_y / 2, cz),
         (cx + size_x / 2, cy + size_y / 2, cz), (cx - size_x / 2, cy + size_y / 2, cz)]
    return mesh_object(name, v, [(0, 1, 2, 3)], mat)


def make_simple_mat(name, color, rough=0.9, metal=0.0, spec=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    try:
        bs.inputs["Specular IOR Level"].default_value = spec
    except Exception:
        pass
    return m


def make_water_mat():
    m = bpy.data.materials.new("PrevWater")
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (0.040, 0.29, 0.29, 1.0)
    bs.inputs["Roughness"].default_value = 0.06
    bs.inputs["IOR"].default_value = 1.33
    try:
        bs.inputs["Specular IOR Level"].default_value = 0.65
    except Exception:
        pass
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 55.0
    noise.inputs["Detail"].default_value = 3.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.20
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    return m


def render_still(scn, cam, path, res=None):
    if res is not None:
        scn.render.resolution_x, scn.render.resolution_y = res
    scn.camera = cam
    scn.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    log("  rendered %s (%dx%d) in %.1fs" % (path, scn.render.resolution_x, scn.render.resolution_y, time.time() - t0))


def add_dune_bank(name, side, mat, seed=0.0):
    """Preview-only sand spit: rises to meet the bridge landing, then dissolves into low dunes."""
    rng = random.Random(int(seed * 977) + 5)
    nx, ny = 28, 16
    xs = [12.45 + i * (58.0 / nx) for i in range(nx + 1)]
    ys = [-52.0 + j * (104.0 / ny) for j in range(ny + 1)]
    V, F = [], []
    for y in ys:
        for x in xs:
            d = x - 12.45
            z = 2.26 if d < 0.1 else lerp(2.26, 0.10, smoothstep(0.1, 8.5, d))
            far = smoothstep(7.0, 17.0, d)
            z += far * (0.80 * mnoise.noise(Vector((x * 0.07 + seed, y * 0.07, 0.3)))
                        + 0.35 * mnoise.noise(Vector((x * 0.16, y * 0.16 + seed, 1.7))) + 0.45)
            V.append((side * x, y, z))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            b = a + 1
            c = a + nx + 2
            d2 = a + nx + 1
            F.append((a, b, c, d2) if side < 0 else (a, d2, c, b))
    ob = mesh_object(name, V, F, mat)
    recalc_normals(ob)
    return ob


def preview_bridge(objs, mats):
    log("bridge: preview renders")
    scn = setup_preview_render((1280, 800), 80)
    scn.view_settings.exposure = -0.45
    previewize(objs)
    world_sky(scn, elev=28.0, rot=205.0, strength=0.34, dust=2.2)
    add_sun(scn, (-0.46, -0.70, 0.55), energy=2.3, color=(1.0, 0.85, 0.66))
    add_plane("PrevWater", (0, 0, 0.0), 200.0, 200.0, make_water_mat())
    sand = make_simple_mat("PrevSand", (0.72, 0.56, 0.36), rough=0.95)
    add_dune_bank("PrevBankR", 1, sand, 1.3)
    add_dune_bank("PrevBankL", -1, sand, 4.1)

    cam3q = add_camera(scn, "Cam3Q", (7.8, -27.5, 6.4), (0.3, 0.0, 2.8), lens=33.0)
    render_still(scn, cam3q, os.path.join(PREVIEW_DIR, "bridge_threequarter.png"), (1280, 800))
    camcu = add_camera(scn, "CamCU", (4.0, -12.8, 1.35), (1.9, 0.0, 4.20), lens=31.0)
    render_still(scn, camcu, os.path.join(PREVIEW_DIR, "bridge_closeup_arch.png"), (1280, 800))
    if DEBUG:
        camf = add_camera(scn, "CamFront", (0.0, -30.0, 3.2), (0.0, 0.0, 3.2), lens=38.0)
        render_still(scn, camf, os.path.join(DEBUG_DIR, "debug_bridge_front.png"), (1280, 720))
        caml = add_camera(scn, "CamLantern", (4.9, -5.2, 4.3), (6.05, -1.72, 5.6), lens=50.0)
        render_still(scn, caml, os.path.join(DEBUG_DIR, "debug_bridge_lantern.png"), (900, 900))
        camtop = add_camera(scn, "CamTop", (5.0, -17.0, 14.0), (0.0, 0.0, 3.0), lens=30.0)
        render_still(scn, camtop, os.path.join(DEBUG_DIR, "debug_bridge_top.png"), (1100, 700))


def _tex_preview_material(name, tex_path, gain=1.0, use_vcol=True, attr="Col", rough=0.9):
    """Preview-only material: hand-inked texture x baked COLOR_0 x gain (never exported)."""
    img = bpy.data.images.load(tex_path, check_existing=True)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = 'REPEAT'
    out = tex.outputs['Color']
    if use_vcol:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = attr
        mx = nt.nodes.new("ShaderNodeMixRGB")
        mx.blend_type = 'MULTIPLY'
        mx.inputs['Fac'].default_value = 1.0
        nt.links.new(out, mx.inputs['Color1'])
        nt.links.new(vc.outputs['Color'], mx.inputs['Color2'])
        out = mx.outputs['Color']
    if gain != 1.0:
        gm = nt.nodes.new("ShaderNodeMixRGB")
        gm.blend_type = 'MULTIPLY'
        gm.inputs['Fac'].default_value = 1.0
        nt.links.new(out, gm.inputs['Color1'])
        gm.inputs['Color2'].default_value = (gain, gain, gain, 1.0)
        out = gm.outputs['Color']
    nt.links.new(out, bsdf.inputs['Base Color'])
    return m


_PREVIEW_TEX_CACHE = {}


def previewize_trees(objs, gain_bark=0.95, gain_foliage=2.40):
    """Swap exported matte materials for textured preview versions for the review renders."""
    def get(kind, name, path, gain, rough):
        cached = _PREVIEW_TEX_CACHE.get(kind)
        if cached is not None:
            try:
                if cached.name in bpy.data.materials:
                    return cached
            except ReferenceError:
                pass
        m = _tex_preview_material(name, path, gain=gain, rough=rough)
        _PREVIEW_TEX_CACHE[kind] = m
        return m

    mb = get('bark', "PrevBarkTex", BARK_TEX, gain_bark, 0.90) if os.path.exists(BARK_TEX) else None
    mf = get('foliage', "PrevFoliageTex", FOLIAGE_TEX, gain_foliage, 0.86) if os.path.exists(FOLIAGE_TEX) else None
    for ob in objs:
        for slot in ob.material_slots:
            if slot.material is None:
                continue
            if slot.material.name == 'Mat_Bark' and mb is not None:
                slot.material = mb
            elif slot.material.name == 'Mat_Foliage' and mf is not None:
                slot.material = mf


def _preview_tree_scene(objs, res, samples, exposure, sun_to, sun_energy, sky_strength,
                        sky_elev=34.0, sky_dust=1.4, gain_foliage=2.40, gain_bark=0.95):
    scn = setup_preview_render(res, samples)
    scn.view_settings.exposure = exposure
    previewize_trees(objs, gain_bark=gain_bark, gain_foliage=gain_foliage)
    world_sky(scn, elev=sky_elev, rot=215.0, strength=sky_strength, dust=sky_dust)
    add_sun(scn, sun_to, energy=sun_energy, color=(1.0, 0.88, 0.70))
    sand = make_simple_mat("PrevSand", (0.74, 0.60, 0.40), rough=0.95)
    add_plane("PrevGround", (0.0, 0.0, 0.0), 200.0, 200.0, sand)
    return scn


def preview_tree(kind, objs):
    log("tree %s: preview renders" % kind)
    if kind == 'a':
        scn = _preview_tree_scene(objs, (1280, 860), 80, -0.25, (0.38, -0.66, 0.62), 2.5, 0.38, 34.0, 1.4)
        cam = add_camera(scn, "CamA", (4.0, -26.5, 5.2), (0.8, 0.0, 5.05), lens=44.0)
        render_still(scn, cam, os.path.join(PREVIEW_DIR, "tree_a_full.png"), (1280, 860))
        if DEBUG:
            camu = add_camera(scn, "CamAUnder", (3.6, -5.2, 1.35), (0.6, 0.0, 8.2), lens=17.0)
            render_still(scn, camu, os.path.join(DEBUG_DIR, "debug_tree_a_under.png"), (1000, 1000))
            camc = add_camera(scn, "CamAClose", (8.5, -12.0, 6.4), (2.4, 0.6, 7.9), lens=55.0)
            render_still(scn, camc, os.path.join(DEBUG_DIR, "debug_tree_a_close.png"), (1100, 800))
            camb = add_camera(scn, "CamABark", (2.8, -5.6, 1.25), (0.1, 0.0, 2.2), lens=40.0)
            render_still(scn, camb, os.path.join(DEBUG_DIR, "debug_tree_a_bark.png"), (1000, 800))
    elif kind == 'b':
        scn = _preview_tree_scene(objs, (1280, 960), 80, -0.25, (0.34, -0.62, 0.70), 2.6, 0.42, 36.0, 1.3)
        cam = add_camera(scn, "CamBUnder", (5.0, -6.9, 1.30), (-0.9, 0.35, 10.0), lens=15.0)
        render_still(scn, cam, os.path.join(PREVIEW_DIR, "tree_b_under_canopy.png"), (1280, 960))
        if DEBUG:
            camf = add_camera(scn, "CamBFull", (4.8, -30.5, 6.3), (-0.6, 0.0, 6.2), lens=44.0)
            render_still(scn, camf, os.path.join(DEBUG_DIR, "debug_tree_b_full.png"), (1280, 860))
            camc = add_camera(scn, "CamBClose", (6.6, -9.2, 9.9), (0.2, 0.2, 10.4), lens=46.0)
            render_still(scn, camc, os.path.join(DEBUG_DIR, "debug_tree_b_close.png"), (1100, 800))
    else:
        scn = _preview_tree_scene(objs, (1280, 860), 72, -0.25, (0.38, -0.66, 0.62), 2.5, 0.38, 34.0, 1.4,
                                  gain_foliage=2.50)
        cam = add_camera(scn, "CamL1", (4.0, -26.5, 5.2), (0.8, 0.0, 5.05), lens=44.0)
        render_still(scn, cam, os.path.join(PREVIEW_DIR, "tree_lod1_check.png"), (1280, 860))


# ============================================================================
# MAIN
# ============================================================================
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    os.makedirs(DEBUG_DIR, exist_ok=True)
    t0 = time.time()
    targets = ['bridge', 'trees'] if ONLY == 'all' else ONLY.split(',')
    expanded = []
    for t in targets:
        t = t.strip()
        if t == 'trees':
            expanded += ['tree_a', 'tree_b', 'lod1']
        else:
            expanded.append(t)
    for t in expanded:
        if t == 'bridge':
            build_bridge()
        elif t == 'tree_a':
            build_tree('a')
        elif t == 'tree_b':
            build_tree('b')
        elif t == 'lod1':
            build_tree('lod1')
        else:
            raise SystemExit("unknown target: %s" % t)
    log("done in %.1fs" % (time.time() - t0))


if __name__ == "__main__":
    main()
