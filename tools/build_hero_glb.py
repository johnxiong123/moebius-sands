"""
build_hero_glb.py  --  《风铃沙海 · LES DUNES D'EDENA》  v3 museum-grade assets
Builds (headless, Blender 4.3.2):
   assets/models/hero_traveler.glb   (rigged 7.5-head SkinnedMesh, 2 NLA clips, vertex-color AO)
   assets/models/simoon_skiff.glb    (ceramic & brass hover-sail skiff, articulated wings, vertex-color AO)
and renders 6 inspection PNGs into /tmp/moebius-v3-blender/hero/.

Run:
  /Users/john/Applications/Blender.app/Contents/MacOS/Blender --background --python tools/build_hero_glb.py

Env toggles (optional, for iteration):
  HERO_ONLY=1   -> build/export only hero    SKIFF_ONLY=1 -> only skiff
  NO_RENDER=1   -> skip renders              NO_AO=1      -> skip AO bake
  SAMPLES=48    -> cycles samples for renders
"""
import bpy, bmesh, math, os, sys, time, random
import numpy as np
from mathutils import Vector, Matrix, Euler, Quaternion
from mathutils.bvhtree import BVHTree

T0 = time.time()
def log(*a):
    print("[hero_glb %6.1fs]" % (time.time() - T0), *a, flush=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_MODELS = os.path.join(ROOT, "assets", "models")
RENDER_DIR = "/tmp/moebius-v3-blender/hero"
os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)

HERO_ONLY = os.environ.get("HERO_ONLY") == "1"
SKIFF_ONLY = os.environ.get("SKIFF_ONLY") == "1"
NO_RENDER = os.environ.get("NO_RENDER") == "1"
NO_AO = os.environ.get("NO_AO") == "1"
SAMPLES = int(os.environ.get("SAMPLES", "56"))
ONLY_IMAGES = os.environ.get("ONLY_IMAGES", "")

random.seed(11)
rng = random.Random(11)

# --------------------------------------------------------------------------------------
#  Scene reset
# --------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0

def make_collection(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or scene.collection).children.link(c)
    return c

COL_HERO = make_collection("HeroTraveler")
COL_SKIFF = make_collection("SimoonSkiff")
COL_STAGE = make_collection("RenderStage")

# --------------------------------------------------------------------------------------
#  Math / colour helpers
# --------------------------------------------------------------------------------------
def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hexc(h, a=1.0):
    h = h.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), a)

def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))

def lerp(a, b, t):
    return a + (b - a) * t

def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0)) if e1 != e0 else 0.0
    return t * t * (3 - 2 * t)

def V(x, y, z):
    return Vector((x, y, z))

def mirror_pts(pts):
    return [Vector((-p.x, p.y, p.z)) for p in pts]

def hermite_profile(keys, ts):
    """keys: list of tuples (t, v0, v1, ...) sorted by t. Catmull-Rom like smooth interpolation.
    returns list of tuples (v0, v1, ...) at each t in ts."""
    ks = [tuple(float(x) for x in k) for k in keys]
    n = len(ks)
    out = []
    for t in ts:
        # locate segment
        if t <= ks[0][0]:
            out.append(ks[0][1:]); continue
        if t >= ks[-1][0]:
            out.append(ks[-1][1:]); continue
        i = 0
        while i < n - 2 and t > ks[i + 1][0]:
            i += 1
        t0, t1 = ks[i][0], ks[i + 1][0]
        h = t1 - t0
        s = (t - t0) / h
        s2, s3 = s * s, s * s * s
        h00 = 2 * s3 - 3 * s2 + 1; h10 = s3 - 2 * s2 + s
        h01 = -2 * s3 + 3 * s2;    h11 = s3 - s2
        row = []
        for c in range(1, len(ks[0])):
            p0, p1 = ks[i][c], ks[i + 1][c]
            pm = ks[i - 1][c] if i > 0 else p0 - (p1 - p0)
            pn = ks[i + 2][c] if i + 2 < n else p1 + (p1 - p0)
            m0 = (p1 - pm) / (t1 - ks[i - 1][0]) if i > 0 else (p1 - p0) / h
            m1 = (pn - p0) / (ks[i + 2][0] - t0) if i + 2 < n else (p1 - p0) / h
            row.append(h00 * p0 + h10 * h * m0 + h01 * p1 + h11 * h * m1)
        out.append(tuple(row))
    return out

def linspace(a, b, n):
    return [a + (b - a) * i / (n - 1) for i in range(n)]

def bezier(p0, p1, p2, p3, n):
    p0, p1, p2, p3 = Vector(p0), Vector(p1), Vector(p2), Vector(p3)
    out = []
    for i in range(n):
        t = i / (n - 1)
        u = 1 - t
        out.append(p0 * (u * u * u) + p1 * (3 * u * u * t) + p2 * (3 * u * t * t) + p3 * (t * t * t))
    return out

def catmull_rom(points, samples_per_seg=8, closed=False):
    pts = [Vector(p) for p in points]
    n = len(pts)
    out = []
    segs = n if closed else n - 1
    for s in range(segs):
        p0 = pts[(s - 1) % n] if (closed or s > 0) else pts[0] * 2 - pts[1]
        p1 = pts[s % n]
        p2 = pts[(s + 1) % n]
        p3 = pts[(s + 2) % n] if (closed or s + 2 < n) else pts[-1] * 2 - pts[-2]
        for i in range(samples_per_seg):
            t = i / samples_per_seg
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    if not closed:
        out.append(pts[-1].copy())
    return out

# --------------------------------------------------------------------------------------
#  Materials
# --------------------------------------------------------------------------------------
_MATS = {}
def mat(name, color, rough=0.65, metal=0.0, emission=None, emit_strength=0.0, alpha=1.0,
        spec=0.5, sheen=0.0, coat=0.0, coat_rough=0.2, ior=1.45):
    if name in _MATS:
        return _MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = hexc(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if "Specular IOR Level" in b.inputs:
        b.inputs["Specular IOR Level"].default_value = spec
    if "IOR" in b.inputs:
        b.inputs["IOR"].default_value = ior
    if sheen and "Sheen Weight" in b.inputs:
        b.inputs["Sheen Weight"].default_value = sheen
    if coat and "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = coat_rough
    if emission:
        b.inputs["Emission Color"].default_value = hexc(emission)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
        m.blend_method = 'BLEND'
        m.use_backface_culling = False
    else:
        m.use_backface_culling = True
    m.diffuse_color = hexc(color)
    _MATS[name] = m
    return m

def define_materials():
    # --- Hero (names required by spec) ---
    mat("Mat_Cloak",      "#81a69e", rough=0.86, sheen=0.5, spec=0.25)
    mat("Mat_Tunic",      "#efe4cf", rough=0.82, sheen=0.4, spec=0.3)
    mat("Mat_Trousers",   "#b8a58e", rough=0.88, sheen=0.3, spec=0.25)
    mat("Mat_Leather",    "#8e6547", rough=0.58, spec=0.45, coat=0.12)
    mat("Mat_LeatherBoot","#9c7b5c", rough=0.62, spec=0.4, coat=0.08)
    mat("Mat_LeatherDark","#5b4030", rough=0.6,  spec=0.4)
    mat("Mat_Brass",      "#c9a050", rough=0.28, metal=1.0, spec=0.6)
    mat("Mat_BrassDark",  "#8a6a34", rough=0.42, metal=1.0, spec=0.5)
    mat("Mat_Porcelain",  "#f3ece0", rough=0.22, spec=0.6, coat=0.35, coat_rough=0.08)
    mat("Mat_Scarf",      "#d47456", rough=0.85, sheen=0.5, spec=0.25)
    mat("Mat_Hair",       "#4a352d", rough=0.48, spec=0.5, coat=0.15)
    mat("Mat_Skin",       "#e6bfa3", rough=0.55, spec=0.4)
    mat("Mat_Hood",       "#ede3cf", rough=0.84, sheen=0.4, spec=0.28)
    mat("Mat_GoggleGlass","#67b3aa", rough=0.06, spec=0.8, alpha=0.62, coat=0.6, coat_rough=0.03)
    mat("Mat_Parchment",  "#ebe0c9", rough=0.8, spec=0.3)
    mat("Mat_Eye",        "#2e211b", rough=0.25, spec=0.6)
    mat("Mat_LensRim",    "#2b2622", rough=0.5, spec=0.4)
    # --- Skiff ---
    mat("Mat_Hull",        "#f3ebdc", rough=0.2, spec=0.6, coat=0.5, coat_rough=0.06)
    mat("Mat_HullTrim",    "#c99c4e", rough=0.26, metal=1.0, spec=0.6)
    mat("Mat_Deck",        "#c9b08a", rough=0.62, spec=0.35)
    mat("Mat_DeckDark",    "#9a7f5c", rough=0.66, spec=0.3)
    mat("Mat_Seat",        "#8f4c37", rough=0.6, spec=0.35, coat=0.1)
    mat("Mat_HoverGlow",   "#58e6e0", rough=0.3, emission="#58e6e0", emit_strength=6.0)
    mat("Mat_TurbineDark", "#4c4740", rough=0.45, metal=0.8, spec=0.5)
    mat("Mat_WingSail",    "#58bdb6", rough=0.22, spec=0.5, alpha=0.80, coat=0.25, sheen=0.3)
    mat("Mat_WingSailAmber","#e8a651", rough=0.22, spec=0.5, alpha=0.86, coat=0.25, sheen=0.3)

# --------------------------------------------------------------------------------------
#  Mesh building helpers
# --------------------------------------------------------------------------------------
def new_obj(name, verts, faces, uvs=None, mats=None, mat_idx=None, coll=None, smooth=True, recalc=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    if uvs is not None:
        layer = me.uv_layers.new(name="UVMap")
        k = 0
        for uvpoly in uvs:
            for uv in uvpoly:
                layer.data[k].uv = uv
                k += 1
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    if mats:
        if not isinstance(mats, (list, tuple)):
            mats = [mats]
        for m in mats:
            me.materials.append(m)
    if mat_idx is not None:
        me.polygons.foreach_set("material_index", mat_idx)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if recalc:
        fix_normals(ob)
    return ob

def fix_normals(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()

def loft_mesh(rings, closed=True, cap_start=False, cap_end=False, v_start=0.0, v_end=1.0, u_range=(0.0, 1.0)):
    """Build verts/faces/uvs from a list of rings (each same length). Ring order = along surface."""
    n = len(rings[0]); m = len(rings)
    verts = [p.copy() for ring in rings for p in ring]
    faces = []; uvs = []
    cols = n if closed else n - 1
    u0, u1 = u_range
    for i in range(m - 1):
        va = lerp(v_start, v_end, i / (m - 1)); vb = lerp(v_start, v_end, (i + 1) / (m - 1))
        for j in range(cols):
            j2 = (j + 1) % n
            a = i * n + j; b = i * n + j2; c = (i + 1) * n + j2; d = (i + 1) * n + j
            ua = lerp(u0, u1, j / cols); ub = lerp(u0, u1, (j + 1) / cols)
            faces.append((a, b, c, d))
            uvs.append([(ua, va), (ub, va), (ub, vb), (ua, vb)])
    if cap_start:
        ci = len(verts); verts.append(sum(rings[0], Vector()) / n)
        for j in range(cols):
            j2 = (j + 1) % n
            faces.append((ci, j2, j)); uvs.append([(0.5, 0.02)] * 3)
    if cap_end:
        ci = len(verts); verts.append(sum(rings[-1], Vector()) / n)
        base = (m - 1) * n
        for j in range(cols):
            j2 = (j + 1) % n
            faces.append((ci, base + j, base + j2)); uvs.append([(0.5, 0.98)] * 3)
    return verts, faces, uvs

def ellipse_ring(cx, cy, cz, rx, ry, n, deform=None, phase=0.0):
    """Angle a=0 -> +Y (front), a=pi/2 -> +X (character right), a=pi -> back (-Y)."""
    pts = []
    for j in range(n):
        a = phase + 2 * math.pi * j / n
        p = Vector((cx + rx * math.sin(a), cy + ry * math.cos(a), cz))
        if deform:
            p = deform(a, p, j)
        pts.append(p)
    return pts

def frames_along(pts, ref_hint=None):
    n = len(pts)
    tans = []
    for i in range(n):
        if i == 0: t = pts[1] - pts[0]
        elif i == n - 1: t = pts[-1] - pts[-2]
        else: t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-9: t = Vector((0, 0, 1))
        tans.append(t.normalized())
    t0 = tans[0]
    ref = ref_hint if ref_hint is not None else (Vector((0, 0, 1)) if abs(t0.z) < 0.85 else Vector((0, 1, 0)))
    u = ref - t0 * ref.dot(t0)
    if u.length < 1e-6:
        u = t0.orthogonal()
    u.normalize()
    U = []
    for i in range(n):
        t = tans[i]
        u = u - t * u.dot(t)
        if u.length < 1e-7:
            u = t.orthogonal()
        u.normalize()
        U.append(u.copy())
    return tans, U

def sweep_rings(centers, radii, n=12, ref_hint=None, deform=None, twist=None):
    """radii: list of r or (ru, rv) per center. Circle: p = c + u*ru*cos(a) + v*rv*sin(a)."""
    tans, U = frames_along(centers, ref_hint)
    rings = []
    for i, (c, r) in enumerate(zip(centers, radii)):
        t = tans[i]; u = U[i]; v = t.cross(u).normalized()
        ru, rv = (r if isinstance(r, (tuple, list)) else (r, r))
        ring = []
        for j in range(n):
            a = 2 * math.pi * j / n
            if twist:
                th = twist(i, a)
                ca, sa = math.cos(a + th), math.sin(a + th)
            else:
                ca, sa = math.cos(a), math.sin(a)
            p = c + u * (ru * ca) + v * (rv * sa)
            if deform:
                p = deform(i, a, p, c, u, v)
            ring.append(p)
        rings.append(ring)
    return rings

def sweep_obj(name, centers, radii, n=12, mat=None, closed=True, caps=(True, True), coll=None,
              ref_hint=None, deform=None, twist=None, mats=None, recalc=True, smooth=True):
    rings = sweep_rings(centers, radii, n, ref_hint, deform, twist)
    verts, faces, uvs = loft_mesh(rings, closed=closed, cap_start=caps[0], cap_end=caps[1])
    return new_obj(name, verts, faces, uvs, mats or mat, coll=coll, recalc=recalc, smooth=smooth)

def get_bm(ob, bm=None):
    """Return a bmesh pre-loaded with ob (but not yet written back)."""
    if bm is None:
        bm = bmesh.new()
    bm.from_mesh(ob.data)
    return bm

def join_objects(objs, name, coll=None):
    """Join mesh objects into one (preserving world transforms, uv layer, material slots)."""
    bm = bmesh.new()
    all_mats = []
    for ob in objs:
        me = ob.data
        # material remap
        remap = []
        for m in me.materials:
            if m not in all_mats:
                all_mats.append(m)
            remap.append(all_mats.index(m))
        if not remap:
            all_mats_tmp = all_mats
            remap = [0]
        tmp = bmesh.new()
        tmp.from_mesh(me)
        tmp.transform(ob.matrix_world)
        uv_src = tmp.loops.layers.uv.active
        # ensure destination uv layer exists
        uv_dst = bm.loops.layers.uv.verify()
        vmap = {}
        for v in tmp.verts:
            nv = bm.verts.new(v.co)
            vmap[v.index] = nv
        bm.verts.ensure_lookup_table()
        for f in tmp.faces:
            try:
                nf = bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                continue
            nf.smooth = True
            nf.material_index = remap[f.material_index] if f.material_index < len(remap) else 0
            if uv_src is not None:
                for l_src, l_dst in zip(f.loops, nf.loops):
                    l_dst[uv_dst].uv = l_src[uv_src].uv
        tmp.free()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in all_mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    return ob

def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    return ob

def add_subsurf(ob, levels=2, render_levels=None):
    m = ob.modifiers.new("Subsurf", 'SUBSURF')
    m.levels = levels
    m.render_levels = render_levels or levels
    m.subdivision_type = 'CATMULL_CLARK'
    return m

def add_solidify(ob, thickness=0.012, offset=-1.0):
    m = ob.modifiers.new("Solidify", 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    m.use_even_offset = True
    m.use_rim = True
    return m

def add_bevel(ob, width=0.004, segments=2, angle=0.6):
    m = ob.modifiers.new("Bevel", 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = 'ANGLE'
    m.angle_limit = angle
    return m

def add_edge_split(ob, angle=0.7):
    m = ob.modifiers.new("Split", 'EDGE_SPLIT')
    m.split_angle = angle
    return m

def add_weld(ob, dist=0.0008):
    m = ob.modifiers.new("Weld", 'WELD')
    m.merge_threshold = dist
    return m

def set_uv_from_xyz(ob, mode='cyl'):
    """Simple fallback UVs (cylindrical around Z or smart box) for any mesh lacking a good UV map."""
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            if mode == 'cyl':
                u = (math.atan2(v.x, v.y) / (2 * math.pi)) % 1.0
                w = v.z
            else:
                u, w = v.x, v.z
            uv[li].uv = (u, w)

def add_torus_bm(bm, center, axis, R, r, seg_major=24, seg_minor=10, mat_index=0, squash=1.0, arc=1.0):
    """Add a torus (or arc) to bmesh with given axis (normal) and center."""
    axis = Vector(axis).normalized()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = (ref - axis * ref.dot(axis)).normalized()
    v = axis.cross(u).normalized()
    center = Vector(center)
    rings = []
    for i in range(seg_major + 1):
        a = 2 * math.pi * arc * i / seg_major
        radial = u * math.cos(a) + v * math.sin(a)
        ring = []
        for j in range(seg_minor):
            b = 2 * math.pi * j / seg_minor
            p = center + radial * (R + r * math.cos(b)) + axis * (r * math.sin(b) * squash)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for i in range(seg_major):
        for j in range(seg_minor):
            j2 = (j + 1) % seg_minor
            try:
                f = bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]))
                f.material_index = mat_index
                f.smooth = True
            except ValueError:
                pass
    return rings

def add_uvsphere_bm(bm, center, rx, ry=None, rz=None, segs=20, rings=12, mat_index=0, rot=None):
    ry = rx if ry is None else ry
    rz = rx if rz is None else rz
    center = Vector(center)
    grid = []
    for i in range(rings + 1):
        th = math.pi * i / rings
        row = []
        for j in range(segs):
            ph = 2 * math.pi * j / segs
            p = Vector((rx * math.sin(th) * math.cos(ph), ry * math.sin(th) * math.sin(ph), rz * math.cos(th)))
            if rot is not None:
                p = rot @ p
            row.append(bm.verts.new(center + p))
        grid.append(row)
    for i in range(rings):
        for j in range(segs):
            j2 = (j + 1) % segs
            a, b, c, d = grid[i][j], grid[i + 1][j], grid[i + 1][j2], grid[i][j2]
            try:
                f = bm.faces.new((a, b, c, d))
                f.material_index = mat_index
                f.smooth = True
            except ValueError:
                pass
    return grid

def add_rounded_box_bm(bm, center, size, rot=None, bevel=0.0, segs=2, mat_index=0, subdiv=0):
    """Create a box in bmesh; optionally bevelled via bmesh.ops.bevel. Returns created faces."""
    cx, cy, cz = center
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    pts = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
           (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    vs = []
    for p in pts:
        v = Vector(p)
        if rot is not None:
            v = rot @ v
        vs.append(bm.verts.new(Vector((cx, cy, cz)) + v))
    fs_idx = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    faces = []
    for fi in fs_idx:
        f = bm.faces.new([vs[i] for i in fi])
        f.material_index = mat_index
        faces.append(f)
    if bevel > 0:
        geom = bmesh.ops.bevel(bm, geom=faces + [e for e in bm.edges if e.verts[0] in vs and e.verts[1] in vs],
                               offset=bevel, segments=segs, profile=0.5, affect='EDGES')
        for f in geom.get('faces', []):
            f.material_index = mat_index
            f.smooth = True
    return faces

def finish_bm(bm, name, mats, coll=None, smooth=True, recalc=True, uvs_mode=None):
    me = bpy.data.meshes.new(name)
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    if not isinstance(mats, (list, tuple)):
        mats = [mats]
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if uvs_mode:
        set_uv_from_xyz(ob, uvs_mode)
    return ob

# ======================================================================================
#  HERO TRAVELER  — landmarks (Blender coords: +Y = forward/facing, +Z = up, -X = character LEFT)
#  glTF export (-Y_blender -> +Z_gltf; +Y_blender -> -Z_gltf) => hero faces -Z in glTF/Three.js
# ======================================================================================
Z_HIP = 0.94; Z_WAIST = 1.05; Z_CHEST = 1.30; Z_SHOULDER = 1.44; Z_NECK = 1.49
Z_EYE = 1.60; Z_CROWN = 1.72; Z_HOOD_TIP = 1.88

# left-side landmarks (x negative); right side = mirror x
SH_L = V(-0.185, 0.000, 1.425)
EL_L = V(-0.262, 0.014, 1.150)
WR_L = V(-0.292, 0.074, 0.902)
HIP_L = V(-0.098, 0.000, 0.94)
KNEE_L = V(-0.105, 0.016, 0.50)
ANK_L = V(-0.105, -0.008, 0.105)
TOE_L = V(-0.100, 0.165, 0.035)

def LM(side):
    """Landmarks for a body side: 'L' = character left = -X, 'R' = +X."""
    s = -1.0 if side == 'L' else 1.0
    return {
        's': s,
        'SH': Vector((s * 0.180, 0.000, 1.388)),
        'EL': Vector((s * 0.252, 0.014, 1.150)),
        'WR': Vector((s * 0.282, 0.074, 0.902)),
        'HIP': Vector((s * 0.098, 0.000, 0.94)),
        'KNEE': Vector((s * 0.105, 0.016, 0.50)),
        'ANK': Vector((s * 0.105, -0.008, 0.105)),
        'TOE': Vector((s * 0.100, 0.165, 0.035)),
    }

# --------------------------------------------------------------------------------------
#  Body_Tunic
# --------------------------------------------------------------------------------------
TUNIC_KEYS = [  # z, rx, ry, yoff, fold_amp
    (0.775, 0.220, 0.170, 0.004, 0.030),
    (0.820, 0.212, 0.164, 0.004, 0.027),
    (0.900, 0.192, 0.148, 0.002, 0.019),
    (0.980, 0.166, 0.132, 0.000, 0.012),
    (1.040, 0.150, 0.122, 0.000, 0.008),
    (1.060, 0.148, 0.120, 0.000, 0.007),
    (1.120, 0.151, 0.121, 0.002, 0.007),
    (1.220, 0.165, 0.129, 0.006, 0.006),
    (1.310, 0.175, 0.133, 0.008, 0.005),
    (1.375, 0.179, 0.119, 0.004, 0.004),
    (1.425, 0.150, 0.092, 0.000, 0.003),
    (1.465, 0.090, 0.072, -0.005, 0.000),
    (1.500, 0.050, 0.046, -0.007, 0.000),
]

def tunic_prof(z):
    r = hermite_profile(TUNIC_KEYS, [z])[0]
    return r  # rx, ry, yoff, amp

def torso_pt(z, a, out=0.0, fold=True):
    rx, ry, yoff, amp = tunic_prof(z)
    f = 0.0
    if fold and amp > 0:
        f = amp * (0.55 * math.sin(5 * a + 1.3 + 2.2 * z) + 0.35 * math.sin(8 * a + 2.2 - 1.5 * z) + 0.45 * math.sin(3 * a + 0.5))
    rx += f + out; ry += f + out
    return Vector((rx * math.sin(a), yoff + ry * math.cos(a), z))

def build_tunic(coll):
    mat_t = mat("Mat_Tunic", "#efe4cf")
    # ---- main tunic body loft
    N = 56
    zs = linspace(0.775, 1.500, 34)
    zs = [0.775, 0.780] + zs[1:]
    rings = []
    for i, z in enumerate(zs):
        rx, ry, yoff, amp = tunic_prof(z)
        hemf = smoothstep(1.0, 0.78, z)
        ring = []
        for j in range(N):
            a = 2 * math.pi * j / N
            f = amp * (0.55 * math.sin(5 * a + 1.3 + 2.2 * z) + 0.35 * math.sin(8 * a + 2.2 - 1.5 * z) + 0.45 * math.sin(3 * a + 0.5))
            # hem drape ripple (vertical folds strongest at hem)
            f += hemf * 0.010 * math.sin(9 * a + 0.7 + 3.0 * (z - 0.78))
            x = (rx + f) * math.sin(a)
            y = yoff + (ry + f) * math.cos(a)
            # slight front placket ridge
            aa = math.atan2(math.sin(a), math.cos(a))
            ridge = math.exp(-(aa / 0.16) ** 2) * smoothstep(1.48, 1.38, z) * smoothstep(0.80, 0.95, z)
            y += ridge * 0.010
            zz = z + hemf * 0.010 * math.sin(4 * a + 0.4)
            ring.append(Vector((x, y, zz)))
        rings.append(ring)
    v, f, uv = loft_mesh(rings, closed=True, v_start=0.0, v_end=1.0)
    body = new_obj("TunicBody_tmp", v, f, uv, mat_t, coll=coll)

    parts = [body]
    # ---- draped V-overlap lapels (left crosses over right)
    def lapel(side, pts, width0, width1):
        cs = catmull_rom(pts, 6)
        n = len(cs)
        rings = []
        cols = 6
        for i, c in enumerate(cs):
            t = i / (n - 1)
            # outward direction at point
            a_c = math.atan2(c.x, c.y)
            z_c = c.z
            # tangent in surface param space approximated from neighbours
            t2 = cs[min(i + 1, n - 1)] - cs[max(i - 1, 0)]
            out = Vector((math.sin(a_c), math.cos(a_c), 0.15)).normalized()
            across = t2.cross(out)
            if across.length < 1e-6:
                across = Vector((1, 0, 0))
            across.normalize()
            wdt = lerp(width0, width1, t) * (0.55 + 0.45 * math.sin(math.pi * clamp(t * 1.2, 0, 1)) ** 0.5)
            ring = []
            for j in range(cols + 1):
                s = (j / cols - 0.5) * 2  # -1..1
                p = c + across * (s * wdt * 0.5) + out * (0.010 + 0.006 * (1 - s * s))
                ring.append(p)
            rings.append(ring)
        vv, ff, uvv = loft_mesh(rings, closed=False)
        ob = new_obj("Lapel_tmp", vv, ff, uvv, mat_t, coll=coll)
        add_solidify(ob, 0.010, offset=0.0)
        apply_modifiers(ob)
        return ob

    # left lapel (over): from left shoulder down to right-of-centre waist
    pL = [torso_pt(1.475, -0.42, 0.004, False), torso_pt(1.40, -0.34, 0.010, False), torso_pt(1.31, -0.20, 0.012, False),
          torso_pt(1.22, -0.06, 0.012, False), torso_pt(1.12, 0.06, 0.010, False), torso_pt(1.04, 0.13, 0.008, False)]
    # right lapel (under): from right shoulder to left-of-centre waist
    pR = [torso_pt(1.475, 0.42, 0.002, False), torso_pt(1.40, 0.34, 0.006, False), torso_pt(1.31, 0.20, 0.007, False),
          torso_pt(1.22, 0.06, 0.006, False), torso_pt(1.13, -0.06, 0.004, False), torso_pt(1.06, -0.12, 0.002, False)]
    parts.append(lapel('L', pL, 0.050, 0.060))
    parts.append(lapel('R', pR, 0.050, 0.055))

    # ---- sleeves (fitted, gathered at the elbows)
    for side in ('L', 'R'):
        lm = LM(side)
        sh, el = lm['SH'], lm['EL']
        d = (el - sh).normalized()
        cs = []
        rad = []
        keys = [  # t along shoulder->elbow(+), ru, rv, gather
            (-0.030, 0.040, 0.046, 0.0),
            (0.04, 0.047, 0.052, 0.0),
            (0.20, 0.052, 0.054, 0.002),
            (0.45, 0.052, 0.054, 0.003),
            (0.78, 0.049, 0.051, 0.004),
            (0.97, 0.053, 0.055, 0.007),
            (1.05, 0.057, 0.059, 0.008),
            (1.12, 0.049, 0.051, 0.005),
            (1.18, 0.037, 0.040, 0.001),
        ]
        L = (el - sh).length
        ts = linspace(-0.030, 1.19, 20)
        pr = hermite_profile(keys, ts)
        for t, (ru, rv, ga) in zip(ts, pr):
            cs.append(sh + d * (t * L))
            rad.append((ru, rv))
        def sdef(ii, a, p, c, u, v, _pr=pr, _rad=rad):
            ga = _pr[ii][2]
            k = 1.0 + ga / max(_rad[ii][0], 1e-4) * (math.sin(5 * a + ii * 0.55) * 0.8 + math.sin(3 * a - ii * 0.4) * 0.5)
            off = p - c
            return c + off * k
        rings = sweep_rings(cs, rad, n=20, ref_hint=Vector((0, 1, 0)), deform=sdef)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("Sleeve_tmp", v_, f_, uv_, mat_t, coll=coll))

    ob = join_objects(parts, "Body_Tunic", coll=coll)
    return ob

# --------------------------------------------------------------------------------------
#  Body_Trousers
# --------------------------------------------------------------------------------------
def build_trousers(coll):
    mt = mat("Mat_Trousers", "#b8a58e")
    parts = []
    # pelvis / seat
    N = 36
    keys = [  # z, rx, ry, yoff, amp
        (0.840, 0.150, 0.118, -0.004, 0.008),
        (0.870, 0.168, 0.126, -0.004, 0.006),
        (0.920, 0.172, 0.128, -0.002, 0.004),
        (0.980, 0.158, 0.122, 0.000, 0.003),
        (1.035, 0.140, 0.112, 0.000, 0.0),
    ]
    zs = linspace(0.840, 1.035, 10)
    prof = hermite_profile(keys, zs)
    rings = []
    for z, (rx, ry, yoff, amp) in zip(zs, prof):
        rings.append(ellipse_ring(0, yoff, z, rx, ry, N,
                                  deform=lambda a, p, j, amp=amp, z=z: Vector((p.x + amp * math.sin(4 * a + 1) * math.sin(a), p.y + amp * math.sin(5 * a) * math.cos(a), p.z))))
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("Pelvis_tmp", v_, f_, uv_, mt, coll=coll))

    # legs
    for side in ('L', 'R'):
        lm = LM(side)
        hip, knee, ank = lm['HIP'], lm['KNEE'], lm['ANK']
        N = 28
        # leg centreline: hip -> knee -> calf(top of boot)
        top = hip + Vector((0, 0, 0.02))
        bot = Vector((knee.x, -0.002, 0.438))
        pts_raw = [top + Vector((0, 0, 0.02)), hip + (knee - hip) * 0.33, hip + (knee - hip) * 0.66, knee, knee + (bot - knee) * 0.5, bot, bot - Vector((0, 0, 0.025))]
        cs = catmull_rom(pts_raw, 5)
        Ltot = len(cs) - 1
        keys = [  # s (0..1 along), rx, ry, fold
            (0.00, 0.088, 0.100, 0.004),
            (0.12, 0.092, 0.100, 0.006),
            (0.30, 0.085, 0.093, 0.006),
            (0.42, 0.079, 0.085, 0.007),
            (0.48, 0.076, 0.082, 0.010),
            (0.56, 0.075, 0.079, 0.011),
            (0.64, 0.060, 0.063, 0.005),
            (0.74, 0.050, 0.052, 0.003),
            (0.86, 0.045, 0.046, 0.002),
            (1.00, 0.038, 0.040, 0.0),
        ]
        ss = [i / Ltot for i in range(Ltot + 1)]
        prof = hermite_profile(keys, ss)
        rings = []
        for i, c in enumerate(cs):
            rx, ry, fa = prof[i]
            s = ss[i]
            ring = []
            for j in range(N):
                a = 2 * math.pi * j / N
                # knee creases: horizontal wrinkle rings around s=0.72..0.86
                kn = math.exp(-((s - 0.525) / 0.055) ** 2)
                f = fa * math.sin(6 * a + s * 9.0)
                f += kn * 0.006 * math.sin(s * 95.0 + 0.8 * math.sin(a))
                # back-of-knee pinch & front bulge
                front = max(0.0, math.cos(a))
                back = max(0.0, -math.cos(a))
                f += kn * (0.006 * front - 0.008 * back)
                x = c.x + (rx + f) * math.sin(a)
                y = c.y + (ry + f) * math.cos(a)
                ring.append(Vector((x, y, c.z)))
            rings.append(ring)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("Leg_tmp", v_, f_, uv_, mt, coll=coll))
    ob = join_objects(parts, "Body_Trousers", coll=coll)
    return ob

# --------------------------------------------------------------------------------------
#  Boots_Wrapped
# --------------------------------------------------------------------------------------
BOOT_KEYS = [  # z, rx, ry, yoff
    (0.085, 0.060, 0.072, -0.002),
    (0.130, 0.058, 0.064, -0.004),
    (0.200, 0.062, 0.068, -0.006),
    (0.300, 0.070, 0.076, -0.004),
    (0.360, 0.075, 0.081, -0.002),
    (0.420, 0.079, 0.085, 0.000),
    (0.456, 0.081, 0.087, 0.002),
    (0.474, 0.076, 0.082, 0.002),
]

def boot_prof(z):
    return hermite_profile(BOOT_KEYS, [z])[0]

def build_boots(coll):
    mb = mat("Mat_LeatherBoot", "#9c7b5c")
    md = mat("Mat_LeatherDark", "#5b4030")
    parts = []
    for side in ('L', 'R'):
        lm = LM(side); s = lm['s']
        cx = lm['ANK'].x
        # ---- shaft
        N = 26
        zs = linspace(0.085, 0.474, 17)
        prof = hermite_profile(BOOT_KEYS, zs)
        rings = []
        for z, (rx, ry, yoff) in zip(zs, prof):
            def dfm(a, p, j, z=z, cx=cx):
                # ankle crease folds + front shin ridge
                crease = 0.0
                if z < 0.20:
                    crease = 0.007 * math.exp(-((z - 0.125) / 0.03) ** 2) * math.sin(3 * a + 0.6)
                f = crease + 0.0022 * math.sin(5 * a + z * 22.0)
                fx = math.sin(a); fy = math.cos(a)
                return Vector((cx + (p.x - cx) + f * fx * 1.0, yoff + (p.y - yoff) + f * fy, p.z))
            rings.append(ellipse_ring(cx, yoff, z, rx, ry, N, deform=dfm))
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=False)
        parts.append(new_obj("BootShaft_tmp", v_, f_, uv_, mb, coll=coll))

        # ---- foot (anatomical, splayed slightly outward)
        fkeys = [  # y, halfwidth, height(top z), x-shift of centre
            (-0.092, 0.020, 0.070, 0.000),
            (-0.076, 0.041, 0.112, 0.000),
            (-0.035, 0.050, 0.135, 0.000),
            (0.020, 0.055, 0.118, 0.000),
            (0.070, 0.061, 0.084, 0.002),
            (0.118, 0.061, 0.064, 0.006),
            (0.158, 0.056, 0.054, 0.010),
            (0.188, 0.042, 0.046, 0.014),
            (0.206, 0.020, 0.036, 0.017),
        ]
        ys = linspace(-0.092, 0.206, 22)
        prof = hermite_profile(fkeys, ys)
        rings = []
        for y, (w, h, xs) in zip(ys, prof):
            ring = []
            for j in range(18):
                a = 2 * math.pi * j / 18
                sx = math.sin(a)
                cz_ = (0.5 - 0.5 * math.cos(a))
                x = cx + s * xs + w * sx
                z = 0.016 + h * (cz_ ** 0.72)
                # toe box slight ridge
                ring.append(Vector((x, y, z)))
            rings.append(ring)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("BootFoot_tmp", v_, f_, uv_, mb, coll=coll))

        # ---- sole (thick welt with tread, dark leather)
        skeys = [  # y, halfwidth
            (-0.100, 0.022), (-0.080, 0.046), (-0.035, 0.055), (0.020, 0.060), (0.070, 0.066),
            (0.120, 0.066), (0.160, 0.060), (0.192, 0.046), (0.216, 0.024),
        ]
        ys2 = linspace(-0.100, 0.216, 24)
        prof2 = hermite_profile(skeys, ys2)
        rings = []
        for y, (w,) in zip(ys2, prof2):
            xs = clamp((y + 0.092) / 0.298, 0, 1) * 0.017
            ring = []
            for j in range(16):
                a = 2 * math.pi * j / 16
                ca, sa = math.cos(a), math.sin(a)
                e = 0.45
                x = cx + s * xs + w * math.copysign(abs(ca) ** e, ca)
                # tread notches along the bottom
                notch = 0.0035 * (1 if (int((y + 1) * 40) % 2 == 0) else 0) if sa < 0 else 0.0
                z = 0.0135 + 0.0135 * math.copysign(abs(sa) ** e, sa) + notch
                ring.append(Vector((x, y, z)))
            rings.append(ring)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("BootSole_tmp", v_, f_, uv_, md, coll=coll))

        # ---- cross-wrap leather straps around the shaft
        wraps = [(0.132, 0.10), (0.174, -0.11), (0.216, 0.12), (0.258, -0.12), (0.300, 0.12), (0.342, -0.12), (0.382, 0.12), (0.420, 0.10)]
        for wi, (z0, tilt) in enumerate(wraps):
            rr = []
            for dz in (-0.0100, 0.0100):
                ring = []
                for j in range(N):
                    a = 2 * math.pi * j / N
                    zc = z0 + dz + tilt * 0.024 * math.sin(a + wi * 1.1) + 0.002 * math.sin(2 * a + wi)
                    rx, ry, yoff = boot_prof(clamp(zc, 0.085, 0.505))
                    f = 0.0062 + 0.0008 * math.sin(a * 9 + wi * 2.0)
                    ring.append(Vector((cx + (rx + f) * math.sin(a), yoff + (ry + f) * math.cos(a), zc)))
                rr.append(ring)
            v_, f_, uv_ = loft_mesh(rr, closed=True)
            parts.append(new_obj("BootWrap_tmp", v_, f_, uv_, md, coll=coll))

        # top rolled cuff
        ring_top = []
        ring_mid = []
        for j in range(N):
            a = 2 * math.pi * j / N
            rxm, rym, ym = boot_prof(0.452)
            fm = 0.007 + 0.002 * math.sin(5 * a + 0.5)
            ring_mid.append(Vector((cx + (rxm + fm) * math.sin(a), ym + (rym + fm) * math.cos(a), 0.450 + 0.004 * math.sin(3 * a))))
            rxt, ryt, yt = boot_prof(0.468)
            ft = 0.002
            ring_top.append(Vector((cx + (rxt + ft) * math.sin(a), yt + (ryt + ft) * math.cos(a), 0.466 + 0.003 * math.sin(3 * a))))
        rxl, ryl, yl = boot_prof(0.428)
        fl = 0.003
        ring_low = [Vector((cx + (rxl + fl) * math.sin(2 * math.pi * j / N), yl + (ryl + fl) * math.cos(2 * math.pi * j / N), 0.426 + 0.003 * math.sin(3 * 2 * math.pi * j / N))) for j in range(N)]
        rr = [ring_low, ring_mid, ring_top]
        v_, f_, uv_ = loft_mesh(rr, closed=True)
        parts.append(new_obj("BootCuff_tmp", v_, f_, uv_, mb, coll=coll))

    ob = join_objects(parts, "Boots_Wrapped", coll=coll)
    return ob

# --------------------------------------------------------------------------------------
#  Gloves_Hands   (gauntlet + palm + articulated fingers, poised to grip a tiller)
# --------------------------------------------------------------------------------------
def build_hand_parts(side, coll, m_glove, m_dark):
    lm = LM(side); s = lm['s']
    EL, WR = lm['EL'], lm['WR']
    parts = []
    d = (WR - EL).normalized()
    Lf = (WR - EL).length
    # ---- gauntlet (flared cuff -> fitted wrist)
    keys = [  # t, ru, rv, fold
        (0.00, 0.064, 0.060, 0.0),
        (0.07, 0.069, 0.065, 0.003),
        (0.14, 0.062, 0.058, 0.004),
        (0.35, 0.055, 0.051, 0.003),
        (0.62, 0.050, 0.045, 0.003),
        (0.85, 0.046, 0.039, 0.002),
        (1.00, 0.041, 0.034, 0.0),
        (1.06, 0.036, 0.030, 0.0),
    ]
    ts = linspace(0.0, 1.06, 18)
    pr = hermite_profile(keys, ts)
    cs = [EL + d * (t * Lf) for t in ts]
    rad = [(ru, rv) for (ru, rv, _) in pr]
    def gdef(i, a, p, c, u, v):
        fa = pr[i][2]
        k = 1.0 + fa / max(rad[i][0], 1e-4) * (math.sin(6 * a + i * 0.6) * 0.8 + math.sin(3 * a - i * 0.5) * 0.5)
        return c + (p - c) * k
    rings = sweep_rings(cs, rad, n=20, ref_hint=Vector((0, 1, 0)), deform=gdef)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=False)
    parts.append(new_obj("Gauntlet_tmp", v_, f_, uv_, m_glove, coll=coll))

    # cuff rolled rim (darker leather band at top of the gauntlet)
    cc = [EL + d * (t * Lf) for t in (-0.02, 0.03, 0.09)]
    rr = sweep_rings(cc, [(0.0705, 0.0665), (0.0785, 0.0745), (0.0705, 0.0665)], n=20, ref_hint=Vector((0, 1, 0)))
    v_, f_, uv_ = loft_mesh(rr, closed=True)
    parts.append(new_obj("CuffBand_tmp", v_, f_, uv_, m_dark, coll=coll))

    # ---- hand frame: n = palm normal (points toward body midline), w = across palm (toward pinky = back)
    n = Vector((-s, 0.0, 0.0))
    n = (n - d * n.dot(d)).normalized()
    w = d.cross(n).normalized()   # points backward (-Y-ish)
    # palm
    pkeys = [  # t along d from wrist, half-width, half-thickness
        (-0.010, 0.032, 0.026),
        (0.018, 0.040, 0.027),
        (0.048, 0.044, 0.025),
        (0.075, 0.044, 0.022),
        (0.092, 0.040, 0.018),
    ]
    pts_t = linspace(-0.010, 0.092, 10)
    pr = hermite_profile(pkeys, pts_t)
    rings = []
    for t, (hw, ht) in zip(pts_t, pr):
        c = WR + d * t
        ring = []
        for j in range(16):
            a = 2 * math.pi * j / 16
            ca, sa = math.cos(a), math.sin(a)
            e = 0.72
            p = c + w * (hw * math.copysign(abs(ca) ** e, ca)) + n * (ht * math.copysign(abs(sa) ** e, sa))
            # knuckle ridge on the back of the hand (palm side outward)
            ring.append(p)
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("Palm_tmp", v_, f_, uv_, m_glove, coll=coll))

    # fingers: index(0)..pinky(3) from front (-w) to back (+w)
    f_lengths = [0.070, 0.077, 0.073, 0.058]
    f_radii = [0.0112, 0.0116, 0.0110, 0.0098]
    f_curls = [(24, 52, 78), (26, 56, 82), (28, 58, 84), (30, 60, 86)]
    for fi in range(4):
        base = WR + d * 0.086 + w * ((1.5 - fi) * 0.0215) + n * 0.002
        L = f_lengths[fi]; r0 = f_radii[fi]
        ang = 0.0
        centers = [base + Vector((0, 0, 0))]
        radii = [r0 * 1.02]
        seg_len = [0.42, 0.33, 0.25]
        for si in range(3):
            ang += math.radians(f_curls[fi][si])
            # direction rotated from d toward n by ang
            dirv = (d * math.cos(ang) + n * math.sin(ang)).normalized()
            p_prev = centers[-1]
            nsteps = 3
            for q in range(1, nsteps + 1):
                centers.append(p_prev + dirv * (L * seg_len[si] * q / nsteps))
                radii.append(r0 * lerp(1.0 - si * 0.10, 1.0 - (si + 1) * 0.10, q / nsteps) * 1.0)
        # taper the tip
        radii[-1] *= 0.62
        centers.append(centers[-1] + (centers[-1] - centers[-2]).normalized() * (r0 * 0.55))
        radii.append(r0 * 0.24)
        rings = sweep_rings(centers, radii, n=10, ref_hint=w)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("Finger_tmp", v_, f_, uv_, m_glove, coll=coll))

    # thumb (opposing, on the front side -w)
    tb = WR + d * 0.028 + (-w) * 0.036 + n * 0.016
    tdir0 = (d * 0.52 - w * 0.60 + n * 0.50).normalized()
    tdir1 = (d * 0.62 - w * 0.30 + n * 0.72).normalized()
    tdir2 = (d * 0.72 - w * 0.08 + n * 0.68).normalized()
    tcent = [tb]
    trad = [0.0145]
    for dv, ln, nst in ((tdir0, 0.034, 3), (tdir1, 0.028, 3), (tdir2, 0.022, 2)):
        p0 = tcent[-1]
        for q in range(1, nst + 1):
            tcent.append(p0 + dv * (ln * q / nst))
            trad.append(lerp(0.0135, 0.0095, len(tcent) / 12.0))
    trad[-1] *= 0.6
    tcent.append(tcent[-1] + tdir2 * 0.0065)
    trad.append(0.0030)
    rings = sweep_rings(tcent, trad, n=10, ref_hint=w)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("Thumb_tmp", v_, f_, uv_, m_glove, coll=coll))
    return parts

def build_gloves(coll):
    m_glove = mat("Mat_Leather", "#8e6547")
    m_dark = mat("Mat_LeatherDark", "#5b4030")
    parts = []
    for side in ('L', 'R'):
        parts += build_hand_parts(side, coll, m_glove, m_dark)
    ob = join_objects(parts, "Gloves_Hands", coll=coll)
    return ob

# --------------------------------------------------------------------------------------
#  Ribbon / torus / period helpers
# --------------------------------------------------------------------------------------
def ribbon_rings(centers, widths, thickness, normals=None, up_hint=Vector((0, 0, 1)), twist=None, n=12):
    """Flat elliptical ribbon swept along centers. normals: per-point 'flat face' normal hints."""
    tans, U = frames_along(centers)
    rings = []
    m = len(centers)
    for i, c in enumerate(centers):
        t = tans[i]
        hint = normals[i] if normals is not None else up_hint
        nrm = hint - t * hint.dot(t)
        if nrm.length < 1e-6:
            nrm = t.orthogonal()
        nrm.normalize()
        side = t.cross(nrm).normalized()
        if twist:
            th = twist(i / max(m - 1, 1))
            side, nrm = side * math.cos(th) + nrm * math.sin(th), nrm * math.cos(th) - side * math.sin(th)
        w = widths[i] * 0.5; th_ = thickness[i] * 0.5
        ring = []
        for j in range(n):
            a = 2 * math.pi * j / n
            ca, sa = math.cos(a), math.sin(a)
            # lens-shaped cross-section (slightly rounded edges)
            ring.append(c + side * (w * ca) + nrm * (th_ * math.copysign(abs(sa) ** 0.85, sa) * (0.55 + 0.45 * (1 - abs(ca)))))
        rings.append(ring)
    return rings

def ribbon_obj(name, centers, widths, thickness, mat=None, normals=None, up_hint=Vector((0, 0, 1)), twist=None,
               caps=(True, True), coll=None, mats=None, n=12):
    rings = ribbon_rings(centers, widths, thickness, normals, up_hint, twist, n)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=caps[0], cap_end=caps[1])
    return new_obj(name, v_, f_, uv_, mats or mat, coll=coll)

def periodic_samples(keys_deg, samples=720, sigma_deg=9.0):
    xs = np.arange(samples) * 360.0 / samples
    kx = np.array([k[0] for k in keys_deg], dtype=float) % 360.0
    ky = np.array([k[1] for k in keys_deg], dtype=float)
    order = np.argsort(kx)
    kx, ky = kx[order], ky[order]
    xe = np.concatenate([kx - 360, kx, kx + 360]); ye = np.tile(ky, 3)
    y = np.interp(xs, xe, ye)
    half = int(samples * 0.25)
    k = np.exp(-0.5 * (np.arange(-half, half + 1) / (sigma_deg * samples / 360.0)) ** 2)
    k /= k.sum()
    ypad = np.concatenate([y[-half:], y, y[:half]])
    ys = np.convolve(ypad, k, mode='valid')
    return xs, ys

def wrap_pi(a):
    return math.atan2(math.sin(a), math.cos(a))

# --------------------------------------------------------------------------------------
#  Poncho_Cloak  — hero signature piece
# --------------------------------------------------------------------------------------
CLOAK_HEM_KEYS = [  # theta deg (0=front, + = character right, -=character left), hem z  (periodic)
    (0, 0.62), (50, 0.61), (100, 0.60), (120, 0.50), (145, 0.42), (170, 0.37), (185, 0.34), (205, 0.30),
    (222, 0.265), (245, 0.31), (262, 0.40), (282, 0.52), (320, 0.58),
]
CLOAK_ENV_KEYS = [  # z, rx, ry, cy   (slender sloped shoulders -> tall A-line drape)
    (0.20, 0.340, 0.300, -0.030),
    (0.45, 0.340, 0.292, -0.026),
    (0.75, 0.340, 0.280, -0.022),
    (1.00, 0.340, 0.262, -0.018),
    (1.15, 0.336, 0.248, -0.014),
    (1.26, 0.322, 0.228, -0.012),
    (1.34, 0.296, 0.208, -0.010),
    (1.40, 0.260, 0.188, -0.008),
    (1.44, 0.214, 0.164, -0.008),
    (1.462, 0.172, 0.140, -0.008),
    (1.480, 0.118, 0.106, -0.010),
    (1.492, 0.086, 0.082, -0.010),
    (1.500, 0.070, 0.068, -0.010),
]
CLOAK_EDGE_KEYS = [  # v, a0_deg (right-front edge), a1_deg (left-front edge; mirrored)
    (0.00, 104.0, 102.0),
    (0.30, 102.0, 100.0),
    (0.55, 100.0, 98.0),
    (0.74, 96.0, 94.0),
    (0.86, 79.0, 77.0),
    (0.94, 62.0, 60.0),
    (1.00, 55.0, 55.0),
]

_CLOAK_HEM_CACHE = None
def cloak_hem(a):
    global _CLOAK_HEM_CACHE
    if _CLOAK_HEM_CACHE is None:
        _, _CLOAK_HEM_CACHE = periodic_samples(CLOAK_HEM_KEYS, samples=720, sigma_deg=6.0)
    deg = (math.degrees(a) % 360.0) / 360.0 * 720.0
    i0 = int(deg) % 720; i1 = (i0 + 1) % 720
    fr = deg - int(deg)
    return float(_CLOAK_HEM_CACHE[i0] * (1 - fr) + _CLOAK_HEM_CACHE[i1] * fr)

def cloak_edge_deg(v):
    """Angular span [a0, a1] (degrees, a1 > a0 going through the back) of the cape at row v."""
    a0, a1 = hermite_profile(CLOAK_EDGE_KEYS, [clamp(v, 0.0, 1.0)])[0]
    a0 = clamp(a0, 40.0, 178.0); a1 = clamp(a1, 40.0, 178.0)
    return a0, 360.0 - a1

def cloak_surface(a, v):
    """Cape mid-surface. a: angle (0=front, +=character right, -=left). v: 0 hem -> 1 collar."""
    hz = cloak_hem(a)
    z_raw = lerp(hz, 1.500, v)
    rx, ry, cy = hermite_profile(CLOAK_ENV_KEYS, [clamp(z_raw, 0.20, 1.50)])[0]
    a_v = smoothstep(0.985, 0.76, v) * (0.36 + 0.64 * smoothstep(0.04, 0.42, v))
    leftback = math.exp(-((wrap_pi(a - math.radians(-142.0))) / 0.72) ** 2)
    backness = 0.5 - 0.5 * math.cos(a)
    low = (1.0 - v) ** 1.25
    sweep_ph = 1.15 * low * (0.5 + 0.5 * math.sin(a * 2.0 + 0.5))
    fold = (0.072 * math.sin(9 * a + sweep_ph * 2.2 + 0.4)
            + 0.048 * math.sin(14 * a - sweep_ph * 1.4 + 1.7)
            + 0.028 * math.sin(5 * a + 0.9 - sweep_ph)
            + 0.028 * (2.0 * abs(math.sin(11 * a + 0.6 - sweep_ph * 0.8)) - 1.0)
            + 0.013 * math.sin(21 * a + 2.3))
    fold *= a_v * smoothstep(1.47, 1.30, z_raw)
    # pleats: only outward on the chest/shoulders, and never inward in the arm drape zone (arms hang inside)
    armzone = smoothstep(0.70, 0.50, abs(math.cos(a)))
    arm_guard = armzone * smoothstep(0.70, 0.86, z_raw) * (1.0 - smoothstep(1.40, 1.48, z_raw))
    in_scale = (0.03 + 0.97 * smoothstep(1.22, 0.88, z_raw)) * (1.0 - 0.93 * arm_guard)
    if fold < 0:
        fold *= in_scale
    dz = a_v * 0.022 * math.sin(7 * a + 0.8) + a_v * 0.013 * math.sin(12 * a + 2.0)
    ext = 1.0 + low * (0.17 * leftback + 0.075 * backness + 0.02 * abs(math.sin(a)))
    ext += 0.026 * (abs(math.sin(a)) ** 2.0) * smoothstep(1.22, 1.38, z_raw)
    px = (rx * ext + fold) * math.sin(a)
    py = cy + (ry * ext + fold) * math.cos(a)
    pz = z_raw + dz
    drift = (1.0 - v) ** 1.7
    px += drift * (-0.080 * leftback - 0.022 * backness)
    py += drift * (-0.085 * leftback - 0.050 * backness)
    return Vector((px, py, pz))

def build_cloak(coll):
    m_cloak = mat("Mat_Cloak", "#81a69e")
    N_U = 66; N_V = 26
    vs = linspace(0.0, 1.0, N_V)  # v=0 hem -> v=1 collar
    rings = []
    for v in vs:
        a0, a1 = cloak_edge_deg(v)
        ring = []
        for ju in range(N_U + 1):
            s_ = ju / N_U
            a = math.radians(lerp(a0, a1, s_))
            p_ = cloak_surface(a, v)
            # round the front shoulder corners: tuck the outer edge columns softly toward the collar
            edge_t = smoothstep(0.78, 0.97, v) * (smoothstep(0.16, 0.0, s_) + smoothstep(0.84, 1.0, s_))
            if edge_t > 0.0:
                p_ = p_.lerp(Vector((0.0, -0.012, 1.50)), 0.15 * edge_t)
                p_.z += 0.008 * edge_t
            ring.append(p_)
        rings.append(ring)
    # open sheet: u=0 right-front edge -> u=1 left-front edge; UV u across, v=0 along the whole hem, v=1 at collar
    v_, f_, uv_ = loft_mesh(rings, closed=False, v_start=0.0, v_end=1.0, u_range=(0.0, 1.0))
    ob = new_obj("Poncho_Cloak", v_, f_, uv_, m_cloak, coll=coll)
    # cloth thickness (inward) + Catmull-Clark smoothing -> finished rim along hem and both front edges
    add_solidify(ob, 0.012, offset=-1.0)
    add_subsurf(ob, 1)
    apply_modifiers(ob)
    log("Poncho_Cloak verts", len(ob.data.vertices), "polys", len(ob.data.polygons))
    return ob

# --------------------------------------------------------------------------------------
#  Scarf_Terracotta  (+ Scarf_Ribbon_1 / Scarf_Ribbon_2)
# --------------------------------------------------------------------------------------
def scarf_torus_rings(cx, cy, cz, rx, ry, tube_r, tube_rz, tilt=0.0, tilt_ph=0.0, n_major=50, n_minor=12,
                      fold=0.16, gather=0.22, seed=0.0, sag=0.0):
    rings = []
    for i in range(n_major + 1):
        a = 2 * math.pi * (i % n_major) / n_major
        zc = cz + tilt * math.sin(a + tilt_ph) - sag * max(0.0, math.cos(a)) ** 2
        c = Vector((cx + rx * math.sin(a), cy + ry * math.cos(a), zc))
        out = Vector((math.sin(a) * ry, math.cos(a) * rx, 0.0)).normalized()
        up = Vector((0, 0, 1))
        g = 1.0 + gather * (0.55 * math.sin(4 * a + seed) + 0.35 * math.sin(7 * a + 1.3 + seed * 2) + 0.25 * math.sin(2 * a + 0.5))
        ring = []
        for j in range(n_minor):
            b = 2 * math.pi * j / n_minor
            rr = 1.0 + fold * (0.6 * math.sin(3 * b + 2.0 * a + seed) + 0.45 * math.sin(2 * b - 1.3 * a + 0.7) + 0.3 * math.sin(5 * b + a))
            p = c + out * (tube_r * g * math.cos(b) * rr) + up * (tube_rz * g * math.sin(b) * rr)
            ring.append(p)
        rings.append(ring)
    return rings

def build_scarf_neck(coll):
    m_scarf = mat("Mat_Scarf", "#d47456")
    parts = []
    # three stacked soft loops wrapping the neck (bottom widest)
    loops = [
        dict(cz=1.458, rx=0.128, ry=0.121, tube_r=0.031, tube_rz=0.025, tilt=0.010, tilt_ph=0.6, fold=0.24, gather=0.22, seed=0.3, sag=0.034),
        dict(cz=1.486, rx=0.111, ry=0.105, tube_r=0.026, tube_rz=0.021, tilt=-0.008, tilt_ph=2.1, fold=0.26, gather=0.24, seed=1.7, sag=0.020),
        dict(cz=1.511, rx=0.096, ry=0.091, tube_r=0.021, tube_rz=0.018, tilt=0.006, tilt_ph=-0.8, fold=0.27, gather=0.22, seed=3.1, sag=0.012),
    ]
    for li, lp in enumerate(loops):
        rings = scarf_torus_rings(0.0, -0.010, **lp)
        v_, f_, uv_ = loft_mesh(rings, closed=True)
        ob = new_obj("ScarfLoop_tmp", v_, f_, uv_, m_scarf, coll=coll)
        add_weld(ob, 0.0006)
        apply_modifiers(ob)
        parts.append(ob)
    return parts

SCARF_RIBBON_1_CTRL = [
    (-0.072, -0.060, 1.498), (-0.150, -0.148, 1.545), (-0.250, -0.205, 1.560), (-0.345, -0.250, 1.522),
    (-0.425, -0.300, 1.452), (-0.505, -0.365, 1.448), (-0.585, -0.430, 1.512), (-0.665, -0.505, 1.535),
    (-0.740, -0.590, 1.492), (-0.795, -0.675, 1.425),
]
SCARF_RIBBON_2_CTRL = [
    (-0.076, -0.062, 1.482), (-0.165, -0.150, 1.500), (-0.270, -0.205, 1.480), (-0.370, -0.262, 1.430),
    (-0.468, -0.330, 1.408), (-0.560, -0.405, 1.438), (-0.640, -0.485, 1.452), (-0.705, -0.570, 1.412),
    (-0.750, -0.650, 1.355),
]

def build_scarf_ribbon(name, ctrl, w_start, w_max, phase, coll):
    m_scarf = mat("Mat_Scarf", "#d47456")
    cs = catmull_rom(ctrl, 8)
    n = len(cs)
    widths = []; thicks = []
    for i in range(n):
        s = i / (n - 1)
        w = lerp(w_start, w_max, smoothstep(0.0, 0.35, s)) * (1.0 - 0.30 * smoothstep(0.55, 1.0, s))
        w *= lerp(1.0, 0.22, smoothstep(0.88, 1.0, s) ** 1.3)
        widths.append(max(w, 0.016))
        thicks.append(lerp(0.011, 0.006, s))
    nrms = [Vector((0.25, -0.35, 1.0)).normalized()] * n
    def tw(s):
        return 0.95 * math.sin(s * 4.6 + phase) + 0.35 * s
    rings = ribbon_rings(cs, widths, thicks, normals=nrms, twist=tw, n=12)
    # billowing cloth waves along the ripple normal
    tans, _ = frames_along(cs)
    for i, ring in enumerate(rings):
        s = i / (n - 1)
        amp = (0.014 + 0.020 * s) * math.sin(s * 11.0 + phase * 2.0)
        c = cs[i]
        for k, p in enumerate(ring):
            off = p - c
            rings[i][k] = c + off * (1.0 + 0.22 * math.sin(s * 13.0 + phase + k))
        rings[i] = [p + Vector((0, 0, amp * (0.5 + 0.5 * math.sin(k * 1.1 + s * 9)))) for k, p in enumerate(rings[i])]
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    ob = new_obj(name, v_, f_, uv_, m_scarf, coll=coll)
    return ob

# --------------------------------------------------------------------------------------
#  Gear_Satchel_Scroll  (cross strap, belts, satchel, rolled map scroll)
# --------------------------------------------------------------------------------------
def frame_from_out(out, up=Vector((0, 0, 1))):
    out = Vector(out).normalized()
    side = up.cross(out)
    if side.length < 1e-5:
        side = Vector((1, 0, 0))
    side.normalize()
    up2 = out.cross(side).normalized()
    return Matrix((side, out, up2)).transposed()

def build_gear(coll):
    m_leather = mat("Mat_Leather", "#8e6547")
    m_dark = mat("Mat_LeatherDark", "#5b4030")
    m_brass = mat("Mat_Brass", "#c9a050")
    m_parch = mat("Mat_Parchment", "#ebe0c9")
    m_gear = mat("Mat_LeatherGear", "#8c5e3e", rough=0.58, spec=0.45, coat=0.12)
    parts = []
    extra = []

    # ---------------- waist belt (wide) + slanted thin belt
    def belt(name, zc, w, rx_off, ry_off, tilt, tilt_ph, yoff, m, cols=3):
        rr = []
        N = 48
        for dz, off in ((-w, 0.003), (0.0, 0.011), (w, 0.003)):
            ring = []
            for j in range(N):
                a = 2 * math.pi * j / N
                z = zc + dz + tilt * math.sin(a + tilt_ph)
                rx, ry, yo, _amp = tunic_prof(z)
                ring.append(Vector(((rx + rx_off + off) * math.sin(a), yoff + yo + (ry + ry_off + off) * math.cos(a), z)))
            rr.append(ring)
        v_, f_, uv_ = loft_mesh(rr, closed=True)
        ob = new_obj(name, v_, f_, uv_, m, coll=coll)
        if cols:
            pass
        return ob
    parts.append(belt("BeltWide_tmp", 1.050, 0.024, 0.010, 0.010, 0.004, 0.0, 0.0, m_gear))
    parts.append(belt("BeltSlim_tmp", 1.008, 0.013, 0.010, 0.010, 0.030, 0.35, 0.0, m_dark))

    # ---------------- belt buckle (brass frame + prong)
    bm = bmesh.new()
    c_b = torso_pt(1.050, 0.0, 0.030, False)
    add_torus_bm(bm, c_b, Vector((0, 1, 0.05)), 0.030, 0.0075, seg_major=28, seg_minor=10, mat_index=0, squash=0.55)
    add_rounded_box_bm(bm, c_b + Vector((0, 0.006, 0)), (0.008, 0.010, 0.052), bevel=0.002, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "Buckle_tmp", m_brass, coll=coll, uvs_mode='box'))

    # ---------------- front cross strap: right shoulder -> diagonal across the tunic -> tucks behind the left-hip satchel
    knots = [  # a_deg, z
        (50, 1.452), (44, 1.438), (28, 1.398), (8, 1.332), (-14, 1.256), (-33, 1.178), (-47, 1.108),
        (-55, 1.048), (-57, 0.992),
    ]
    dense = catmull_rom([Vector((math.radians(k[0]), k[1], 0)) for k in knots], 6)
    cs = []; nrms = []
    for p in dense:
        a = p.x; z = clamp(p.y, 0.9, 1.499)
        cs.append(torso_pt(z, a, 0.016, True))
        nrms.append(Vector((math.sin(a), math.cos(a), 0.0)).normalized())
    rings = ribbon_rings(cs, [0.038] * len(cs), [0.011] * len(cs), normals=nrms, n=12)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("CrossStrap_tmp", v_, f_, uv_, m_gear, coll=coll))

    # brass adjuster on the chest strap
    a_ch = math.radians(-27.0)
    c_ch = torso_pt(1.215, a_ch, 0.026, False)
    out_ch = Vector((math.sin(a_ch), math.cos(a_ch), 0.0)).normalized()
    rot_ch = frame_from_out(out_ch)
    bm = bmesh.new()
    add_rounded_box_bm(bm, c_ch, (0.050, 0.012, 0.034), rot=rot_ch, bevel=0.004, segs=2, mat_index=0)
    add_rounded_box_bm(bm, c_ch + out_ch * 0.008 + Vector((0, 0, 0.0)), (0.030, 0.010, 0.012), rot=rot_ch, bevel=0.003, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "StrapBuckle_tmp", m_brass, coll=coll, uvs_mode='box'))

    # ---------------- hip satchel on LEFT hip (slightly forward so the high cloak opening shows it)
    a_bag = math.radians(-46.0)
    c_bag0 = torso_pt(0.948, a_bag, 0.046, False)
    out_b = Vector((math.sin(a_bag), math.cos(a_bag), 0.0)).normalized()
    rot_b = frame_from_out(out_b)   # columns: side(tangent), out, up
    bag_c = c_bag0 + out_b * 0.020 + Vector((0, 0, -0.010))
    bm = bmesh.new()
    # main pouch body (soft rounded)
    add_rounded_box_bm(bm, bag_c, (0.168, 0.082, 0.158), rot=rot_b, bevel=0.030, segs=2, mat_index=0)
    # gusset / bottom bulge
    add_uvsphere_bm(bm, bag_c + rot_b @ Vector((0, 0.004, -0.062)), 0.080, 0.040, 0.034, segs=18, rings=10, mat_index=0, rot=rot_b)
    parts.append(finish_bm(bm, "SatchelBody_tmp", m_leather, coll=coll, uvs_mode='cyl'))
    # flap (curved shell hanging over the top-front)
    bm = bmesh.new()
    add_rounded_box_bm(bm, bag_c + rot_b @ Vector((0, 0.024, 0.046)), (0.176, 0.060, 0.096), rot=rot_b, bevel=0.026, segs=2, mat_index=0)
    # flap pointed lip
    add_uvsphere_bm(bm, bag_c + rot_b @ Vector((0, 0.046, 0.002)), 0.058, 0.022, 0.034, segs=16, rings=9, mat_index=0, rot=rot_b)
    flap = finish_bm(bm, "SatchelFlap_tmp", m_dark, coll=coll, uvs_mode='cyl')
    parts.append(flap)
    # brass clasp + strap loop
    bm = bmesh.new()
    add_rounded_box_bm(bm, bag_c + rot_b @ Vector((0, 0.062, -0.012)), (0.030, 0.016, 0.046), rot=rot_b, bevel=0.006, segs=2, mat_index=0)
    add_rounded_box_bm(bm, bag_c + rot_b @ Vector((0, 0.018, 0.098)), (0.050, 0.022, 0.046), rot=rot_b, bevel=0.006, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "SatchelClasp_tmp", m_brass, coll=coll, uvs_mode='box'))
    # satchel belt loops (dark leather)
    bm = bmesh.new()
    for dx in (-0.050, 0.050):
        add_torus_bm(bm, bag_c + rot_b @ Vector((dx, 0.0, 0.098)), rot_b @ Vector((1, 0, 0)), 0.020, 0.006, seg_major=16, seg_minor=8, mat_index=0, squash=1.6)
    parts.append(finish_bm(bm, "SatchelLoops_tmp", m_dark, coll=coll, uvs_mode='cyl'))

    # ---------------- rolled parchment map scroll across the lower back
    sc_z = 1.050
    _bys = []
    for adeg in linspace(160.0, 200.0, 29):
        a_ = math.radians(adeg); hz_ = cloak_hem(a_)
        _bys.append(cloak_surface(a_, clamp((sc_z - hz_) / (1.500 - hz_), 0.0, 1.0)).y)
    sc_c = Vector((0.0, min(_bys) - 0.050, sc_z))
    L = 0.38; R = 0.037
    cs_s = [sc_c + Vector((x, 0, 0)) for x in linspace(-L / 2, L / 2, 14)]
    rads = []
    for i, c in enumerate(cs_s):
        t = i / 13.0
        endf = 1.0 - 0.10 * (smoothstep(0.93, 1.0, t) + smoothstep(0.07, 0.0, t))
        rads.append((R, R * endf))
    def scroll_def(i, a, p, c, u, v):
        # spiral paper roll ridges
        k = 1.0 + 0.035 * math.sin(3 * a + i * 0.4) + 0.02 * math.sin(5 * a + 0.7)
        return c + (p - c) * k
    rings = sweep_rings(cs_s, rads, n=20, deform=scroll_def)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("Scroll_tmp", v_, f_, uv_, m_parch, coll=coll))
    # scroll end rims (rolled paper edges) + inner core + ties
    bm = bmesh.new()
    for sx in (-1, 1):
        cx_ = sc_c.x + sx * (L / 2 - 0.004)
        add_torus_bm(bm, Vector((cx_, sc_c.y, sc_c.z)), Vector((1, 0, 0)), R * 0.80, 0.0085, seg_major=24, seg_minor=8, mat_index=0)
    parts.append(finish_bm(bm, "ScrollRims_tmp", m_parch, coll=coll, uvs_mode='cyl'))
    bm = bmesh.new()
    for sx in (-1, 1):
        cx_ = sc_c.x + sx * (L / 2 - 0.002)
        add_torus_bm(bm, Vector((cx_, sc_c.y, sc_c.z)), Vector((1, 0, 0)), R * 0.42, 0.0055, seg_major=20, seg_minor=8, mat_index=0)
    parts.append(finish_bm(bm, "ScrollCore_tmp", m_dark, coll=coll, uvs_mode='cyl'))
    # twin leather ties
    bm = bmesh.new()
    for tx in (-0.105, 0.105):
        add_torus_bm(bm, Vector((sc_c.x + tx, sc_c.y, sc_c.z)), Vector((1, 0, 0)), R + 0.003, 0.0085, seg_major=28, seg_minor=10, mat_index=0, squash=1.5)
        # knot
        add_uvsphere_bm(bm, Vector((sc_c.x + tx, sc_c.y - R - 0.010, sc_c.z - 0.008)), 0.012, 0.010, 0.010, segs=12, rings=8, mat_index=0)
        add_uvsphere_bm(bm, Vector((sc_c.x + tx, sc_c.y, sc_c.z + R + 0.008)), 0.011, 0.011, 0.008, segs=12, rings=8, mat_index=0)
    parts.append(finish_bm(bm, "ScrollTies_tmp", m_dark, coll=coll, uvs_mode='cyl'))
    # ---------------- continuous bandoleer: from under the scarf at the right shoulder -> over the shoulder top ->
    # diagonally across the cape back (riding over the parchment scroll roll) -> around the left flank -> into the
    # top of the hip satchel.  Points are generated ON the cape surface (or the tunic where the cape is open), lightly
    # smoothed, and only then lifted radially by a constant stand-off + the scroll arch, so it never buries in pleats.
    bk = [  # a_deg, z  (a grows toward character-left)
        (46, 1.448), (53, 1.462), (61, 1.472), (69, 1.468), (78, 1.448), (90, 1.405), (104, 1.350), (120, 1.288),
        (138, 1.222), (155, 1.158), (170, 1.105), (184, 1.066), (198, 1.030), (214, 1.000), (232, 0.985),
        (250, 0.984), (266, 0.995), (282, 1.014), (298, 1.034), (310, 1.046),
    ]
    bk2 = catmull_rom([Vector((k[0], k[1], 0.0)) for k in bk], 6)
    def _cloak_pt(a_par, z):
        hz_ = cloak_hem(a_par)
        return cloak_surface(a_par, clamp((z - hz_) / (1.500 - hz_), 0.0, 1.0))

    def _cloak_r(theta, z):
        """Cape radius at a true POLAR angle theta (inverts the parametric angle, which differs because rx != ry)."""
        lo, hi = theta - 0.80, theta + 0.80
        for _ in range(16):
            mid = 0.5 * (lo + hi)
            pm = _cloak_pt(mid, z)
            pol = mid + wrap_pi(math.atan2(pm.x, pm.y + 0.025) - mid)
            if pol < theta:
                lo = mid
            else:
                hi = mid
        pm = _cloak_pt(0.5 * (lo + hi), z)
        return math.hypot(pm.x, pm.y + 0.025)

    ctrl2 = []; nrms2 = []; wcl = []
    r_prev = None
    for p in bk2:
        adeg = p.x; z = p.y
        a_ = math.radians(adeg); am = adeg % 360.0
        a0e, _a1e = cloak_edge_deg(clamp((z - 0.60) / 0.90, 0.0, 1.0))
        _a0l, a1l = cloak_edge_deg(clamp((z - 0.42) / 1.08, 0.0, 1.0))
        w = smoothstep(a0e - 6.0, a0e + 6.0, am) * (1.0 - smoothstep(a1l - 6.0, a1l + 6.0, am))
        out = Vector((math.sin(a_), math.cos(a_), 0.0))
        # tunic-side radius (front strap start + satchel end)
        pt_ = torso_pt(clamp(z, 0.9, 1.499), a_, 0.018, False)
        r_tunic = (pt_ - Vector((0.0, -0.025, z))).dot(out)
        # cape-side radius: taut strap bridges over pleats (max over a small angular window), never inside the cloth
        r_local = _cloak_r(a_, z)
        r_bridge = r_local
        for dd in (-0.09, -0.07, -0.05, -0.03, 0.03, 0.05, 0.07, 0.09):
            r_bridge = max(r_bridge, _cloak_r(a_ + dd, z) - 0.055 * abs(dd) / 0.09)
        r_cape = r_bridge + 0.008
        r_cape = max(r_cape, r_local + 0.008)
        r = lerp(r_tunic, r_cape, w)
        if w > 0.06:
            r = max(r, r_local + 0.007)
        # gentle 3-tap smoothing on the radius only (keeps the route exact, removes kinks)
        if r_prev is not None:
            r = 0.25 * r_prev + 0.5 * r + 0.25 * r
        r_prev = r
        pt = Vector((out.x * r, -0.025 + out.y * r, z))
        nrms2.append(out); wcl.append(w)
        ctrl2.append([pt, out, w, r_local])
    # second smoothing pass of the radius in the cape zone (now with left neighbours available)
    rs = [c[0].dot(c[1]) for c in ctrl2]
    for i in range(1, len(ctrl2) - 1):
        if ctrl2[i][2] > 0.3 and ctrl2[i - 1][2] > 0.3:
            rs[i] = 0.25 * rs[i - 1] + 0.5 * rs[i] + 0.25 * rs[i + 1]
    final = []
    for i, (pt, out, w, r_local) in enumerate(ctrl2):
        a_ = math.atan2(pt.x, pt.y + 0.02)
        r = rs[i]
        if w > 0.06:
            r = max(r, r_local + 0.007)   # never dip inside the cloth after smoothing
        bump = 0.0
        if w > 0.3:
            bx = 1.0 - smoothstep(0.13, 0.225, abs(pt.x))
            bz = math.exp(-((pt.z - sc_c.z - 0.004) / 0.066) ** 2)
            bump = 0.106 * bx * bz
        final.append(Vector((out.x * (r + bump), -0.025 + out.y * (r + bump), pt.z)))
    ctrl2 = final
    rings = ribbon_rings(ctrl2, [0.036] * len(ctrl2), [0.011] * len(ctrl2), normals=nrms2, n=12)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    extra.append(new_obj("Cloak_Back_Strap", v_, f_, uv_, m_gear, coll=coll))
    # two leather hanger loops tying the scroll roll up to the bandoleer
    for tx in (-0.105, 0.105):
        xt = sc_c.x + tx
        sp = min(ctrl2, key=lambda q: abs(q.x - xt) + (0.0 if q.z > sc_c.z - 0.02 else 0.4))
        cs_h = [sp + Vector((0, 0.003, 0.008)),
                Vector((xt, lerp(sp.y, sc_c.y - 0.010, 0.55), lerp(sp.z, sc_c.z + R + 0.010, 0.50))),
                Vector((xt, sc_c.y - 0.004, sc_c.z + R + 0.012)),
                Vector((xt, sc_c.y + 0.004, sc_c.z + R + 0.002))]
        ch_pts = catmull_rom(cs_h, 4)
        rings = ribbon_rings(ch_pts, [0.026] * len(ch_pts), [0.008] * len(ch_pts), up_hint=Vector((0, 0.25, 1)), n=10)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("ScrollHanger_tmp", v_, f_, uv_, m_dark, coll=coll))

    return parts, extra

# --------------------------------------------------------------------------------------
#  Head / porcelain half-mask / brass goggles / hair / hood-hat
# --------------------------------------------------------------------------------------
HEAD_KEYS = [  # z, rx, ry, yoff  (slender elongated skull + exposed neck column down to the collarbone)
    (1.408, 0.064, 0.066, -0.016),
    (1.440, 0.057, 0.059, -0.012),
    (1.472, 0.053, 0.055, -0.008),
    (1.498, 0.050, 0.052, -0.004),
    (1.520, 0.051, 0.058, 0.003),
    (1.540, 0.056, 0.070, 0.011),
    (1.562, 0.063, 0.082, 0.017),
    (1.586, 0.069, 0.090, 0.018),
    (1.606, 0.073, 0.094, 0.015),
    (1.630, 0.075, 0.096, 0.012),
    (1.654, 0.076, 0.097, 0.010),
    (1.678, 0.074, 0.095, 0.006),
    (1.700, 0.066, 0.086, 0.002),
    (1.716, 0.051, 0.066, -0.002),
    (1.727, 0.030, 0.038, -0.004),
    (1.733, 0.010, 0.012, -0.004),
]

def head_base(z, a):
    rx, ry, yoff = hermite_profile(HEAD_KEYS, [clamp(z, 1.408, 1.733)])[0]
    return Vector((rx * math.sin(a), yoff + ry * math.cos(a), z)), rx, ry, yoff

def head_pt(z, a, out=0.0):
    p, rx, ry, yoff = head_base(z, a)
    # slight elliptical normal
    nrm = Vector((math.sin(a) / max(rx, 1e-4), math.cos(a) / max(ry, 1e-4), 0.0))
    if nrm.length > 1e-6:
        nrm.normalize()
    # facial sculpt offsets along the normal
    face = smoothstep(0.35, 0.95, math.cos(a))
    brow = 0.0050 * math.exp(-((z - 1.630) / 0.012) ** 2) * math.exp(-(a / 0.85) ** 2)
    cheek = 0.0045 * math.exp(-((z - 1.594) / 0.022) ** 2) * math.exp(-((abs(a) - 0.80) / 0.38) ** 2)
    chin = 0.0070 * math.exp(-((z - 1.552) / 0.020) ** 2) * math.exp(-(a / 0.42) ** 2)
    hollow = -0.0035 * math.exp(-((z - 1.575) / 0.020) ** 2) * math.exp(-((abs(a) - 1.05) / 0.30) ** 2)
    temple = -0.0030 * math.exp(-((z - 1.648) / 0.022) ** 2) * math.exp(-((abs(a) - 1.25) / 0.35) ** 2) * 0.0
    off = out + brow + cheek + chin + hollow + temple
    return p + nrm * off

MASK_KEYS = [  # z, amax_deg, shell_off, nose_amt, top_lift
    (1.518, 36, 0.003, 0.000, 0.0),
    (1.530, 60, 0.006, 0.011, 0.0),
    (1.546, 74, 0.009, 0.018, 0.0),
    (1.561, 81, 0.012, 0.025, 0.0),
    (1.576, 86, 0.013, 0.030, 0.0),
    (1.590, 88, 0.013, 0.031, 0.000),
    (1.604, 88, 0.012, 0.023, 0.002),
    (1.616, 85, 0.008, 0.011, 0.004),
    (1.627, 79, 0.003, 0.002, 0.007),
]

def mask_point(z, amax_deg, shell, nose, lift, a):
    zz = z + lift * math.exp(-(a / 0.30) ** 2)
    base = head_pt(zz, a, 0.0)
    off = shell + nose * math.exp(-(abs(a) / 0.21) ** 1.25)
    # gentle cheek plane facet for the porcelain angularity
    off += 0.0035 * math.exp(-((abs(a) - 0.55) / 0.28) ** 2) * math.exp(-((zz - 1.592) / 0.030) ** 2)
    # push mostly forward, a little sideways
    fx = math.sin(a); fy = math.cos(a)
    return Vector((base.x + off * 0.55 * fx, base.y + off * (0.45 + 0.55 * max(0.0, fy)), base.z))

def build_head_mask(coll):
    m_skin = mat("Mat_Skin", "#e6bfa3")
    m_porc = mat("Mat_Porcelain", "#f3ece0")
    m_eye = mat("Mat_Eye", "#2e211b")
    m_dark = mat("Mat_LeatherDark", "#5b4030")
    parts = []
    # ---------------- anatomical head
    N = 44
    zs = linspace(1.408, 1.733, 40)
    rings = []
    for z in zs:
        ring = []
        for j in range(N):
            a = 2 * math.pi * j / N
            ring.append(head_pt(z, a))
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=True, v_start=0.0, v_end=1.0)
    head = new_obj("Head_tmp", v_, f_, uv_, m_skin, coll=coll)
    parts.append(head)

    # eyeballs
    bm = bmesh.new()
    for sx in (-1, 1):
        add_uvsphere_bm(bm, Vector((sx * 0.034, 0.090, 1.604)), 0.0158, 0.0158, 0.0158, segs=20, rings=12, mat_index=0)
    parts.append(finish_bm(bm, "Eyes_tmp", m_eye, coll=coll, uvs_mode='cyl'))

    # ---------------- porcelain half-mask
    NA = 41
    rows = []
    for (z, amax, shell, nose, lift) in MASK_KEYS:
        row = []
        for j in range(NA):
            s = -1.0 + 2.0 * j / (NA - 1)
            a = math.radians(amax) * s
            row.append(mask_point(z, amax, shell, nose, lift, a))
        rows.append(row)
    v_, f_, uv_ = loft_mesh(rows, closed=False, v_start=0.0, v_end=1.0)
    mask = new_obj("Mask_tmp", v_, f_, uv_, m_porc, coll=coll)
    add_solidify(mask, 0.0065, offset=-1.0)
    apply_modifiers(mask)
    set_uv_from_xyz(mask, 'cyl')
    parts.append(mask)

    # ---------------- recessed side intake vents (3 slots per side)
    bm = bmesh.new()
    for sx in (-1, 1):
        for vi, vz in enumerate((1.556, 1.571, 1.586)):
            a0 = math.radians(45.0 + vi * 1.5); a1 = math.radians(63.0 + vi * 1.5)
            vb = []
            for iz, dz in enumerate((-0.0036, 0.0036)):
                line = []
                for ia in range(6):
                    a = sx * lerp(a0, a1, ia / 5.0)
                    z = vz + dz
                    # approximate mask surface offset
                    base = head_pt(z, a, 0.0)
                    shell = 0.0125
                    off = shell + 0.004
                    fx = math.sin(a); fy = math.cos(a)
                    p = Vector((base.x + off * 0.55 * fx, base.y + off * (0.45 + 0.55 * max(0.0, fy)), base.z))
                    line.append(bm.verts.new(p))
                vb.append(line)
            for ia in range(5):
                try:
                    fc = bm.faces.new((vb[0][ia], vb[0][ia + 1], vb[1][ia + 1], vb[1][ia]))
                    fc.material_index = 0; fc.smooth = True
                except ValueError:
                    pass
    vents = finish_bm(bm, "MaskVents_tmp", m_dark, coll=coll, recalc=False, uvs_mode='cyl')
    parts.append(vents)
    # thin centre seam line (subtle darker porcelain groove down the nose) -> skip; the ridge cusp reads as the seam

    ob = join_objects(parts, "Head_Face_Mask", coll=coll)
    return ob

def build_goggles(coll):
    m_brass = mat("Mat_Brass", "#c9a050")
    m_brassd = mat("Mat_BrassDark", "#8a6a34")
    m_dark = mat("Mat_LeatherDark", "#5b4030")
    m_glass = mat("Mat_GoggleGlass", "#67b3aa")
    parts = []
    lens_centers = {}
    for sx in (-1, 1):
        c = Vector((sx * 0.0385, 0.1165, 1.6065))
        n = Vector((sx * 0.20, 1.0, 0.03)).normalized()
        side = Vector((0, 0, 1)).cross(n).normalized()
        upv = n.cross(side).normalized()
        R = Matrix((side, n, upv)).transposed()
        lens_centers[sx] = (c, n, R)
        bm = bmesh.new()
        # main beveled brass rim, outer slim ring, inner retaining ring
        add_torus_bm(bm, c, n, 0.0325, 0.0076, seg_major=34, seg_minor=10, mat_index=0, squash=0.92)
        add_torus_bm(bm, c - n * 0.0045, n, 0.0382, 0.0029, seg_major=30, seg_minor=7, mat_index=0)
        add_torus_bm(bm, c + n * 0.0038, n, 0.0262, 0.0023, seg_major=28, seg_minor=7, mat_index=1)
        # hinge lug on the temple side
        add_rounded_box_bm(bm, c + Vector((sx * 0.038, -0.023, 0.0)), (0.014, 0.023, 0.021), rot=R, bevel=0.004, segs=2, mat_index=0)
        parts.append(finish_bm(bm, "GoggleRim_tmp", [m_brass, m_brassd], coll=coll, uvs_mode='cyl'))
        # domed translucent lens
        bm = bmesh.new()
        add_uvsphere_bm(bm, c - n * 0.001, 0.0292, 0.0112, 0.0292, segs=24, rings=12, mat_index=0, rot=R)
        parts.append(finish_bm(bm, "GoggleLens_tmp", m_glass, coll=coll, uvs_mode='cyl'))
    # nose bridge (arched brass bar)
    bm = bmesh.new()
    ctrl = [(-0.0115, 0.115, 1.6055), (-0.006, 0.1225, 1.6135), (0.0, 0.1250, 1.6160), (0.006, 0.1225, 1.6135), (0.0115, 0.115, 1.6055)]
    cs = catmull_rom(ctrl, 4)
    rings = sweep_rings(cs, [(0.0050, 0.0058)] * len(cs), n=10, ref_hint=Vector((0, 0, 1)))
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("GoggleBridge_tmp", v_, f_, uv_, m_brass, coll=coll))
    # leather head strap wrapping the back of the head (hinge to hinge)
    cs = []; nrms = []
    K = 44
    for i in range(K + 1):
        a = math.radians(lerp(62.0, 298.0, i / K))
        p, rx, ry, yoff = head_base(1.605, a)
        out = Vector((math.sin(a) / rx, math.cos(a) / ry, 0.0)).normalized()
        cs.append(p + out * 0.0085 + Vector((0, 0, 0.004)))
        nrms.append(out)
    rings = ribbon_rings(cs, [0.024] * len(cs), [0.0075] * len(cs), normals=nrms, n=12)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("GoggleStrap_tmp", v_, f_, uv_, m_dark, coll=coll))
    # brass strap rivets
    bm = bmesh.new()
    for sx in (-1, 1):
        for (ang, zz) in [(sx * 74.0, 1.609)]:
            a = math.radians(ang)
            p, rx, ry, yoff = head_base(1.605, a)
            out = Vector((math.sin(a) / rx, math.cos(a) / ry, 0.0)).normalized()
            add_uvsphere_bm(bm, p + out * 0.0135 + Vector((0, 0, 0.004)), 0.0052, 0.0052, 0.0052, segs=12, rings=8, mat_index=0)
    parts.append(finish_bm(bm, "GoggleRivets_tmp", m_brass, coll=coll, uvs_mode='cyl'))
    ob = join_objects(parts, "Goggles_Brass", coll=coll)
    return ob

# ---------------- Hair locks  (sculpted, layered chestnut locks framing cheeks/temples and sweeping to the nape)
# Each lock is authored in head-spherical terms: (a_deg, z, out) — a_deg: 0 = front, + = character right, - = left;
# `out` is the radial offset from the skull so every clump hugs the face and flows down naturally.
def hair_ctrl(pts):
    out = []
    for (adeg, z, o) in pts:
        a = math.radians(adeg)
        p, rx, ry, yoff = head_base(z, a)
        nrm = Vector((math.sin(a) / max(rx, 1e-4), math.cos(a) / max(ry, 1e-4), 0.0)).normalized()
        out.append(p + nrm * o)
    return out

HAIR_LOCKS_L = [  # character LEFT (-X): long layered locks framing the cheek + sweeping behind the ear to the nape
    ([(-46, 1.672, 0.010), (-50, 1.642, 0.016), (-55, 1.608, 0.022), (-62, 1.578, 0.032), (-72, 1.550, 0.042)], 0.048, 0.010, 0.025, 0.20),
    ([(-60, 1.670, 0.010), (-66, 1.636, 0.018), (-73, 1.602, 0.026), (-82, 1.572, 0.034), (-94, 1.545, 0.040)], 0.054, 0.011, 0.027, 0.20),
    ([(-80, 1.666, 0.010), (-88, 1.628, 0.018), (-95, 1.595, 0.026), (-104, 1.565, 0.032), (-116, 1.542, 0.034)], 0.056, 0.012, 0.028, 0.20),
    ([(-104, 1.662, 0.006), (-112, 1.626, 0.010), (-118, 1.592, 0.012), (-124, 1.562, 0.014), (-134, 1.540, 0.016)], 0.054, 0.011, 0.027, 0.15),
    ([(-126, 1.656, 0.006), (-136, 1.622, 0.010), (-144, 1.590, 0.012), (-152, 1.560, 0.014), (-160, 1.540, 0.016)], 0.054, 0.011, 0.026, 0.10),
    # outer wavy layer (shorter, sits proud of the inner locks and curls out at the tip)
    ([(-40, 1.678, 0.014), (-47, 1.650, 0.030), (-55, 1.622, 0.040), (-64, 1.598, 0.048), (-72, 1.580, 0.054)], 0.034, 0.009, 0.020, 0.35),
    # fine face-framing strand
    ([(-48, 1.664, 0.018), (-53, 1.634, 0.030), (-58, 1.606, 0.036), (-65, 1.582, 0.040)], 0.022, 0.006, 0.013, 0.20),
    # cheek-edge lock falling over the scarf
    ([(-56, 1.660, 0.020), (-62, 1.630, 0.030), (-68, 1.602, 0.036), (-77, 1.576, 0.042), (-87, 1.554, 0.046)], 0.040, 0.010, 0.022, 0.25),
]
HAIR_LOCKS_R = [  # character RIGHT (+X)
    ([(44, 1.672, 0.010), (48, 1.642, 0.016), (53, 1.608, 0.022), (60, 1.578, 0.032), (69, 1.552, 0.042)], 0.046, 0.010, 0.024, 0.20),
    ([(58, 1.670, 0.010), (64, 1.636, 0.018), (70, 1.602, 0.026), (79, 1.572, 0.034), (90, 1.546, 0.040)], 0.052, 0.011, 0.026, 0.20),
    ([(78, 1.666, 0.010), (86, 1.628, 0.018), (93, 1.595, 0.026), (102, 1.565, 0.032), (113, 1.543, 0.034)], 0.054, 0.011, 0.027, 0.20),
    ([(102, 1.662, 0.006), (110, 1.626, 0.010), (116, 1.592, 0.012), (122, 1.562, 0.014), (131, 1.542, 0.016)], 0.052, 0.011, 0.026, 0.15),
    ([(124, 1.656, 0.006), (134, 1.622, 0.010), (142, 1.590, 0.012), (150, 1.560, 0.014), (158, 1.542, 0.016)], 0.052, 0.011, 0.026, 0.10),
    ([(38, 1.678, 0.014), (45, 1.650, 0.030), (53, 1.622, 0.040), (62, 1.598, 0.048), (70, 1.582, 0.054)], 0.032, 0.009, 0.019, 0.35),
    ([(46, 1.664, 0.018), (51, 1.634, 0.030), (56, 1.606, 0.036), (62, 1.584, 0.040)], 0.022, 0.006, 0.013, 0.20),
    ([(54, 1.660, 0.020), (60, 1.630, 0.030), (66, 1.602, 0.036), (75, 1.576, 0.042), (85, 1.556, 0.046)], 0.038, 0.010, 0.021, 0.25),
]
HAIR_LOCKS_NAPE = [  # back of the head under the lifted hood rim, sweeping down to the nape and drifting slightly left
    ([(160, 1.646, 0.006), (163, 1.612, 0.012), (166, 1.580, 0.014), (170, 1.554, 0.014), (174, 1.536, 0.012)], 0.052, 0.012, 0.026, 0.10),
    ([(172, 1.644, 0.006), (174, 1.610, 0.012), (176, 1.578, 0.014), (178, 1.550, 0.014), (181, 1.528, 0.012)], 0.056, 0.012, 0.027, 0.10),
    ([(178, 1.644, 0.006), (180, 1.610, 0.012), (182, 1.578, 0.014), (184, 1.550, 0.014), (187, 1.530, 0.012)], 0.056, 0.012, 0.027, 0.10),
    ([(188, 1.646, 0.006), (190, 1.612, 0.012), (192, 1.580, 0.014), (195, 1.552, 0.014), (198, 1.532, 0.012)], 0.054, 0.012, 0.026, 0.10),
    ([(-148, 1.648, 0.006), (-152, 1.612, 0.012), (-156, 1.580, 0.014), (-160, 1.552, 0.014), (-164, 1.534, 0.012)], 0.050, 0.012, 0.025, 0.10),
    ([(202, 1.648, 0.006), (206, 1.614, 0.012), (210, 1.584, 0.014), (214, 1.556, 0.014), (218, 1.540, 0.012)], 0.048, 0.011, 0.024, 0.10),
    # outer shorter layer flicking out at the nape
    ([(192, 1.636, 0.010), (195, 1.606, 0.020), (198, 1.578, 0.026), (202, 1.556, 0.030)], 0.034, 0.009, 0.019, 0.25),
    ([(166, 1.636, 0.010), (169, 1.606, 0.020), (172, 1.578, 0.026), (176, 1.558, 0.030)], 0.034, 0.009, 0.019, 0.25),
]
HAIR_BROWS = [  # subtle sculpted brows peeking between the goggles and the lifted brim
    ([(-0.014, 0.103, 1.652), (-0.030, 0.107, 1.661), (-0.048, 0.100, 1.658), (-0.060, 0.088, 1.650)], 0.010, 0.005, 0.007, 0.0),
    ([(0.014, 0.103, 1.652), (0.030, 0.107, 1.661), (0.048, 0.100, 1.658), (0.060, 0.088, 1.650)], 0.010, 0.005, 0.007, 0.0),
]

def build_hair(coll):
    m_hair = mat("Mat_Hair", "#4a352d")
    parts = []
    def add_lock(ctrl, w0, w1, thick, tw):
        cs = catmull_rom(ctrl, 4)
        n = len(cs)
        widths = []; thicks = []
        for i in range(n):
            s = i / (n - 1)
            w = lerp(w0, w1, s ** 0.85) * (0.72 + 0.28 * math.sin(math.pi * min(1.0, s * 1.25 + 0.08)))
            widths.append(max(w, 0.004)); thicks.append(max(thick * lerp(1.0, 0.45, s), 0.003))
        nrms = []
        for c in cs:
            r = Vector((c.x, c.y + 0.01, 0.0))
            if r.length < 1e-5: r = Vector((0, -1, 0))
            nrms.append(r.normalized())
        rings = ribbon_rings(cs, widths, thicks, normals=nrms, twist=lambda s: tw * s * 1.4, n=8)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("HairLock_tmp", v_, f_, uv_, m_hair, coll=coll))
    for (pts, w0, w1, th, tw) in HAIR_LOCKS_L + HAIR_LOCKS_R + HAIR_LOCKS_NAPE:
        add_lock(hair_ctrl(pts), w0, w1, th, tw)
    for (ctrl, w0, w1, th, tw) in HAIR_BROWS:
        add_lock(ctrl, w0, w1, th, tw)
    ob = join_objects(parts, "Hair_Locks", coll=coll)
    return ob

# ---------------- Hood_Hat
HOOD_TIP_KEYS = [  # t, rx, ry, cy, cx, z (crown centreline; base z varies by angle) — lifted so the brow & goggles show
    (0.00, 0.120, 0.133, 0.004, 0.000, 1.680),
    (0.16, 0.127, 0.139, 0.004, 0.000, 1.705),
    (0.36, 0.124, 0.136, -0.002, -0.004, 1.735),
    (0.55, 0.111, 0.123, -0.013, -0.010, 1.767),
    (0.72, 0.089, 0.101, -0.032, -0.015, 1.802),
    (0.86, 0.060, 0.070, -0.058, -0.020, 1.841),
    (0.95, 0.030, 0.036, -0.086, -0.025, 1.869),
    (1.00, 0.004, 0.005, -0.108, -0.029, 1.890),
]

def hood_base_z(a):
    # high arched front above the brows/goggles, settling low around the sides and back of the skull
    return 1.612 + 0.076 * math.exp(-(wrap_pi(a) / 0.60) ** 2)

def hood_prof_at_z(z):
    # returns rx, ry, cy, cx for the crown body at height z (for hatband placement)
    ts = [k[0] for k in HOOD_TIP_KEYS]
    zs_ = [k[5] for k in HOOD_TIP_KEYS]
    # invert z->t
    t = 0.0
    found = False
    for i in range(len(zs_) - 1):
        if zs_[i] <= z <= zs_[i + 1]:
            t = lerp(ts[i], ts[i + 1], (z - zs_[i]) / (zs_[i + 1] - zs_[i]))
            found = True
            break
    if not found and z > zs_[-1]:
        t = 1.0
    rx, ry, cy, cx, _ = hermite_profile(HOOD_TIP_KEYS, [t])[0]
    return rx, ry, cy, cx

def build_hood(coll):
    m_hood = mat("Mat_Hood", "#ede3cf")
    m_band = mat("Mat_HatBand", "#805538", rough=0.6, spec=0.4, coat=0.1)
    m_brass = mat("Mat_Brass", "#c9a050")
    parts = []
    # ---------------- crown (hood rising to a soft curved point leaning back)
    N = 58; M = 30
    ts = linspace(0.0, 1.0, M)
    ks = hermite_profile(HOOD_TIP_KEYS, ts)
    rings = []
    for it, (t, (rx, ry, cy, cx, zk)) in enumerate(zip(ts, ks)):
        base_blend = (1.0 - t) ** 1.35
        ring = []
        for j in range(N):
            a = 2 * math.pi * j / N
            dz = base_blend * (hood_base_z(a) - 1.680)
            # soft linen creases: diagonal gathers toward the tip
            crease = (0.0055 * math.sin(3 * a + 7.0 * t + 0.5) + 0.0040 * math.sin(5 * a - 5.0 * t + 1.4)
                      + 0.0025 * math.sin(8 * a + 11.0 * t))
            crease *= smoothstep(0.02, 0.22, t) * (1.0 - 0.55 * smoothstep(0.75, 1.0, t)) * smoothstep(0.035, 0.095, min(rx, ry))
            # slight front peak crease on the crown
            crease += 0.007 * math.exp(-(wrap_pi(a) / 0.30) ** 2) * math.exp(-((t - 0.42) / 0.22) ** 2) * smoothstep(0.035, 0.095, min(rx, ry))
            rr_x = rx + crease; rr_y = ry + crease
            ring.append(Vector((cx + rr_x * math.sin(a), cy + rr_y * math.cos(a), zk + dz)))
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=True, v_start=0.0, v_end=1.0, cap_end=True)
    crown = new_obj("HoodCrown_tmp", v_, f_, uv_, m_hood, coll=coll)
    add_solidify(crown, 0.008, offset=-1.0)
    apply_modifiers(crown)
    parts.append(crown)

    # ---------------- upturned curved brim / visor (wraps the brow and sides)
    NB = 54; MB = 7
    rings = []
    for ib in range(MB):
        tb = ib / (MB - 1)
        ring = []
        for j in range(NB):
            a = math.radians(lerp(-118.0, 118.0, j / (NB - 1)))
            rx0, ry0 = 0.120, 0.133
            front = math.exp(-(a / 0.72) ** 2)
            outward = Vector((math.sin(a) / rx0, math.cos(a) / ry0, 0.0)).normalized()
            base = Vector((rx0 * math.sin(a) * 0.98, 0.004 + ry0 * math.cos(a) * 0.98, hood_base_z(a)))
            taper = 1.0 - 0.88 * smoothstep(1.35, 2.0, abs(a))
            ext = (0.030 + 0.016 * front) * taper
            rise = (0.044 + 0.036 * front) * (0.86 + 0.14 * smoothstep(0.3, 1.0, abs(a))) * taper
            # rolled lip: bulge mid-way
            prof_r = tb * (1.0 + 0.10 * math.sin(math.pi * tb))
            p = base + outward * (-0.006 + ext * prof_r ** 0.9) + Vector((0, 0, rise * tb ** 1.55))
            # gentle wave along the brim
            p += outward * (0.004 * math.sin(5 * a + 0.6) * tb)
            p.z += 0.004 * math.sin(7 * a + 1.0) * tb
            ring.append(p)
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=False, v_start=0.0, v_end=1.0)
    brim = new_obj("HoodBrim_tmp", v_, f_, uv_, m_hood, coll=coll)
    add_solidify(brim, 0.010, offset=-1.0)
    apply_modifiers(brim)
    parts.append(brim)

    # ---------------- stitched leather hatband (slanted, lower at the front-left)
    NBAND = 56
    rr = []
    for dz, off in ((-0.0135, 0.003), (0.0, 0.0105), (0.0135, 0.003)):
        ring = []
        for j in range(NB):
            a = 2 * math.pi * j / NB
            zb = 1.726 - 0.012 * math.sin(a - 0.42)
            rx, ry, cy, cx = hood_prof_at_z(zb)
            ring.append(Vector((cx + (rx + off) * math.sin(a), cy + (ry + off) * math.cos(a), zb + dz)))
        rr.append(ring)
    v_, f_, uv_ = loft_mesh(rr, closed=True, v_start=0.0, v_end=1.0)
    parts.append(new_obj("HatBand_tmp", v_, f_, uv_, m_band, coll=coll))

    # ---------------- brass medallion charm on a delicate cord (front-left of the hat)
    a_m = math.radians(-50.0)
    zb = 1.726 - 0.012 * math.sin(a_m - 0.42)
    rx, ry, cy, cx = hood_prof_at_z(zb)
    attach = Vector((cx + (rx + 0.010) * math.sin(a_m), cy + (ry + 0.010) * math.cos(a_m), zb + 0.004))
    out_m = Vector((math.sin(a_m), math.cos(a_m), 0.0)).normalized()
    med_c = attach + out_m * 0.018 + Vector((-0.006, 0.004, -0.082))
    cord = catmull_rom([attach, attach + out_m * 0.012 + Vector((-0.002, 0.0, -0.024)), attach + out_m * 0.020 + Vector((-0.004, 0.002, -0.054)), med_c + Vector((0, 0, 0.012))], 6)
    rings = sweep_rings(cord, [(0.0032, 0.0032)] * len(cord), n=8)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("HatCord_tmp", v_, f_, uv_, m_band, coll=coll))
    bm = bmesh.new()
    ax_m = (out_m + Vector((0, 0, 0.10))).normalized()
    add_torus_bm(bm, med_c, ax_m, 0.0115, 0.0042, seg_major=24, seg_minor=10, mat_index=0)
    add_uvsphere_bm(bm, med_c, 0.0072, 0.0072, 0.0072, segs=14, rings=8, mat_index=0)
    add_torus_bm(bm, attach + Vector((0, 0, 0.002)), (out_m + Vector((0, 0, 1.2))).normalized(), 0.0068, 0.0022, seg_major=18, seg_minor=8, mat_index=0)
    parts.append(finish_bm(bm, "HatMedallion_tmp", m_brass, coll=coll, uvs_mode='cyl'))

    ob = join_objects(parts, "Hood_Hat", coll=coll)
    return ob

def build_hero_meshes(coll):
    H = {}
    H['tunic'] = build_tunic(coll)
    H['trousers'] = build_trousers(coll)
    H['boots'] = build_boots(coll)
    H['gloves'] = build_gloves(coll)
    H['cloak'] = build_cloak(coll)
    H['scarf'] = join_objects(build_scarf_neck(coll), "Scarf_Terracotta", coll=coll)
    H['ribbon1'] = build_scarf_ribbon("Scarf_Ribbon_1", SCARF_RIBBON_1_CTRL, 0.058, 0.082, 0.0, coll)
    H['ribbon2'] = build_scarf_ribbon("Scarf_Ribbon_2", SCARF_RIBBON_2_CTRL, 0.056, 0.076, 1.3, coll)
    gear_parts, gear_extra = build_gear(coll)
    H['gear'] = join_objects(gear_parts, "Gear_Satchel_Scroll", coll=coll)
    H['backstrap'] = gear_extra[0]
    H['head'] = build_head_mask(coll)
    H['goggles'] = build_goggles(coll)
    H['hair'] = build_hair(coll)
    H['hood'] = build_hood(coll)
    return H

# === HERO_BUILD ===
# ======================================================================================
#  SIMOON SKIFF — ceramic & brass hover-sail skiff
#  Blender coords: +Y = prow (-> glTF -Z), -Y = stern, Z up. Length 4.61m, beam 1.45m.
# ======================================================================================
SKIFF_W = [(-2.25, 0.13), (-2.16, 0.32), (-1.9, 0.50), (-1.5, 0.63), (-1.0, 0.70), (-0.3, 0.725), (0.4, 0.725),
           (1.0, 0.69), (1.5, 0.60), (1.9, 0.46), (2.15, 0.29), (2.30, 0.13), (2.36, 0.02)]
SKIFF_ZS = [(-2.25, 0.68), (-2.1, 0.60), (-1.6, 0.555), (-0.6, 0.525), (0.5, 0.53), (1.2, 0.555), (1.7, 0.605),
            (2.05, 0.705), (2.25, 0.86), (2.36, 1.02)]
SKIFF_ZK = [(-2.25, 0.34), (-2.0, 0.16), (-1.5, 0.03), (-0.5, -0.04), (0.5, -0.05), (1.2, -0.01), (1.7, 0.08),
            (2.05, 0.24), (2.25, 0.46), (2.36, 0.74)]
SKIFF_DECK_Z = 0.215
WING_PIVOT = { 'L': Vector((-0.70, 0.32, 0.545)), 'R': Vector((0.70, 0.32, 0.545)) }

def skiff_sec(y):
    y = clamp(y, -2.25, 2.36)
    w = max(0.004, hermite_profile(SKIFF_W, [y])[0][0])
    zs = hermite_profile(SKIFF_ZS, [y])[0][0]
    zk = hermite_profile(SKIFF_ZK, [y])[0][0]
    return w, zs, zk

def hull_surface(y, t, bulge=0.0):
    """t in [-1,1] across: -1 = left gunwale, 0 = keel centre, +1 = right gunwale."""
    w, zs, zk = skiff_sec(y)
    a = t * math.pi / 2
    x = (w + bulge) * math.sin(a)
    depth = max(0.012, zs - zk)
    z = zs - depth * (max(0.0, math.cos(a)) ** 0.78)
    # keel strake ridge + chine seam
    z -= 0.014 * math.exp(-(t / 0.07) ** 2)
    x += math.copysign(0.010, t) * math.exp(-((abs(t) - 0.80) / 0.045) ** 2)
    return Vector((x, y, z))

def hull_halfwidth_at(y, z):
    w, zs, zk = skiff_sec(y)
    c = clamp((zs - z) / max(zs - zk, 0.012), 0.0, 1.0) ** (1.0 / 0.78)
    ang = math.acos(clamp(c, -1.0, 1.0))
    t = (2.0 / math.pi) * ang * (math.pi / 2) / (math.pi / 2)
    return w * math.sin(ang)

def add_cyl_bm(bm, p0, p1, r0, r1=None, segs=12, mat_index=0, caps=True, cap_mat=None):
    p0 = Vector(p0); p1 = Vector(p1)
    r1 = r0 if r1 is None else r1
    ax = (p1 - p0)
    if ax.length < 1e-9:
        return
    ax.normalize()
    ref = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
    u = ref.cross(ax).normalized(); v = ax.cross(u)
    rings = []
    for (p, r) in ((p0, r0), (p1, r1)):
        rings.append([bm.verts.new(p + u * (r * math.cos(2 * math.pi * k / segs)) + v * (r * math.sin(2 * math.pi * k / segs))) for k in range(segs)])
    for i in range(segs):
        i2 = (i + 1) % segs
        try:
            f = bm.faces.new((rings[0][i], rings[0][i2], rings[1][i2], rings[1][i])); f.material_index = mat_index; f.smooth = True
        except ValueError:
            pass
    if caps:
        for ring, rev in ((rings[0], True), (rings[1], False)):
            try:
                f = bm.faces.new(list(reversed(ring)) if rev else ring); f.material_index = cap_mat if cap_mat is not None else mat_index; f.smooth = True
            except ValueError:
                pass

def build_skiff_hull(coll):
    m_hull = mat("Mat_Hull", "#f3ebdc")
    m_trim = mat("Mat_HullTrim", "#c99c4e")
    m_deck = mat("Mat_Deck", "#d8c3a0")
    m_deckd = mat("Mat_DeckDark", "#a98f6c")
    m_dark = mat("Mat_TurbineDark", "#4c4740")
    parts = []
    # ---------------- ceramic hull shell
    ys = linspace(-2.25, 2.36, 50)
    NT = 27
    rings = []
    for y in ys:
        # panelled strake look: gentle wavelength along y near the gunwale seam
        ring = [hull_surface(y, -1.0 + 2.0 * j / (NT - 1)) for j in range(NT)]
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=False, v_start=0.0, v_end=1.0)
    shell = new_obj("Skiff_Hull_tmp", v_, f_, uv_, m_hull, coll=coll)
    fix_normals(shell)
    add_solidify(shell, 0.034, offset=-1.0)
    add_subsurf(shell, 1)
    apply_modifiers(shell)
    shell.name = "Skiff_Hull"
    parts.append(shell)

    # ---------------- brass gunwale rails (both sides, sweeping up into the prow)
    rail_parts = []
    for sx in (-1, 1):
        cs = []; rads = []
        for y in linspace(-2.24, 2.345, 40):
            p = hull_surface(y, sx * 1.0)
            cs.append(Vector((p.x + sx * 0.004, y, p.z + 0.010)))
            endf = 1.0 - 0.35 * smoothstep(2.15, 2.36, y)
            rads.append((0.018 * endf, 0.030 * endf))
        rings = sweep_rings(cs, rads, n=12, ref_hint=Vector((1, 0, 0)))
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        rail_parts.append(new_obj("Rail_tmp", v_, f_, uv_, m_trim, coll=coll))
    # second inner brass beading line along the sheer (thin)
    for sx in (-1, 1):
        cs = []; rads = []
        for y in linspace(-2.05, 2.10, 34):
            p = hull_surface(y, sx * 0.86)
            cs.append(Vector((p.x + sx * 0.012, y, p.z - 0.004)))
            rads.append((0.008, 0.008))
        rings = sweep_rings(cs, rads, n=8)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        rail_parts.append(new_obj("RailBead_tmp", v_, f_, uv_, m_trim, coll=coll))

    # ---------------- carved Moebius prow crest (curling brass wave blade)
    crest_c = catmull_rom([(0, 2.16, 0.84), (0, 2.34, 0.95), (0, 2.52, 1.06), (0, 2.62, 1.24), (0, 2.60, 1.42), (0, 2.46, 1.50), (0, 2.32, 1.44), (0, 2.27, 1.32)], 7)
    n_c = len(crest_c)
    widths = []; thicks = []
    for i in range(n_c):
        s = i / (n_c - 1)
        widths.append(0.085 + 0.085 * math.sin(math.pi * min(1.0, s * 1.15)) ** 0.8 - 0.03 * s)
        thicks.append(0.050 - 0.020 * s)
    nrms = [Vector((0.55, 0.25, 0.8)).normalized()] * n_c
    rings = ribbon_rings(crest_c, widths, thicks, normals=nrms, twist=lambda s: 0.45 * s, n=14)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    crest = new_obj("ProwCrest_tmp", v_, f_, uv_, m_trim, coll=coll)
    add_subsurf(crest, 1)
    apply_modifiers(crest)
    rail_parts.append(crest)
    # ceramic teardrop fin under the crest + brass curl jewel
    bm = bmesh.new()
    add_uvsphere_bm(bm, Vector((0, 2.585, 1.33)), 0.052, 0.062, 0.062, segs=24, rings=14, mat_index=0)
    add_torus_bm(bm, Vector((0, 2.585, 1.33)), Vector((1, 0, 0)), 0.070, 0.017, seg_major=28, seg_minor=10, mat_index=0)
    rail_parts.append(finish_bm(bm, "CrestJewel_tmp", m_hull, coll=coll, uvs_mode='cyl'))
    # small brass prow band wrapping the stem
    bm = bmesh.new()
    for yy, zz, rr in ((2.22, 0.82, 0.045), (2.10, 0.74, 0.05)):
        add_torus_bm(bm, Vector((0, yy, zz)), Vector((0, 0.55, 1)).normalized(), rr * 0.9, 0.014, seg_major=20, seg_minor=8, mat_index=0, squash=1.0)
    rail_parts.append(finish_bm(bm, "ProwBand_tmp", m_trim, coll=coll, uvs_mode='cyl'))

    # ---------------- stern cap + upswept tail fin
    st_c = catmull_rom([(0, -2.10, 0.60), (0, -2.28, 0.66), (0, -2.42, 0.80), (0, -2.47, 0.98), (0, -2.38, 1.06)], 6)
    widths = [0.24 + 0.05 * math.sin(math.pi * i / (len(st_c) - 1)) for i in range(len(st_c))]
    widths[-1] = 0.05
    widths[-2] = 0.14
    thicks = [0.055] * len(st_c)
    thicks[-1] = 0.02
    rings = ribbon_rings(st_c, widths, thicks, normals=[Vector((1, 0, 0))] * len(st_c), n=14)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    stfin = new_obj("SternFin_tmp", v_, f_, uv_, m_trim, coll=coll)
    add_subsurf(stfin, 1)
    apply_modifiers(stfin)
    rail_parts.append(stfin)
    # stern transom ceramic cap
    bm = bmesh.new()
    add_rounded_box_bm(bm, Vector((0, -2.20, 0.625)), (0.42, 0.22, 0.12), bevel=0.045, segs=3, mat_index=0)
    rail_parts.append(finish_bm(bm, "SternCap_tmp", m_hull, coll=coll, uvs_mode='box'))

    # ---------------- wing shoulder knuckles (sculpted brass housings on the gunwales)
    bm = bmesh.new()
    for side in ('L', 'R'):
        P = WING_PIVOT[side]; sx = -1 if side == 'L' else 1
        add_uvsphere_bm(bm, P + Vector((sx * 0.015, 0, -0.012)), 0.095, 0.115, 0.095, segs=26, rings=14, mat_index=0)
        add_torus_bm(bm, P + Vector((sx * 0.010, 0, -0.012)), Vector((sx, 0, 0.25)).normalized(), 0.085, 0.022, seg_major=28, seg_minor=10, mat_index=0, squash=1.3)
        add_torus_bm(bm, P + Vector((sx * 0.050, 0, -0.012)), Vector((sx, 0, 0.0)).normalized(), 0.048, 0.016, seg_major=24, seg_minor=10, mat_index=0)
        add_rounded_box_bm(bm, Vector((sx * 0.695, 0.32, 0.500)), (0.13, 0.125, 0.058), bevel=0.026, segs=2, mat_index=0)
    knuckles = finish_bm(bm, "Knuckles_tmp", m_trim, coll=coll, uvs_mode='cyl')
    rail_parts.append(knuckles)

    gunwale = join_objects(rail_parts, "Skiff_Gunwale_Trim", coll=coll)
    parts.append(gunwale)

    # ---------------- cockpit deck (cambered warm timber/ceramic floor)
    desk_parts = []
    dys = linspace(-2.03, 1.94, 34)
    rings = []
    for y in dys:
        hw = max(0.02, hull_halfwidth_at(y, SKIFF_DECK_Z) - 0.022)
        ring = []
        for j in range(13):
            x = (-1 + 2 * j / 12) * hw
            z = SKIFF_DECK_Z + 0.016 * (1 - (x / hw) ** 2) - 0.012 * smoothstep(1.55, 1.94, y)
            ring.append(Vector((x, y, z)))
        rings.append(ring)
    v_, f_, uv_ = loft_mesh(rings, closed=False, v_start=0.0, v_end=1.0)
    deck = new_obj("DeckFloor_tmp", v_, f_, uv_, m_deck, coll=coll)
    fix_normals(deck)
    add_solidify(deck, 0.022, offset=-1.0)
    desk_parts.append(deck)
    # deck seam strips (darker timber battens) + centre runner
    bm = bmesh.new()
    for x in (-0.40, -0.20, 0.0, 0.20, 0.40):
        add_rounded_box_bm(bm, Vector((x, -0.30, SKIFF_DECK_Z + 0.024)), (0.030, 3.35, 0.016), bevel=0.006, segs=2, mat_index=0)
    # ribs along cockpit side (frames)
    for yy in (-1.30, -0.30, 0.72, 1.50):
        hw = hull_halfwidth_at(yy, SKIFF_DECK_Z) - 0.02
        for sx in (-1, 1):
            add_rounded_box_bm(bm, Vector((sx * (hw - 0.02), yy, SKIFF_DECK_Z + 0.045)), (0.06, 0.09, 0.085), bevel=0.02, segs=2, mat_index=1)
    desk_parts.append(finish_bm(bm, "DeckBattens_tmp", [m_deckd, m_deckd], coll=coll, uvs_mode='box'))
    parts.append(join_objects(desk_parts, "Skiff_Deck", coll=coll))
    return parts

def build_skiff_seats(coll):
    m_seat = mat("Mat_Seat", "#a85f44")
    m_deck = mat("Mat_Deck", "#d8c3a0")
    m_deckd = mat("Mat_DeckDark", "#a98f6c")
    parts = []
    # ---------------- pilot bench (ribbed leather cushion + backrest)
    bm = bmesh.new()
    R_lean = Matrix.Rotation(math.radians(-14.0), 3, 'X')
    add_rounded_box_bm(bm, Vector((0, -0.86, 0.425)), (0.60, 0.46, 0.105), bevel=0.038, segs=3, mat_index=0)
    # ribbed cushion rolls across the seat
    for i in range(5):
        yy = -1.065 + i * 0.102
        add_cyl_bm(bm, Vector((-0.285, yy, 0.474)), Vector((0.285, yy, 0.474)), 0.026, 0.026, segs=14, mat_index=0)
    # backrest (rolled top)
    add_rounded_box_bm(bm, Vector((0, -1.135, 0.635)), (0.58, 0.095, 0.295), rot=R_lean, bevel=0.040, segs=3, mat_index=0)
    add_cyl_bm(bm, Vector((-0.27, -1.190, 0.785)), Vector((0.27, -1.190, 0.785)), 0.040, 0.040, segs=16, mat_index=0)
    # piping along the cushion edge
    add_torus_bm(bm, Vector((0, -0.86, 0.468)), Vector((0, 0, 1)), 0.30, 0.011, seg_major=44, seg_minor=8, mat_index=1, squash=0.9)
    parts.append(finish_bm(bm, "PilotSeatCushion_tmp", [m_seat, m_deckd], coll=coll, uvs_mode='cyl'))
    bm = bmesh.new()
    add_rounded_box_bm(bm, Vector((0, -0.88, 0.305)), (0.50, 0.42, 0.17), bevel=0.03, segs=2, mat_index=0)
    add_rounded_box_bm(bm, Vector((0, -1.15, 0.36)), (0.52, 0.07, 0.24), rot=R_lean, bevel=0.02, segs=2, mat_index=0)
    for sx in (-1, 1):
        add_rounded_box_bm(bm, Vector((sx * 0.285, -0.88, 0.40)), (0.05, 0.46, 0.075), bevel=0.018, segs=2, mat_index=0)  # armrest rails
    parts.append(finish_bm(bm, "PilotSeatFrame_tmp", m_deckd, coll=coll, uvs_mode='box'))

    # ---------------- forward passenger slat bench
    bm = bmesh.new()
    for i in range(4):
        yy = 0.62 + i * 0.092
        add_rounded_box_bm(bm, Vector((0, yy, 0.41 - 0.012 * abs(i - 1.5))), (0.66, 0.072, 0.028), bevel=0.011, segs=2, mat_index=0)
    # curved low backrest slat
    R_b = Matrix.Rotation(math.radians(-16.0), 3, 'X')
    add_rounded_box_bm(bm, Vector((0, 0.585, 0.53)), (0.64, 0.035, 0.085), rot=R_b, bevel=0.014, segs=2, mat_index=0)
    for sx in (-1, 1):
        add_rounded_box_bm(bm, Vector((sx * 0.295, 0.585, 0.52)), (0.045, 0.045, 0.235), rot=R_b, bevel=0.014, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "PassengerBench_tmp", m_deck, coll=coll, uvs_mode='box'))
    bm = bmesh.new()
    for sx in (-1, 1):
        add_rounded_box_bm(bm, Vector((sx * 0.285, 0.76, 0.315)), (0.055, 0.32, 0.185), bevel=0.022, segs=2, mat_index=0)
        add_rounded_box_bm(bm, Vector((sx * 0.285, 0.76, 0.235)), (0.11, 0.40, 0.04), bevel=0.015, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "PassengerBenchFrame_tmp", m_deckd, coll=coll, uvs_mode='box'))
    return [join_objects(parts, "Skiff_Seat_Pilot", coll=coll)] if False else parts

def build_skiff_pedestal(coll):
    m_trim = mat("Mat_Brass", "#c9a050")
    m_dark = mat("Mat_LeatherDark", "#5b4030")
    m_deckd = mat("Mat_DeckDark", "#a98f6c")
    parts = []
    # plinth + brass column
    bm = bmesh.new()
    add_rounded_box_bm(bm, Vector((0, -0.235, 0.262)), (0.24, 0.30, 0.095), bevel=0.032, segs=3, mat_index=0)
    parts.append(finish_bm(bm, "PedestalPlinth_tmp", m_deckd, coll=coll, uvs_mode='box'))
    col = catmull_rom([(0, -0.250, 0.28), (0, -0.238, 0.50), (0, -0.218, 0.78), (0, -0.202, 1.06)], 6)
    rads = []
    for i in range(len(col)):
        s = i / (len(col) - 1)
        r = lerp(0.058, 0.034, smoothstep(0.0, 0.8, s)) * (1.0 + 0.14 * math.exp(-((s - 0.06) / 0.05) ** 2) + 0.10 * math.exp(-((s - 0.62) / 0.04) ** 2))
        rads.append((r, r))
    rings = sweep_rings(col, rads, n=18)
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("PedestalColumn_tmp", v_, f_, uv_, m_trim, coll=coll))
    # collars + head housing
    bm = bmesh.new()
    add_torus_bm(bm, Vector((0, -0.243, 0.345)), Vector((0, 0.12, 1)).normalized(), 0.060, 0.013, seg_major=28, seg_minor=9, mat_index=0)
    add_torus_bm(bm, Vector((0, -0.216, 0.80)), Vector((0, 0.15, 1)).normalized(), 0.043, 0.010, seg_major=28, seg_minor=9, mat_index=0)
    add_uvsphere_bm(bm, WHEEL_CENTER_SKIFF + Vector((0, 0.045, -0.035)), 0.066, 0.060, 0.060, segs=26, rings=14, mat_index=0)
    add_rounded_box_bm(bm, WHEEL_CENTER_SKIFF + Vector((0, 0.085, -0.045)), (0.12, 0.10, 0.075), bevel=0.028, segs=2, mat_index=0)
    parts.append(finish_bm(bm, "PedestalHead_tmp", m_trim, coll=coll, uvs_mode='cyl'))

    # ---------------- ship's wheel (tilted toward the pilot, 8 spokes + handles)
    C = WHEEL_CENTER_SKIFF
    Rw = Matrix.Rotation(math.radians(WHEEL_TILT_DEG), 3, 'X')
    def W(p):
        return C + Rw @ Vector(p)
    bm = bmesh.new()
    axn = Rw @ Vector((0, 0, 1))
    add_torus_bm(bm, C, axn, WHEEL_RADIUS, 0.0155, seg_major=44, seg_minor=12, mat_index=0, squash=0.95)
    add_torus_bm(bm, C + axn * 0.012, axn, WHEEL_RADIUS - 0.022, 0.0065, seg_major=40, seg_minor=8, mat_index=1)
    # hub
    add_cyl_bm(bm, C - axn * 0.034, C + axn * 0.034, 0.036, 0.030, segs=22, mat_index=1)
    add_uvsphere_bm(bm, C + axn * 0.036, 0.026, 0.026, 0.016, segs=18, rings=10, mat_index=0, rot=Rw)
    for k in range(8):
        a = 2 * math.pi * (k + 0.5) / 8
        dirw = Rw @ Vector((math.cos(a), math.sin(a), 0.0))
        # spoke with a gentle S-curve (built from 6 samples)
        cs = []
        for i in range(7):
            s = i / 6.0
            r = lerp(0.030, WHEEL_RADIUS + 0.004, s)
            bend = 0.010 * math.sin(math.pi * s) * (1 if k % 2 == 0 else -1)
            tang = Rw @ Vector((-math.sin(a), math.cos(a), 0.0))
            cs.append(C + dirw * r + tang * bend)
        rr = [lerp(0.0125, 0.0085, i / 6.0) for i in range(7)]
        rings = sweep_rings(cs, rr, n=10)
        vv, ff, uvv = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        tmp = new_obj("Spoke_tmp", vv, ff, uvv, m_trim, coll=coll)
        parts.append(tmp)
        # handle beyond the rim with a turned knob
        h0 = C + dirw * (WHEEL_RADIUS + 0.006)
        h1 = C + dirw * (WHEEL_RADIUS + 0.050) + axn * 0.012
        add_cyl_bm(bm, h0, h1, 0.0105, 0.0085, segs=12, mat_index=0)
        add_uvsphere_bm(bm, h1 + (h1 - h0).normalized() * 0.006, 0.016, 0.016, 0.016, segs=14, rings=8, mat_index=0)
    parts.append(finish_bm(bm, "WheelHub_tmp", [m_trim, m_dark], coll=coll, uvs_mode='cyl'))
    return parts

def build_skiff_hover(coll):
    m_hull = mat("Mat_Hull", "#f3ebdc")
    m_dark = mat("Mat_TurbineDark", "#4c4740")
    m_glow = mat("Mat_HoverGlow", "#58e6e0", rough=0.3, emission="#58e6e0", emit_strength=6.0)
    m_trim = mat("Mat_HullTrim", "#c99c4e")
    parts = []
    for (y, rx, ry) in ((1.22, 0.165, 0.235), (0.02, 0.195, 0.275), (-1.18, 0.175, 0.24)):
        w, zs, zk = skiff_sec(y)
        zc = zk - 0.028
        rings = []
        NR = 22; NC = 8
        for i in range(NR + 1):
            t = i / NR
            # profile: rounded pod cowl from outer rim (t=0) curling under to the centre (t=1)
            rr = 1.0 - 0.82 * t ** 1.6
            zz = zc - 0.085 * math.sin(t * math.pi * 0.95) - 0.010
            ring = []
            for j in range(NC):
                a = 2 * math.pi * j / NC
                ring.append(Vector((rx * rr * math.cos(a), y + ry * rr * math.sin(a), zz + 0.020 * t * math.sin(a * 1.0))))
            rings.append(ring)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=False, cap_end=True)
        parts.append(new_obj("PodCowl_tmp", v_, f_, uv_, m_hull, coll=coll))
        # dark recessed throat + glowing cyan ring + inner emitter lens
        bm = bmesh.new()
        add_uvsphere_bm(bm, Vector((0, y, zc - 0.030)), rx * 0.80, ry * 0.80, 0.050, segs=28, rings=10, mat_index=0)
        parts.append(finish_bm(bm, "PodThroat_tmp", m_dark, coll=coll, uvs_mode='cyl'))
        # glowing cyan ring (elliptical torus)
        bm = bmesh.new()
        add_torus_bm(bm, Vector((0, 0, 0)), Vector((0, 0, 1)), 1.0, 0.30, seg_major=44, seg_minor=12, mat_index=0)
        for v in bm.verts:
            v.co = Vector((v.co.x * rx * 0.64, y + v.co.y * ry * 0.64, zc - 0.060 + v.co.z * 0.42))
        parts.append(finish_bm(bm, "PodGlowRing_tmp", m_glow, coll=coll, uvs_mode='cyl'))
        # inner emitter lens (glowing disc) + brass retaining ring
        bm = bmesh.new()
        add_uvsphere_bm(bm, Vector((0, y, zc - 0.066)), rx * 0.30, ry * 0.30, 0.030, segs=22, rings=10, mat_index=0)
        parts.append(finish_bm(bm, "PodLens_tmp", m_glow, coll=coll, uvs_mode='cyl'))
        bm = bmesh.new()
        add_torus_bm(bm, Vector((0, 0, 0)), Vector((0, 0, 1)), 1.0, 0.075, seg_major=40, seg_minor=10, mat_index=0)
        for v in bm.verts:
            v.co = Vector((v.co.x * rx * 0.84, y + v.co.y * ry * 0.84, zc - 0.048 + v.co.z * 0.42))
        parts.append(finish_bm(bm, "PodRetainRing_tmp", m_trim, coll=coll, uvs_mode='cyl'))
    return parts

def build_skiff_turbine(coll, side):
    sx = -1 if side == 'L' else 1
    m_hull = mat("Mat_Hull", "#f3ebdc")
    m_trim = mat("Mat_HullTrim", "#c99c4e")
    m_dark = mat("Mat_TurbineDark", "#4c4740")
    parts = []
    TX = sx * 0.70
    TZ = 0.40
    # pod body swept along Y (nose forward, exhaust aft)
    keys = [  # y, radius
        (-1.36, 0.030), (-1.42, 0.080), (-1.50, 0.118), (-1.62, 0.138), (-1.80, 0.142), (-1.98, 0.138),
        (-2.12, 0.118), (-2.22, 0.094), (-2.26, 0.082),
    ]
    ys = linspace(-1.36, -2.26, 24)
    prof = hermite_profile(keys, ys)
    cs = [Vector((TX, y, TZ)) for y in ys]
    rads = [(max(0.012, r[0]), max(0.012, r[0])) for r in prof]
    rings = sweep_rings(cs, rads, n=24, ref_hint=Vector((1, 0, 0)))
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    body = new_obj("TurbineBody_tmp", v_, f_, uv_, m_hull, coll=coll)
    parts.append(body)
    # brass cowl rings + intake lip + exhaust cone
    bm = bmesh.new()
    X = Vector((1, 0, 0)); Y = Vector((0, 1, 0))
    for (yy, R, r) in ((-1.475, 0.107, 0.017), (-1.66, 0.134, 0.015), (-1.95, 0.132, 0.014), (-2.21, 0.093, 0.015)):
        add_torus_bm(bm, Vector((TX, yy, TZ)), Y, R, r, seg_major=32, seg_minor=10, mat_index=0)
    parts.append(finish_bm(bm, "TurbineRings_tmp", m_trim, coll=coll, uvs_mode='cyl'))
    bm = bmesh.new()
    # intake spinner + inner throat
    add_uvsphere_bm(bm, Vector((TX, -1.395, TZ)), 0.052, 0.085, 0.052, segs=20, rings=12, mat_index=0)
    add_torus_bm(bm, Vector((TX, -1.455, TZ)), Y, 0.062, 0.022, seg_major=28, seg_minor=10, mat_index=0)
    # exhaust cone + inner ring
    add_cyl_bm(bm, Vector((TX, -2.24, TZ)), Vector((TX, -2.40, TZ)), 0.078, 0.050, segs=24, mat_index=0)
    add_torus_bm(bm, Vector((TX, -2.395, TZ)), Y, 0.050, 0.012, seg_major=28, seg_minor=9, mat_index=1)
    add_cyl_bm(bm, Vector((TX, -2.30, TZ)), Vector((TX, -2.36, TZ)), 0.060, 0.046, segs=20, mat_index=0, caps=False)
    parts.append(finish_bm(bm, "TurbineDark_tmp", [m_dark, m_trim], coll=coll, uvs_mode='cyl'))
    # pylon strut from hull flank to pod
    cs = catmull_rom([(sx * 0.40, -1.70, 0.300), (sx * 0.52, -1.73, 0.330), (sx * 0.62, -1.76, 0.365), (sx * 0.69, -1.78, 0.390)], 5)
    radii = []
    for i in range(len(cs)):
        s = i / (len(cs) - 1)
        radii.append((lerp(0.070, 0.044, s), lerp(0.026, 0.032, s)))
    rings = sweep_rings(cs, radii, n=14, ref_hint=Vector((0, 0, 1)))
    v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
    parts.append(new_obj("TurbinePylon_tmp", v_, f_, uv_, m_trim, coll=coll))
    return join_objects(parts, "Skiff_Turbine_" + side, coll=coll)

WING_SPARS = [
    # local coords relative to wing pivot for the RIGHT wing (+X outward, +Y forward, +Z up)
    [(0.03, 0.030, 0.020), (0.20, 0.150, 0.190), (0.42, 0.235, 0.400), (0.62, 0.225, 0.640)],
    [(0.03, 0.000, 0.000), (0.27, 0.020, 0.180), (0.58, -0.010, 0.410), (0.90, -0.070, 0.650)],
    [(0.03, -0.020, -0.020), (0.30, -0.130, 0.120), (0.64, -0.320, 0.290), (0.98, -0.570, 0.450)],
    [(0.03, -0.035, -0.030), (0.28, -0.270, 0.050), (0.58, -0.590, 0.105), (0.86, -0.930, 0.120)],
]
WING_NS = 26

def wing_curves():
    """Dense spar curves (local, right wing)."""
    curves = []
    for ctrl in WING_SPARS:
        curves.append(catmull_rom(ctrl, 8))
    # resample all to WING_NS points by arc-length
    out = []
    for c in curves:
        d = [0.0]
        for i in range(1, len(c)):
            d.append(d[-1] + (c[i] - c[i - 1]).length)
        tot = d[-1]
        pts = []
        for k in range(WING_NS):
            t = tot * k / (WING_NS - 1)
            i = 0
            while i < len(d) - 2 and d[i + 1] < t:
                i += 1
            fr = clamp((t - d[i]) / max(d[i + 1] - d[i], 1e-9))
            pts.append(c[i].lerp(c[i + 1], fr))
        out.append(pts)
    return out

def build_wing(coll, side, m_spar, m_sail, m_amber):
    sx = -1.0 if side == 'L' else 1.0
    P = WING_PIVOT[side]
    curves = wing_curves()
    # mirror x for left wing
    if sx < 0:
        curves = [[Vector((-p.x, p.y, p.z)) for p in c] for c in curves]
    parts = []
    # ---- brass spars with turned root ferrules and pointed tips
    for si, c in enumerate(curves):
        rads = []
        for k in range(WING_NS):
            s = k / (WING_NS - 1)
            r = lerp(0.030, 0.0075, s ** 0.85) * (1.0 + 0.35 * math.exp(-((s - 0.07) / 0.05) ** 2) + 0.18 * math.exp(-((s - 0.52) / 0.035) ** 2))
            if k >= WING_NS - 2:
                r *= 0.45 if k == WING_NS - 2 else 0.12
            rads.append((r, r))
        rings = sweep_rings(c, rads, n=10)
        v_, f_, uv_ = loft_mesh(rings, closed=True, cap_start=True, cap_end=True)
        parts.append(new_obj("WingSpar_tmp", v_, f_, uv_, m_spar, coll=coll))
    # ---- veined fan membrane with scalloped trailing edge
    NB = 3  # bays between 4 spars
    KTOT = NB * 8 + 1  # 25 columns
    KEYS_S = 20
    def memo_point(k, s_edge):
        # k in [0, NB] continuous
        kk = clamp(k, 0.0, NB - 1e-6)
        i = int(kk); fr = kk - i
        s = clamp(s_edge, 0.0, 1.0)
        fi = s * (WING_NS - 1)
        a = int(min(fi, WING_NS - 2)); sf = fi - a
        pi0 = curves[i][a].lerp(curves[i][a + 1], sf)
        pi1 = curves[i + 1][a].lerp(curves[i + 1][a + 1], sf)
        return pi0.lerp(pi1, fr), fr, s
    grid = []
    for row in range(KEYS_S):
        sv = row / (KEYS_S - 1)
        line = []
        for col in range(KTOT):
            k = col / (KTOT - 1) * NB
            bay = min(int(k), NB - 1); frac = k - bay
            # scalloped edge: bays bulge out along the spars, dip at mid-bay
            s_max = 1.0 - 0.155 * (math.sin(math.pi * frac) ** 0.85)
            s = sv * s_max
            p, fr, _ = memo_point(k, s)
            # billow between spars (cloth-like belly) + ripple
            bi = math.sin(math.pi * frac)
            billow = Vector((0.10 * sx, -0.28, 0.50)).normalized()
            p = p + billow * (0.055 * bi * (s ** 0.85) * (1.0 - 0.35 * s))
            p = p + Vector((0, 0, 1)) * (0.010 * math.sin(k * 9.0 + s * 5.0) * bi * s)
            line.append(p)
        grid.append(line)
    # build mesh manually so we can assign per-face materials (turquoise body vs amber scalloped tips)
    verts = [p for line in grid for p in line]
    faces = []; uv = []; midx = []
    for r in range(KEYS_S - 1):
        for c in range(KTOT - 1):
            a = r * KTOT + c; b = a + 1; d = a + KTOT; e = d + 1
            faces.append((a, b, e, d))
            ua = c / (KTOT - 1); ub = (c + 1) / (KTOT - 1)
            va = 1 - r / (KEYS_S - 1); vb = 1 - (r + 1) / (KEYS_S - 1)
            uv.append([(ua, va), (ub, va), (ub, vb), (ua, vb)])
            rel = (r + 0.5) / (KEYS_S - 1)
            amber = 1 if rel > 0.855 else 0
            midx.append(amber)
    # ensure the wing membrane is double sided visually: material alpha<1 already disables backface culling
    wing_sail = new_obj("WingMembrane_tmp", verts, faces, uv, [m_sail, m_amber], mat_idx=midx, coll=coll, recalc=False)
    add_subsurf(wing_sail, 1)
    apply_modifiers(wing_sail)
    parts.append(wing_sail)
    # root knuckle cap (brass ferrule covering the spar roots)
    bm = bmesh.new()
    add_uvsphere_bm(bm, Vector((sx * 0.045, 0.0, -0.005)), 0.062, 0.078, 0.070, segs=22, rings=12, mat_index=0)
    add_torus_bm(bm, Vector((sx * 0.085, 0.0, -0.005)), Vector((sx, 0.2, 0.15)).normalized(), 0.058, 0.016, seg_major=26, seg_minor=10, mat_index=0)
    parts.append(finish_bm(bm, "WingRoot_tmp", m_spar, coll=coll, uvs_mode='cyl'))
    ob = join_objects(parts, "Wing_" + side, coll=coll)
    ob.location = P
    return ob

def build_skiff(coll):
    m_trim = mat("Mat_HullTrim", "#c99c4e")
    m_sail = mat("Mat_WingSail", "#6fc3bd")
    m_amber = mat("Mat_WingSailAmber", "#eab264")
    S = {}
    hull_parts = build_skiff_hull(coll)
    S['hull'] = hull_parts[0]
    S['gunwale'] = hull_parts[1]
    S['deck'] = hull_parts[2]
    seat_parts = build_skiff_seats(coll)
    S['seat_pilot'] = join_objects(seat_parts[0:2], "Skiff_Seat_Pilot", coll=coll)
    S['seat_passenger'] = join_objects(seat_parts[2:4], "Skiff_Seat_Passenger", coll=coll)
    S['pedestal'] = join_objects(build_skiff_pedestal(coll), "Skiff_Tiller_Pedestal", coll=coll)
    S['hover'] = join_objects(build_skiff_hover(coll), "Skiff_Hover_Pods", coll=coll)
    S['turbine_L'] = build_skiff_turbine(coll, 'L')
    S['turbine_R'] = build_skiff_turbine(coll, 'R')
    S['wing_L'] = build_wing(coll, 'L', m_trim, m_sail, m_amber)
    S['wing_R'] = build_wing(coll, 'R', m_trim, m_sail, m_amber)
    # group under a named root empty
    root = bpy.data.objects.new("SimoonSkiff", None)
    coll.objects.link(root)
    for k, ob in S.items():
        ob.parent = root
    S['root'] = root
    return S

# === SKIFF_BUILD ===
# ======================================================================================
#  HERO RIG — armature, explicit skin weights, baked NLA clips
# ======================================================================================
HERO_BONES = [
    # name, head, tail, parent, connected
    ("Root",        (0, 0, 0),                    (0, 0.20, 0),                 None,         False),
    ("Hips",        (0, 0, 0.960),                (0, 0, 1.060),                "Root",       False),
    ("Spine",       (0, 0, 1.060),                (0, 0, 1.220),                "Hips",       True),
    ("Chest",       (0, 0, 1.220),                (0, 0, 1.465),                "Spine",      True),
    ("Neck",        (0, 0, 1.465),                (0, -0.004, 1.548),           "Chest",      True),
    ("Head",        (0, -0.004, 1.548),           (0, 0.000, 1.745),            "Neck",       True),
    ("Hair_L",      (-0.075, -0.015, 1.640),      (-0.150, -0.090, 1.545),      "Head",       False),
    ("Hair_R",      (0.075, -0.015, 1.640),       (0.135, -0.085, 1.548),       "Head",       False),
    # left arm
    ("Shoulder.L",  (-0.045, 0.000, 1.432),       (-0.180, 0.000, 1.388),       "Chest",      False),
    ("UpperArm.L",  (-0.180, 0.000, 1.388),       (-0.252, 0.014, 1.150),       "Shoulder.L", True),
    ("Forearm.L",   (-0.252, 0.014, 1.150),       (-0.282, 0.074, 0.902),       "UpperArm.L", True),
    ("Hand.L",      (-0.282, 0.074, 0.902),       (-0.294, 0.104, 0.780),       "Forearm.L",  True),
    # right arm
    ("Shoulder.R",  (0.045, 0.000, 1.432),        (0.180, 0.000, 1.388),        "Chest",      False),
    ("UpperArm.R",  (0.180, 0.000, 1.388),        (0.252, 0.014, 1.150),        "Shoulder.R", True),
    ("Forearm.R",   (0.252, 0.014, 1.150),        (0.282, 0.074, 0.902),        "UpperArm.R", True),
    ("Hand.R",      (0.282, 0.074, 0.902),        (0.294, 0.104, 0.780),        "Forearm.R",  True),
    # left leg
    ("Thigh.L",     (-0.098, 0.000, 0.940),       (-0.105, 0.016, 0.500),       "Hips",       False),
    ("Shin.L",      (-0.105, 0.016, 0.500),       (-0.105, -0.008, 0.108),      "Thigh.L",    True),
    ("Foot.L",      (-0.105, -0.008, 0.108),      (-0.101, 0.170, 0.035),       "Shin.L",     True),
    # right leg
    ("Thigh.R",     (0.098, 0.000, 0.940),        (0.105, 0.016, 0.500),        "Hips",       False),
    ("Shin.R",      (0.105, 0.016, 0.500),        (0.105, -0.008, 0.108),       "Thigh.R",    True),
    ("Foot.R",      (0.105, -0.008, 0.108),       (0.101, 0.170, 0.035),        "Shin.R",     True),
    # cloak chains
    ("Cloak_Back_1", (0, -0.150, 1.420),          (0, -0.215, 1.160),           "Chest",       False),
    ("Cloak_Back_2", (0, -0.215, 1.160),          (0, -0.250, 0.860),           "Cloak_Back_1", True),
    ("Cloak_Back_3", (0, -0.250, 0.860),          (0, -0.265, 0.470),           "Cloak_Back_2", True),
    ("Cloak_L_1",   (-0.215, -0.030, 1.400),      (-0.285, -0.050, 1.120),      "Chest",       False),
    ("Cloak_L_2",   (-0.285, -0.050, 1.120),      (-0.335, -0.090, 0.700),      "Cloak_L_1",   True),
    ("Cloak_R_1",   (0.215, -0.030, 1.400),       (0.285, -0.050, 1.120),       "Chest",       False),
    ("Cloak_R_2",   (0.285, -0.050, 1.120),       (0.320, -0.090, 0.740),       "Cloak_R_1",   True),
    # scarf ribbon chain (follows the trailing ribbon)
    ("Scarf_1",     (-0.072, -0.062, 1.496),      (-0.215, -0.185, 1.550),      "Neck",        False),
    ("Scarf_2",     (-0.215, -0.185, 1.550),      (-0.405, -0.290, 1.470),      "Scarf_1",     True),
    ("Scarf_3",     (-0.405, -0.290, 1.470),      (-0.610, -0.450, 1.520),      "Scarf_2",     True),
    ("Scarf_4",     (-0.610, -0.450, 1.520),      (-0.800, -0.680, 1.420),      "Scarf_3",     True),
]

def build_armature(coll):
    arm_data = bpy.data.armatures.new("HeroRig")
    arm = bpy.data.objects.new("HeroRig", arm_data)
    coll.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    for (name, head, tail, parent, conn) in HERO_BONES:
        b = eb.new(name)
        b.head = Vector(head); b.tail = Vector(tail)
        b.roll = 0.0
        if parent:
            b.parent = eb[parent]
            b.use_connect = bool(conn)
    bpy.ops.object.mode_set(mode='OBJECT')
    arm_data.display_type = 'STICK'
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return arm

def bone_segments(arm):
    return {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm.data.bones}

def dist_point_segment(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-12:
        return (p - a).length
    t = clamp((p - a).dot(ab) / l2, 0.0, 1.0)
    return (p - (a + ab * t)).length

def ensure_groups(ob, names):
    for n in names:
        if n not in ob.vertex_groups:
            ob.vertex_groups.new(name=n)

def skin_distance(ob, arm, bone_names, power=4.0, max_infl=4, eps=0.012, boosts=None):
    """Smooth explicit weights: inverse-distance to each allowed bone segment, top-N normalised."""
    segs = bone_segments(arm)
    ensure_groups(ob, bone_names)
    vgs = {n: ob.vertex_groups[n] for n in bone_names}
    boosts = boosts or {}
    nverts = len(ob.data.vertices)
    batches = {n: ([], []) for n in bone_names}
    for v in ob.data.vertices:
        p = v.co
        ws = []
        for n in bone_names:
            h, t = segs[n]
            d = dist_point_segment(p, h, t)
            ws.append((n, boosts.get(n, 1.0) / ((d + eps) ** power)))
        ws.sort(key=lambda x: -x[1])
        ws = ws[:max_infl]
        tot = sum(w for _, w in ws)
        for n, w in ws:
            batches[n][0].append(v.index); batches[n][1].append(w / tot)
    for n, (idx, wts) in batches.items():
        for i, w in zip(idx, wts):
            vgs[n].add([i], w, 'REPLACE')

def skin_cloak(ob, arm, extra_front=None):
    """Cloak-specific weighting: Chest/Hips root + angular blend across Back / L / R chains."""
    names = ["Chest", "Hips", "Cloak_Back_1", "Cloak_Back_2", "Cloak_Back_3", "Cloak_L_1", "Cloak_L_2", "Cloak_R_1", "Cloak_R_2"]
    segs = bone_segments(arm)
    ensure_groups(ob, names)
    vgs = {n: ob.vertex_groups[n] for n in names}
    data = {n: [] for n in names}
    for v in ob.data.vertices:
        p = v.co
        a = math.atan2(p.x, p.y + 0.02)
        z = p.z
        d_back = wrap_pi(a - math.pi)
        d_left = wrap_pi(a + math.pi / 2)
        d_right = wrap_pi(a - math.pi / 2)
        m_back = math.exp(-0.5 * (d_back / 0.80) ** 2)
        m_left = math.exp(-0.5 * (d_left / 0.78) ** 2)
        m_right = math.exp(-0.5 * (d_right / 0.78) ** 2)
        w_chest = smoothstep(1.12, 1.40, z) * 1.5
        w_hips = (1.0 - smoothstep(0.88, 1.12, z)) * 0.45 * (1.0 - max(m_back, m_left, m_right))
        chain = (1.0 - 0.80 * smoothstep(1.25, 1.44, z))
        raw = {}
        for n, mask in (("Cloak_Back", m_back), ("Cloak_L", m_left), ("Cloak_R", m_right)):
            sub = {}
            for bn in [b for b in names if b.startswith(n + "_")]:
                h, t = segs[bn]
                d = dist_point_segment(p, h, t)
                sub[bn] = 1.0 / ((d + 0.035) ** 3.2)
            st = sum(sub.values()) or 1.0
            for bn, w in sub.items():
                raw[bn] = mask * chain * w / st
        raw["Chest"] = w_chest
        raw["Hips"] = w_hips
        items = sorted(raw.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in items) or 1.0
        for bn, w in items:
            data[bn].append((v.index, w / tot))
    for bn, pairs in data.items():
        for i, w in pairs:
            vgs[bn].add([i], w, 'REPLACE')

def bind_to_armature(ob, arm):
    ob.parent = arm
    md = ob.modifiers.new("Armature", 'ARMATURE')
    md.object = arm
    md.use_vertex_groups = True
    md.use_deform_preserve_volume = False

def skin_hero(H, arm, extra_objects=None):
    cloak_bones = ["Chest", "Hips", "Cloak_Back_1", "Cloak_Back_2", "Cloak_Back_3", "Cloak_L_1", "Cloak_L_2", "Cloak_R_1", "Cloak_R_2"]
    torso = ["Hips", "Spine", "Chest", "Shoulder.L", "Shoulder.R", "UpperArm.L", "UpperArm.R", "Forearm.L", "Forearm.R"]
    skin_distance(H['tunic'], arm, torso, power=4.0)
    skin_distance(H['trousers'], arm, ["Hips", "Spine", "Thigh.L", "Thigh.R", "Shin.L", "Shin.R", "Foot.L", "Foot.R"], power=5.0)
    skin_distance(H['boots'], arm, ["Thigh.L", "Thigh.R", "Shin.L", "Shin.R", "Foot.L", "Foot.R"], power=5.0)
    skin_distance(H['gloves'], arm, ["UpperArm.L", "UpperArm.R", "Forearm.L", "Forearm.R", "Hand.L", "Hand.R"], power=5.0)
    skin_cloak(H['cloak'], arm)
    skin_distance(H['scarf'], arm, ["Chest", "Neck", "Head"], power=3.5)
    rib_bones = ["Neck", "Scarf_1", "Scarf_2", "Scarf_3", "Scarf_4"]
    skin_distance(H['ribbon1'], arm, rib_bones, power=2.6, boosts={"Scarf_1": 1.0, "Scarf_2": 1.0, "Scarf_3": 1.0, "Scarf_4": 1.0})
    skin_distance(H['ribbon2'], arm, rib_bones, power=2.6, boosts={"Scarf_1": 1.1, "Scarf_2": 1.0, "Scarf_3": 0.9, "Scarf_4": 1.0})
    skin_distance(H['gear'], arm, ["Hips", "Spine", "Chest", "Shoulder.L", "Thigh.L"], power=4.0)
    skin_distance(H['head'], arm, ["Head", "Neck"], power=5.0)
    skin_distance(H['goggles'], arm, ["Head"], power=4.0)
    skin_distance(H['hair'], arm, ["Head", "Hair_L", "Hair_R"], power=3.0, boosts={"Hair_L": 1.8, "Hair_R": 1.8})
    skin_distance(H['hood'], arm, ["Head", "Neck"], power=5.0)
    for ob in [H['backstrap']] + (extra_objects or []):
        skin_cloak(ob, arm)
    all_objs = [H[k] for k in ('tunic', 'trousers', 'boots', 'gloves', 'cloak', 'scarf', 'ribbon1', 'ribbon2', 'gear', 'head', 'goggles', 'hair', 'hood', 'backstrap')] + (extra_objects or [])
    for ob in all_objs:
        bind_to_armature(ob, arm)
    # default idle clip on armature
    arm.animation_data_create()
    return all_objs

# --------------------------------------------------------------------------------------
#  Pose helpers (armature-space rotation semantics via rest-frame conjugation)
# --------------------------------------------------------------------------------------
def rest3(pb):
    return pb.bone.matrix_local.to_3x3()

def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)

def set_rot(arm, name, rx=0.0, ry=0.0, rz=0.0):
    """Rotate bone by global-axis XYZ degrees, relative to its parent's posed frame."""
    pb = arm.pose.bones[name]
    R = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'XYZ').to_matrix()
    r = rest3(pb)
    pb.rotation_quaternion = (r.inverted() @ R @ r).to_quaternion()

def set_loc(arm, name, x=0.0, y=0.0, z=0.0):
    pb = arm.pose.bones[name]
    r = rest3(pb)
    pb.location = r.inverted() @ Vector((x, y, z))

def set_world_rot(arm, name, Rw):
    """Set pose so the bone's armature-space orientation equals Rw (3x3). Requires parent pose matrices up to date."""
    pb = arm.pose.bones[name]
    Rp = pb.parent.matrix.to_3x3() if pb.parent else Matrix.Identity(3)
    Mrel = (pb.parent.bone.matrix_local.to_3x3().inverted() @ pb.bone.matrix_local.to_3x3()) if pb.parent else pb.bone.matrix_local.to_3x3()
    basis = Mrel.inverted() @ Rp.inverted() @ Rw
    pb.rotation_quaternion = basis.to_quaternion()

def world_rot_pointing(arm, name, dir_world):
    b = arm.data.bones[name]
    rest_rot = b.matrix_local.to_3x3()
    rest_dir = (b.tail_local - b.head_local).normalized()
    q = rest_dir.rotation_difference(Vector(dir_world).normalized())
    return q.to_matrix() @ rest_rot

def solve_two_bone(arm, upper, lower, target, pole_hint, end_bone=None, end_world_dir=None):
    """Analytic 2-bone IK in armature space. Returns joint position."""
    bpy.context.view_layer.update()
    pu = arm.pose.bones[upper]; pl = arm.pose.bones[lower]
    S = pu.head.copy()
    L1 = (pu.bone.tail_local - pu.bone.head_local).length
    L2 = (pl.bone.tail_local - pl.bone.head_local).length
    T = Vector(target)
    d = T - S
    dist = clamp(d.length, 1e-4, L1 + L2 - 1e-3)
    if d.length < 1e-6:
        d = Vector((0, 0, -1)); 
    dirv = d.normalized()
    a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(L1 * L1 - a * a, 0.0))
    pole = Vector(pole_hint)
    pole = pole - dirv * pole.dot(dirv)
    if pole.length < 1e-6:
        pole = dirv.orthogonal()
    pole.normalize()
    E = S + dirv * a + pole * h
    T2 = S + dirv * dist
    Rw_u = world_rot_pointing(arm, upper, (E - S).normalized())
    set_world_rot(arm, upper, Rw_u)
    bpy.context.view_layer.update()
    Rw_l = world_rot_pointing(arm, lower, (T2 - E).normalized())
    set_world_rot(arm, lower, Rw_l)
    if end_bone is not None and end_world_dir is not None:
        bpy.context.view_layer.update()
        Rw_e = world_rot_pointing(arm, end_bone, end_world_dir)
        set_world_rot(arm, end_bone, Rw_e)
    return E

# --------------------------------------------------------------------------------------
#  Clips
# --------------------------------------------------------------------------------------
FPS = 30
RIDE_HERO_ORIGIN_SKIFF = Vector((0.0, -0.52, 0.20))   # where the traveller stands on the skiff deck
WHEEL_CENTER_SKIFF = Vector((0.0, -0.20, 1.10))
WHEEL_RADIUS = 0.115
WHEEL_TILT_DEG = 28.0

def wheel_grip_points():
    """Hero-space grip targets on the skiff wheel rim (upper-left & upper-right)."""
    n = Vector((0, -math.sin(math.radians(WHEEL_TILT_DEG)), math.cos(math.radians(WHEEL_TILT_DEG))))
    right = Vector((1, 0, 0))
    upw = n.cross(right).normalized() * -1.0
    if upw.z < 0:
        upw = -upw
    grips = {}
    for sx, nm in ((-1, 'L'), (1, 'R')):
        ang = math.radians(52.0)
        p = WHEEL_CENTER_SKIFF + (upw * math.cos(ang) + right * (sx * math.sin(ang))) * WHEEL_RADIUS
        grips[nm] = p - RIDE_HERO_ORIGIN_SKIFF
    return grips, n

def pose_idle(arm, f, total):
    t = (f - 1) / total * 2 * math.pi
    reset_pose(arm)
    br = math.sin(2 * t)            # breathing (2 cycles)  -- phase shifted by f/total
    sw = math.sin(t)
    set_loc(arm, "Hips", x=0.006 * sw, y=0.0, z=-0.004 + 0.006 * br)
    set_rot(arm, "Hips", rx=-1.0 + 0.6 * br, ry=0.8 * sw, rz=1.2 * sw)
    set_rot(arm, "Spine", rx=1.2 + 1.1 * br, ry=-0.8 * sw, rz=-1.0 * sw)
    set_rot(arm, "Chest", rx=2.2 + 1.2 * br, ry=-0.5 * sw, rz=-0.6 * sw)
    set_rot(arm, "Neck", rx=-1.5 - 0.8 * br, rz=1.5 * math.sin(t + 0.5))
    set_rot(arm, "Head", rx=-1.5 - 0.6 * br, ry=1.0 * math.sin(t + 0.8), rz=2.5 * math.sin(t + 0.3))
    set_rot(arm, "Shoulder.L", rz=-1.0 * br)
    set_rot(arm, "Shoulder.R", rz=1.0 * br)
    # relaxed arms with a little breathing sway
    set_rot(arm, "UpperArm.L", rx=4.0 + 1.8 * math.sin(t + 0.4), ry=2.5 + 1.5 * sw, rz=2.0)
    set_rot(arm, "UpperArm.R", rx=4.0 + 1.8 * math.sin(t + 0.4), ry=-2.5 - 1.5 * sw, rz=-2.0)
    set_rot(arm, "Forearm.L", rx=10.0 + 2.2 * math.sin(t + 0.9))
    set_rot(arm, "Forearm.R", rx=10.0 + 2.2 * math.sin(t + 1.2))
    set_rot(arm, "Hand.L", rx=3.0 * math.sin(t + 1.4))
    set_rot(arm, "Hand.R", rx=3.0 * math.sin(t + 1.7))
    # gentle knee ease
    set_rot(arm, "Thigh.L", rx=1.0 * sw, ry=1.0)
    set_rot(arm, "Thigh.R", rx=-1.0 * sw, ry=-1.0)
    set_rot(arm, "Shin.L", rx=-2.0 - 0.8 * sw)
    set_rot(arm, "Shin.R", rx=-2.0 + 0.8 * sw)
    set_rot(arm, "Foot.L", rx=1.0 + 0.4 * sw)
    set_rot(arm, "Foot.R", rx=1.0 - 0.4 * sw)
    # hair
    set_rot(arm, "Hair_L", ry=2.2 * math.sin(t - 0.4), rx=1.6 * math.sin(2 * t + 0.2))
    set_rot(arm, "Hair_R", ry=-2.2 * math.sin(t - 0.4), rx=1.6 * math.sin(2 * t + 0.2))
    # cloak breeze
    set_rot(arm, "Cloak_Back_1", rx=1.5 + 2.2 * math.sin(t + 0.2), ry=1.0 * sw)
    set_rot(arm, "Cloak_Back_2", rx=1.0 + 2.8 * math.sin(t - 0.45), ry=1.8 * math.sin(t - 0.3))
    set_rot(arm, "Cloak_Back_3", rx=0.5 + 3.4 * math.sin(t - 1.05), ry=2.6 * math.sin(t - 0.8))
    set_rot(arm, "Cloak_L_1", rx=1.0 + 1.6 * math.sin(t - 0.2), ry=1.8 * math.sin(t - 0.1))
    set_rot(arm, "Cloak_L_2", rx=0.5 + 2.4 * math.sin(t - 0.8), ry=3.0 * math.sin(t - 0.6))
    set_rot(arm, "Cloak_R_1", rx=1.0 + 1.6 * math.sin(t - 0.5), ry=-1.6 * math.sin(t - 0.4))
    set_rot(arm, "Cloak_R_2", rx=0.5 + 2.4 * math.sin(t - 1.1), ry=-2.6 * math.sin(t - 0.9))
    # scarf wave chain
    set_rot(arm, "Scarf_1", rx=3.0 * math.sin(t + 0.9), rz=4.0 * math.sin(t))
    set_rot(arm, "Scarf_2", rx=5.0 * math.sin(t + 0.3), rz=7.0 * math.sin(t - 0.55))
    set_rot(arm, "Scarf_3", rx=8.0 * math.sin(t - 0.3), rz=10.0 * math.sin(t - 1.1))
    set_rot(arm, "Scarf_4", rx=11.0 * math.sin(t - 0.9), rz=14.0 * math.sin(t - 1.65))

def pose_ride(arm, f, total, grips=None):
    t = (f - 1) / total * 2 * math.pi
    grips = grips or wheel_grip_points()[0]
    reset_pose(arm)
    sw = math.sin(t)            # bank sway (1 cycle)
    br = math.sin(2 * t)        # bob / breathing (2 cycles)
    # ---- torso: crouched, leaning into the wind, subtle banking sway
    set_loc(arm, "Hips", x=0.010 * sw, y=0.0, z=0.075 * -1.0 + 0.007 * br)
    set_rot(arm, "Hips", rx=-7.0 + 0.8 * br, ry=1.6 * sw, rz=1.5 * sw)
    set_rot(arm, "Spine", rx=-9.0 + 1.0 * br, ry=2.4 * sw, rz=-2.2 * sw)
    set_rot(arm, "Chest", rx=-8.0 + 1.2 * br, ry=2.0 * sw, rz=-2.0 * sw)
    set_rot(arm, "Neck", rx=10.0 - 0.8 * br, rz=1.0 * sw)
    set_rot(arm, "Head", rx=9.0 - 0.6 * br, ry=-1.5 * sw, rz=2.0 * sw)
    # shoulders protracted forward to reach the wheel
    set_rot(arm, "Shoulder.L", rz=-13.0, rx=-2.0 + 0.8 * br)
    set_rot(arm, "Shoulder.R", rz=13.0, rx=-2.0 + 0.8 * br)
    # ---- legs: wide braced stance solved with 2-bone IK (feet planted on deck)
    bpy.context.view_layer.update()
    for nm, sx in (('L', -1.0), ('R', 1.0)):
        hip = arm.pose.bones["Thigh." + nm].head.copy()
        ankle = Vector((sx * 0.245, 0.085, 0.108))
        pole = Vector((sx * 0.55, 1.0, 0.25))
        foot_dir = Vector((sx * 0.30, 0.95, -0.06))
        solve_two_bone(arm, "Thigh." + nm, "Shin." + nm, ankle, pole, "Foot." + nm, foot_dir)
        bpy.context.view_layer.update()
    # ---- arms: 2-bone IK to the wheel grips (palms face inward, fingers curl over the rim)
    for nm in ('L', 'R'):
        g = grips[nm]
        # hand centre rides on the rim; wrist sits slightly behind/below the grip
        wrist = g + Vector((0.0, -0.060, -0.012)) + Vector((0, 0, 0.004 * br))
        pole = Vector(((1 if nm == 'R' else -1) * 0.85, -0.55, -0.60))
        E = solve_two_bone(arm, "UpperArm." + nm, "Forearm." + nm, wrist, pole)
        pb_f = arm.pose.bones["Forearm." + nm]
        fore_dir = (wrist - E).normalized()
        # hand continues along forearm, slight inward cup; roll palm toward the rim
        hand_dir = (fore_dir + Vector((0.0, 0.10, 0.06))).normalized()
        bpy.context.view_layer.update()
        Rw_h = world_rot_pointing(arm, "Hand." + nm, hand_dir)
        set_world_rot(arm, "Hand." + nm, Rw_h)
    bpy.context.view_layer.update()
    # ---- cloak streaming back and flaring in the slipstream
    set_rot(arm, "Cloak_Back_1", rx=-13.0 + 3.0 * math.sin(t + 0.3) + 1.0 * br, ry=3.0 * sw)
    set_rot(arm, "Cloak_Back_2", rx=-11.0 + 5.0 * math.sin(t - 0.5), ry=4.0 * math.sin(t - 0.2))
    set_rot(arm, "Cloak_Back_3", rx=-8.0 + 8.0 * math.sin(t - 1.2), ry=6.0 * math.sin(t - 0.8))
    set_rot(arm, "Cloak_L_1", rx=-9.0 + 3.0 * math.sin(t - 0.1), ry=12.0 + 3.0 * math.sin(t - 0.4))
    set_rot(arm, "Cloak_L_2", rx=-7.0 + 6.0 * math.sin(t - 0.9), ry=15.0 + 6.0 * math.sin(t - 1.0))
    set_rot(arm, "Cloak_R_1", rx=-9.0 + 3.0 * math.sin(t - 0.4), ry=-10.0 - 3.0 * math.sin(t - 0.7))
    set_rot(arm, "Cloak_R_2", rx=-7.0 + 6.0 * math.sin(t - 1.2), ry=-13.0 - 6.0 * math.sin(t - 1.3))
    # ---- scarf ribbons snapping in the wind
    set_rot(arm, "Scarf_1", rx=2.0 + 3.0 * math.sin(2 * t), rz=10.0 + 4.0 * math.sin(t))
    set_rot(arm, "Scarf_2", rx=4.0 * math.sin(2 * t - 0.6), rz=14.0 + 8.0 * math.sin(t - 0.7))
    set_rot(arm, "Scarf_3", rx=7.0 * math.sin(2 * t - 1.2), rz=12.0 + 12.0 * math.sin(t - 1.4))
    set_rot(arm, "Scarf_4", rx=10.0 * math.sin(2 * t - 1.8), rz=10.0 + 17.0 * math.sin(t - 2.1))
    # ---- hair flutter
    set_rot(arm, "Hair_L", ry=-4.0 + 3.0 * math.sin(2 * t), rx=5.0 + 2.5 * math.sin(2 * t - 0.7))
    set_rot(arm, "Hair_R", ry=4.0 - 3.0 * math.sin(2 * t), rx=3.0 + 2.0 * math.sin(2 * t - 1.0))

def bake_action(arm, name, total_frames, pose_fn, step=3, **kw):
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = total_frames + 1
    act = bpy.data.actions.new(name)
    arm.animation_data.action = act
    frames = list(range(1, total_frames + 2, step))
    if frames[-1] != total_frames + 1:
        frames.append(total_frames + 1)
    prev_q = {}
    for f in frames:
        # wrap the last frame to the phase of frame 1 for a seamless loop
        pose_fn(arm, f, total_frames, **kw)
        for pb in arm.pose.bones:
            q = pb.rotation_quaternion.copy()
            pq = prev_q.get(pb.name)
            if pq is not None and q.dot(pq) < 0.0:
                q = -q
                pb.rotation_quaternion = q
            prev_q[pb.name] = q.copy()
            pb.keyframe_insert('rotation_quaternion', frame=f)
            if pb.name in ("Hips", "Root"):
                pb.keyframe_insert('location', frame=f)
    # smooth interpolation
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = 'AUTO_CLAMPED'; kp.handle_right_type = 'AUTO_CLAMPED'
    act.use_fake_user = True
    return act

def build_hero_animations(arm):
    arm.animation_data_create()
    a1 = bake_action(arm, "Idle_Stand", 120, pose_idle, step=4)
    grips = wheel_grip_points()[0]
    a2 = bake_action(arm, "Ride_Skiff", 96, pose_ride, step=3, grips=grips)
    # stash both as NLA strips so exporters/viewers can discover them
    for act in (a1, a2):
        tr = arm.animation_data.nla_tracks.new()
        tr.name = act.name
        st = tr.strips.new(act.name, 1, act)
        st.name = act.name
        tr.mute = True
    arm.animation_data.action = None
    reset_pose(arm)
    bpy.context.view_layer.update()
    return a1, a2

# === RIG_ANIM ===
# ======================================================================================
#  Render stage (studio style, Cycles CPU)
# ======================================================================================
def setup_stage():
    # backdrop sweep
    m_back = mat("_StageBackdrop", "#d9d2c4", rough=0.92, spec=0.1)
    bm = bmesh.new()
    # floor
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=14.0)
    f = finish_bm(bm, "_StageFloor", m_back, coll=COL_STAGE, smooth=False)
    f.location = (0, 0, -0.002)
    # curved wall backdrop (far behind the subject, z up)
    prof = []
    for i in range(21):
        t = i / 20
        ang = t * math.pi * 0.5
        prof.append((10.0 + 5.2 * math.sin(ang), 4.0 + 5.2 * (1 - math.cos(ang))))
    vv = []; ff = []
    for i, (yy, zz) in enumerate(prof):
        vv.append((-16.0, yy, zz)); vv.append((16.0, yy, zz))
    for i in range(len(prof) - 1):
        a = i * 2
        ff.append((a, a + 1, a + 3, a + 2))
    wall = new_obj("_StageWall", vv, ff, None, m_back, coll=COL_STAGE, smooth=True, recalc=False)

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.86, 0.85, 0.82, 1.0)
    bg.inputs[1].default_value = 0.32

    def area(name, loc, target, energy, size, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = energy; ld.shape = 'DISK'; ld.size = size; ld.color = color
        ob = bpy.data.objects.new(name, ld)
        COL_STAGE.objects.link(ob)
        ob.location = loc
        dirv = Vector(target) - Vector(loc)
        ob.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()
        return ob
    # soft neutral studio rig — key from front-right, fill from front-left, rim from back
    area("Key",  (3.2, 3.6, 3.6), (0, 0, 1.0), 300, 3.2, (1.0, 0.97, 0.93))
    area("Fill", (-3.6, 2.6, 2.2), (0, 0, 1.0), 110, 3.8, (0.92, 0.95, 1.0))
    area("Rim",  (-1.6, -3.6, 3.4), (0, 0, 1.2), 230, 2.6, (1.0, 0.98, 0.95))
    area("Top",  (0.0, 0.4, 5.0), (0, 0, 1.0), 80, 4.0, (1.0, 1.0, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam = bpy.data.objects.new("StudioCam", cam_data)
    COL_STAGE.objects.link(cam)
    scene.camera = cam

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 6
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = 'Standard'
        scene.view_settings.look = 'None'
    except Exception:
        pass
    scene.view_settings.exposure = 0.0
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_percentage = 100
    scene.render.use_persistent_data = True
    return cam

def point_cam(cam, loc, target, lens=85.0, res=(1100, 1375), ortho_scale=None):
    cam.location = loc
    dirv = Vector(target) - Vector(loc)
    cam.rotation_euler = dirv.to_track_quat('-Z', 'Y').to_euler()
    cam.data.type = 'ORTHO' if ortho_scale else 'PERSP'
    if ortho_scale:
        cam.data.ortho_scale = ortho_scale
    cam.data.lens = lens
    cam.data.sensor_width = 36.0
    scene.render.resolution_x, scene.render.resolution_y = res

def render_to(path):
    scene.render.filepath = path
    t = time.time()
    bpy.ops.render.render(write_still=True)
    log("rendered", os.path.basename(path), "%.1fs" % (time.time() - t))

def set_collection_visible(coll, visible):
    coll.hide_render = not visible
    coll.hide_viewport = not visible

# ======================================================================================
#  Vertex-color AO (BVH hemisphere ray-casting -> COLOR_0 "Col")
# ======================================================================================
def hemi_dirs(n):
    out = []
    for i in range(n):
        u = (i + 0.5) / n
        r = math.sqrt(u)
        phi = i * 2.399963229728653
        out.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1.0 - u))))
    return out

def bake_ao(objects, n_rays=28, max_dist=0.65, floor=0.06, span=0.74, gamma=1.05, min_ao=0.26, bias=0.0045,
            only=None, ray_scale=None):
    """Bake smooth ambient occlusion into a POINT-domain FLOAT_COLOR attribute 'Col' on each object."""
    # gather world-space triangles of every included object
    verts = []; tris = []
    world_tris = []
    for ob in objects:
        me = ob.data; mw = ob.matrix_world
        base = len(verts)
        verts.extend([mw @ v.co for v in me.vertices])
        for p in me.polygons:
            vi = list(p.vertices)
            for k in range(1, len(vi) - 1):
                tris.append((base + vi[0], base + vi[k], base + vi[k + 1]))
    bvh = BVHTree.FromPolygons(verts, tris, epsilon=0.0)
    dirs = hemi_dirs(n_rays)
    for ob in objects:
        if only is not None and ob not in only:
            continue
        me = ob.data; mw = ob.matrix_world; rot = mw.to_3x3()
        attr = me.color_attributes.get("Col")
        if attr is not None:
            me.color_attributes.remove(attr)
        attr = me.color_attributes.new("Col", 'FLOAT_COLOR', 'POINT')
        md = ray_scale.get(ob.name, max_dist) if ray_scale else max_dist
        vals = [0.0] * len(me.vertices)
        for vi, v in enumerate(me.vertices):
            p = mw @ v.co
            n = (rot @ v.normal)
            if n.length < 1e-8:
                vals[vi] = 1.0; continue
            n.normalize()
            # tangent frame rotated by a per-vertex hash to hide banding
            ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t1 = ref.cross(n); t1.normalize()
            t2 = n.cross(t1)
            az = (vi * 2.3999632297) % (2 * math.pi)
            ca, sa = math.cos(az), math.sin(az)
            a1 = t1 * ca + t2 * sa
            a2 = t2 * ca - t1 * sa
            origin = p + n * bias
            occ = 0.0
            for (dx, dy, dz) in dirs:
                d = a1 * dx + a2 * dy + n * dz
                hit = bvh.ray_cast(origin, d, md)
                if hit[0] is not None:
                    # distance-weighted occlusion (near hits darker than far hits)
                    f = 1.0 - clamp(hit[3] / md) * 0.55
                    occ += f
            ao = 1.0 - occ / n_rays
            ao = clamp((ao - floor) / span, 0.0, 1.0) ** gamma
            vals[vi] = min_ao + (1.0 - min_ao) * ao
        for vi, val in enumerate(vals):
            attr.data[vi].color = (val, val, val, 1.0)
        me.color_attributes.active_color = attr
        try:
            me.color_attributes.render_color_index = 0
            me.color_attributes.active_color_index = 0
        except Exception:
            pass
        me.update()

# ======================================================================================
#  glTF export
# ======================================================================================
def export_glb(path, objects, arm=None, animations=True):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    if arm is not None:
        arm.select_set(True)
        bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
        export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True,
        export_skins=bool(arm is not None), export_animations=animations, export_animation_mode='ACTIONS',
        export_nla_strips=True, export_optimize_animation_size=True, export_anim_single_armature=True,
        export_bake_animation=False, export_anim_slide_to_zero=True, export_influence_nb=4, export_all_influences=False,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
        export_def_bones=False, export_rest_position_armature=True, export_hierarchy_flatten_bones=False,
    )
    log("exported", os.path.basename(path), "%.1f KB" % (os.path.getsize(path) / 1024.0))

def fix_glb_quaternion_continuity(path):
    """Post-pass: the Blender glTF exporter resolves each keyframe's node quaternion independently, so bones whose
    rest orientation sits near a 180-degree boundary (e.g. cloak chains hanging from the chest) can sign-flip between
    consecutive keys, which makes LINEAR/SLERP playback take the long way round. Flip signs for continuity in-place."""
    import struct, json
    import numpy as np
    with open(path, 'rb') as fh:
        data = bytearray(fh.read())
    magic, ver, total = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67
    jlen, jtype = struct.unpack_from('<II', data, 12)
    j = json.loads(bytes(data[20:20 + jlen]).decode('utf-8'))
    boff = 20 + jlen
    blen, btype = struct.unpack_from('<II', data, boff)
    bin_start = boff + 8
    flips = 0
    for an in j.get('animations', []):
        for ch in an['channels']:
            if ch['target'].get('path') != 'rotation':
                continue
            acc = j['accessors'][an['samplers'][ch['sampler']]['output']]
            if acc['componentType'] != 5126 or acc['type'] != 'VEC4':
                continue
            bv = j['bufferViews'][acc['bufferView']]
            off = bin_start + bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
            n = acc['count']
            q = np.frombuffer(data, dtype='<f4', count=n * 4, offset=off).reshape(n, 4).astype(np.float64)
            changed = False
            for i in range(1, n):
                if float(np.dot(q[i], q[i - 1])) < 0.0:
                    q[i] = -q[i]; flips += 1; changed = True
            if changed:
                data[off:off + n * 16] = q.astype('<f4').tobytes()
    if flips:
        with open(path, 'wb') as fh:
            fh.write(data)
    log("quaternion continuity fix: flipped %d keys in %s" % (flips, os.path.basename(path)))
    return flips

# ======================================================================================
#  Programmatic verification helpers
# ======================================================================================
def _eval_tris_bvh(ob, dg, xform=None):
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    mw = ev.matrix_world if xform is None else xform
    verts = [mw @ v.co for v in me.vertices]
    tris = []
    for p in me.polygons:
        vi = list(p.vertices)
        for k in range(1, len(vi) - 1):
            tris.append((vi[0], vi[k], vi[k + 1]))
    ev.to_mesh_clear()
    return BVHTree.FromPolygons(verts, tris), verts

def _spine_polyline(arm):
    pts = []
    for nm in ("Hips", "Spine", "Chest", "Neck", "Head"):
        pb = arm.pose.bones.get(nm)
        if pb is not None:
            pts.append(pb.head.copy())
    pb = arm.pose.bones.get("Head")
    if pb is not None:
        pts.append(pb.tail.copy())
    return pts

def _orient_outward(n_raw, h, poly):
    """Orient a cloth face normal away from the posed torso axis (nearest point on the spine polyline)."""
    best = None; bd = 1e9
    for i in range(len(poly) - 1):
        a_, b_ = poly[i], poly[i + 1]
        ab = b_ - a_; l2 = ab.length_squared
        t = clamp((h - a_).dot(ab) / l2, 0.0, 1.0) if l2 > 1e-12 else 0.0
        q = a_ + ab * t
        d = (h - q).length
        if d < bd:
            bd = d; best = q
    return n_raw if n_raw.dot(h - best) >= 0.0 else -n_raw

def check_cloak_clipping(arm, H, poses=(("Idle_Stand", 1), ("Idle_Stand", 31), ("Idle_Stand", 61), ("Ride_Skiff", 1), ("Ride_Skiff", 31), ("Ride_Skiff", 61), ("Ride_Skiff", 75)),
                         reach=0.11, ray_len=0.16, behind=0.05):
    """Anti-clipping test (skin-deformation aware): the posed, skinned cape mesh (outer + inner shells + rim) is turned
    into a BVH. For every tunic vertex (torso + sleeves) with cape geometry within `reach`, a ray is cast outward
    (away from the posed spine axis) and inward.
      * cloth ahead of the vertex                    -> safely inside;
      * no cloth ahead, cloth within 5 cm behind it AND the vertex lies on the outer side of that cloth
        (signed distance along the cloth's outward normal > -2 mm) -> the vertex has poked through the cape.
    Zero pokes == pass."""
    results = {}
    for (act, frame) in poses:
        pose_hero(arm, act, frame)
        dg = bpy.context.evaluated_depsgraph_get()
        bvh, _ = _eval_tris_bvh(H['cloak'], dg)
        poly = _spine_polyline(arm)
        ev2 = H['tunic'].evaluated_get(dg); me2 = ev2.to_mesh(); mw2 = ev2.matrix_world
        hits = []; near = 0; inside = 0
        for v in me2.vertices:
            p = mw2 @ v.co
            loc, n, idx, dist = bvh.find_nearest(p, reach)
            if loc is None:
                continue
            near += 1
            # axis point at the vertex height-ish
            hp = min(poly, key=lambda q: abs(q.z - p.z) if q.z <= p.z + 0.06 else 9.0)
            o = p - hp
            if o.length < 1e-5:
                continue
            o.normalize()
            ho = bvh.ray_cast(p + o * 0.0015, o, ray_len)
            if ho[0] is not None:
                inside += 1
                continue
            hi = bvh.ray_cast(p - o * 0.0015, -o, ray_len)
            if hi[0] is None:
                continue
            h = hi[0]
            if (p - h).length > behind:
                continue
            n_out = _orient_outward(hi[1], h, poly)
            signed = (p - h).dot(n_out)
            if signed > -0.002:
                hits.append({"p": [round(c, 3) for c in p], "outside_by_m": round(signed, 4), "depth_to_cloth_m": round((p - h).length, 4)})
        ev2.to_mesh_clear()
        results["%s@f%d" % (act, frame)] = {
            "tunic_verts_checked": near,
            "tunic_verts_inside_cape": inside,
            "pokes": len(hits),
            "poke_samples": hits[:8],
        }
    rest_hero(arm)
    return results

def glb_cloak_uv_check(path, mesh_name="Poncho_Cloak"):
    """Read TEXCOORD_0 / POSITION straight out of the exported GLB (glTF Y-up, v_gltf = 1 - v_blender) and report
    the v_gltf range of the lowest hem vertices vs the highest collar vertices of Poncho_Cloak."""
    import struct, json
    import numpy as np
    with open(path, 'rb') as fh:
        d = fh.read()
    clen = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + clen].decode('utf-8'))
    boff = 20 + clen
    blen, btype = struct.unpack_from('<II', d, boff)
    bin_start = boff + 8
    def read_acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        dt = {5126: '<f4', 5123: '<u2', 5125: '<u4', 5121: 'u1'}[a['componentType']]
        off = bin_start + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(d, dtype=dt, count=a['count'] * n, offset=off).reshape(a['count'], n).astype(np.float64)
    P = []; UV = []; found = []
    for m in j['meshes']:
        if m.get('name', '').startswith(mesh_name) and any(k in m['name'] for k in ("", )):
            if 'TEXCOORD_0' not in m['primitives'][0]['attributes']:
                continue
            found.append(m['name'])
            for p in m['primitives']:
                P.append(read_acc(p['attributes']['POSITION'])); UV.append(read_acc(p['attributes']['TEXCOORD_0']))
    P = np.concatenate(P); UV = np.concatenate(UV)
    y = P[:, 1]  # glTF Y-up == Blender Z
    ymin, ymax = float(y.min()), float(y.max()); rng = ymax - ymin
    hem = y <= ymin + 0.06 * rng
    collar = y >= ymax - 0.05 * rng
    def vr(mask):
        return {"v_gltf_min": round(float(UV[mask, 1].min()), 4), "v_gltf_max": round(float(UV[mask, 1].max()), 4),
                "v_gltf_mean": round(float(UV[mask, 1].mean()), 4), "u_min": round(float(UV[mask, 0].min()), 3), "u_max": round(float(UV[mask, 0].max()), 3),
                "verts": int(mask.sum())}
    hem_v = vr(hem); col_v = vr(collar)
    return {
        "mesh_nodes": found, "gltf_vertices": int(len(y)), "y_gltf_span_m": [round(ymin, 3), round(ymax, 3)],
        "hem_lowest_6pct": hem_v, "collar_top_5pct": col_v,
        "texture_band_gltf_v": [0.82, 1.0],
        "requirement": "hem v_gltf in [0.84, 1.00]; collar v_gltf in [0.00, 0.15]",
        "pass": bool(hem_v["v_gltf_min"] >= 0.84 and hem_v["v_gltf_max"] <= 1.0005 and col_v["v_gltf_max"] <= 0.15),
    }

# ======================================================================================
#  HERO pipeline
# ======================================================================================
def build_hero_all():
    H = build_hero_meshes(COL_HERO)
    arm = build_armature(COL_HERO)
    all_objs = skin_hero(H, arm)
    return arm, H, all_objs

def pose_hero(arm, action_name, frame):
    reset_pose(arm)
    act = bpy.data.actions.get(action_name)
    arm.animation_data.action = act
    scene.frame_set(frame)
    bpy.context.view_layer.update()

def rest_hero(arm):
    arm.animation_data.action = None
    reset_pose(arm)
    scene.frame_set(1)
    bpy.context.view_layer.update()

def count_unweighted(objs):
    bad = 0
    for ob in objs:
        for v in ob.data.vertices:
            if not v.groups or sum(g.weight for g in v.groups) < 1e-4:
                bad += 1
    return bad

def render_hero_views(arm, cam, skiff=None):
    set_collection_visible(COL_HERO, True)
    set_collection_visible(COL_SKIFF, False)
    # ---------- idle turnaround
    pose_hero(arm, "Idle_Stand", 1)
    arm.location = (0, 0, 0)
    bpy.context.view_layer.update()
    only = ONLY_IMAGES.split(",") if ONLY_IMAGES else None
    def want(n): return (only is None) or (n in only)
    if want("hero_front"):
        point_cam(cam, (0.0, 4.78, 1.00), (0, 0, 0.940), lens=85, res=(1100, 1400)); render_to(RENDER_DIR + "/hero_front.png")
    if want("hero_threequarter"):
        point_cam(cam, (2.48, 4.06, 1.20), (0, 0.0, 0.935), lens=85, res=(1100, 1400)); render_to(RENDER_DIR + "/hero_threequarter.png")
    if want("hero_back"):
        point_cam(cam, (0.46, -4.80, 1.02), (0.0, -0.04, 0.935), lens=85, res=(1100, 1400)); render_to(RENDER_DIR + "/hero_back.png")
    # ---------- portrait close-up: hero poised at the skiff's tiller wheel
    if want("hero_portrait_closeup") and skiff is not None:
        set_collection_visible(COL_SKIFF, True)
        pose_hero(arm, "Ride_Skiff", 1)
        arm.location = RIDE_HERO_ORIGIN_SKIFF
        bpy.context.view_layer.update()
        point_cam(cam, (0.80, 0.80, 1.86), (-0.03, -0.245, 1.555), lens=58, res=(1300, 1160))
        render_to(RENDER_DIR + "/hero_portrait_closeup.png")
        arm.location = (0, 0, 0)
        rest_hero(arm)
    if want("hero_cloak_uv_check"):
        render_cloak_uv_check(cam, arm)


def render_cloak_uv_check(cam, arm):
    """Cycles-only check: temporarily plug assets/textures/tex_sage_linen_cloak.png into Mat_Cloak and render a
    front 3/4 full-figure view. The texture is never embedded in hero_traveler.glb (export happens before renders)."""
    m = bpy.data.materials.get("Mat_Cloak")
    if m is None or not m.use_nodes:
        log("cloak UV check skipped: Mat_Cloak missing")
        return
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_path = os.path.join(ROOT, "assets", "textures", "tex_sage_linen_cloak.png")
    if not os.path.exists(tex_path):
        log("cloak UV check skipped: texture missing", tex_path)
        return
    img = bpy.data.images.load(tex_path)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img; tex.interpolation = 'Cubic'; tex.extension = 'REPEAT'; tex.location = (-420, 260)
    lk = nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    set_collection_visible(COL_HERO, True)
    set_collection_visible(COL_SKIFF, False)
    pose_hero(arm, "Idle_Stand", 1)
    arm.location = (0, 0, 0)
    bpy.context.view_layer.update()
    point_cam(cam, (2.72, 3.72, 1.30), (-0.02, -0.02, 0.875), lens=76, res=(1100, 1400))
    render_to(RENDER_DIR + "/hero_cloak_uv_check.png")
    nt.links.remove(lk)
    nt.nodes.remove(tex)
    bpy.data.images.remove(img)

def render_skiff_views(cam, skiff_objs):
    set_collection_visible(COL_HERO, False)
    set_collection_visible(COL_SKIFF, True)
    only = ONLY_IMAGES.split(",") if ONLY_IMAGES else None
    def want(n): return (only is None) or (n in only)
    # wings slightly raised for the beauty renders (pose the wing groups, then reset)
    for nm in ("Wing_L", "Wing_R"):
        ob = bpy.data.objects.get(nm)
        if ob:
            ob.rotation_mode = 'XYZ'
            ob.rotation_euler = (math.radians(-8.0), math.radians(-14.0 if nm == "Wing_L" else 14.0), math.radians(0.0))
    bpy.context.view_layer.update()
    if want("skiff_threequarter"):
        point_cam(cam, (4.98, 5.52, 2.62), (0.03, -0.10, 0.64), lens=55, res=(1560, 980)); render_to(RENDER_DIR + "/skiff_threequarter.png")
    if want("skiff_top_wings"):
        point_cam(cam, (2.30, 2.62, 7.65), (0.0, 0.10, 0.55), lens=43, res=(1560, 980)); render_to(RENDER_DIR + "/skiff_top_wings.png")
    for nm in ("Wing_L", "Wing_R"):
        ob = bpy.data.objects.get(nm)
        if ob:
            ob.rotation_euler = (0, 0, 0)

# === BAKE_EXPORT_RENDER ===
def mesh_stats(objs):
    nv = nt = 0
    for ob in objs:
        nv += len(ob.data.vertices)
        nt += sum(max(0, len(pl.vertices) - 2) for pl in ob.data.polygons)
    return nv, nt

def run_dbg_views(cam):
    """Quick low-sample debug previews (STAGE=hero_dbg)."""
    define_materials()
    H = build_hero_meshes(COL_HERO)
    for k, ob in H.items():
        log(k, ob.name, "verts", len(ob.data.vertices), "polys", len(ob.data.polygons))
    scene.cycles.samples = int(os.environ.get("DBG_SAMPLES", "20"))
    views = os.environ.get("DBG_VIEWS", "front,34,back,portrait").split(",")
    set_collection_visible(COL_SKIFF, False)
    if "front" in views:
        point_cam(cam, (0, 5.6, 1.02), (0, 0, 0.95), lens=85, res=(760, 950)); render_to(RENDER_DIR + "/_dbg_front.png")
    if "34" in views:
        point_cam(cam, (2.7, 4.6, 1.15), (0, 0, 0.95), lens=85, res=(760, 950)); render_to(RENDER_DIR + "/_dbg_34.png")
    if "back" in views:
        point_cam(cam, (0, -5.6, 1.02), (0, 0, 0.95), lens=85, res=(760, 950)); render_to(RENDER_DIR + "/_dbg_back.png")
    if "portrait" in views:
        point_cam(cam, (0.95, 1.75, 1.68), (0, 0.0, 1.64), lens=85, res=(900, 900)); render_to(RENDER_DIR + "/_dbg_portrait.png")
    if "side" in views:
        point_cam(cam, (5.6, 0.0, 1.02), (0, 0, 0.95), lens=85, res=(760, 950)); render_to(RENDER_DIR + "/_dbg_side.png")

def main():
    scene.render.fps = FPS
    define_materials()
    cam = setup_stage()
    report = {"files": {}, "render_dir": RENDER_DIR}
    # ------------------------------------------------------------------ HERO
    log("== building hero sculpt ==")
    arm, H, hero_objs = build_hero_all()
    hero_mesh_objs = [ob for ob in hero_objs if ob.type == 'MESH']
    nv, nt = mesh_stats(hero_mesh_objs)
    log("hero meshes:", len(hero_mesh_objs), "verts", nv, "tris", nt)
    log("== baking hero animations ==")
    a1, a2 = build_hero_animations(arm)
    rest_hero(arm)
    bad = count_unweighted(hero_mesh_objs)
    log("unweighted stray vertices:", bad)
    clip = check_cloak_clipping(arm, H)
    for k, vv in clip.items():
        log("anti-clip %-16s checked=%d inside=%d pokes=%d" % (k, vv["tunic_verts_checked"], vv["tunic_verts_inside_cape"], vv["pokes"]))
    if not NO_AO:
        t = time.time()
        bake_ao(hero_mesh_objs, n_rays=int(os.environ.get("AO_RAYS", "28")), max_dist=0.72, floor=0.05, span=0.72, gamma=1.0, min_ao=0.24)
        log("hero AO baked in %.1fs" % (time.time() - t))
    # ------------------------------------------------------------------ SKIFF
    log("== building simoon skiff ==")
    S = build_skiff(COL_SKIFF)
    skiff_mesh_objs = [S[k] for k in S if k != 'root']
    snv, snt = mesh_stats(skiff_mesh_objs)
    log("skiff meshes:", len(skiff_mesh_objs), "verts", snv, "tris", snt)
    if not NO_AO:
        t = time.time()
        bake_ao(skiff_mesh_objs, n_rays=int(os.environ.get("AO_RAYS", "28")), max_dist=1.5, floor=0.04, span=0.74, gamma=1.0, min_ao=0.24,
                ray_scale={"Wing_L": 0.85, "Wing_R": 0.85})
        log("skiff AO baked in %.1fs" % (time.time() - t))
    # ------------------------------------------------------------------ EXPORT
    hero_path = os.path.join(OUT_MODELS, "hero_traveler.glb")
    skiff_path = os.path.join(OUT_MODELS, "simoon_skiff.glb")
    rest_hero(arm)
    arm.location = (0, 0, 0)
    bpy.context.view_layer.update()
    if os.environ.get("SKIP_EXPORT") != "1":
        for tr in arm.animation_data.nla_tracks:
            tr.mute = True
        export_glb(hero_path, hero_mesh_objs + [arm], arm=arm, animations=True)
        fix_glb_quaternion_continuity(hero_path)
        export_glb(skiff_path, skiff_mesh_objs + [S['root']], arm=None, animations=False)
    # ------------------------------------------------------------------ REPORT DATA
    uvchk = glb_cloak_uv_check(hero_path) if os.path.exists(hero_path) else None
    if uvchk:
        log("cloak UV check: hem v_gltf [%.4f..%.4f]  collar v_gltf [%.4f..%.4f]  pass=%s" % (
            uvchk["hem_lowest_6pct"]["v_gltf_min"], uvchk["hem_lowest_6pct"]["v_gltf_max"],
            uvchk["collar_top_5pct"]["v_gltf_min"], uvchk["collar_top_5pct"]["v_gltf_max"], uvchk["pass"]))
    report["anti_clip"] = clip
    report["cloak_uv_check"] = uvchk
    report["hero"] = {
        "file": hero_path, "size_kb": round(os.path.getsize(hero_path) / 1024.0, 1) if os.path.exists(hero_path) else None,
        "verts": nv, "tris": nt, "unweighted": bad,
        "bones": [b.name for b in arm.data.bones],
        "meshes": {ob.name: {"verts": len(ob.data.vertices), "tris": sum(max(0, len(pl.vertices) - 2) for pl in ob.data.polygons),
                             "materials": [m.name for m in ob.data.materials]} for ob in hero_mesh_objs},
        "actions": [a.name for a in bpy.data.actions],
    }
    report["skiff"] = {
        "file": skiff_path, "size_kb": round(os.path.getsize(skiff_path) / 1024.0, 1) if os.path.exists(skiff_path) else None,
        "verts": snv, "tris": snt,
        "objects": {ob.name: {"verts": len(ob.data.vertices), "tris": sum(max(0, len(pl.vertices) - 2) for pl in ob.data.polygons),
                              "materials": [m.name for m in ob.data.materials]} for ob in skiff_mesh_objs},
        "wing_pivots_gltf_yup": {"Wing_L": [-0.70, 0.545, -0.32], "Wing_R": [0.70, 0.545, -0.32]},
        "wheel_center_gltf_yup": [round(c, 3) for c in (WHEEL_CENTER_SKIFF.x, WHEEL_CENTER_SKIFF.z, -WHEEL_CENTER_SKIFF.y)],
        "ride_hero_origin_gltf_yup": [round(c, 3) for c in (RIDE_HERO_ORIGIN_SKIFF.x, RIDE_HERO_ORIGIN_SKIFF.z, -RIDE_HERO_ORIGIN_SKIFF.y)],
    }
    # ------------------------------------------------------------------ RENDERS
    if not NO_RENDER:
        log("== rendering inspection images ==")
        # skiff beauty renders first (hero hidden)
        rest_hero(arm)
        render_skiff_views(cam, skiff_mesh_objs)
        # hero turnaround + portrait (portrait shows the hero poised at the tiller on the skiff)
        render_hero_views(arm, cam, skiff=S)
        rest_hero(arm)
    report["renders"] = [RENDER_DIR + "/" + n for n in ("hero_front.png", "hero_threequarter.png", "hero_back.png",
                                                        "hero_portrait_closeup.png", "hero_cloak_uv_check.png",
                                                        "skiff_threequarter.png", "skiff_top_wings.png")
                         if os.path.exists(RENDER_DIR + "/" + n)]
    import json
    with open(os.path.join(RENDER_DIR, "report.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    log("DONE. total %.1fs" % (time.time() - T0))

if __name__ == "__main__":
    if os.environ.get("STAGE") == "hero_dbg":
        cam = setup_stage()
        run_dbg_views(cam)
    elif os.environ.get("STAGE") == "skiff_dbg":
        define_materials()
        cam = setup_stage()
        S = build_skiff(COL_SKIFF)
        col = COL_HERO
        col.hide_render = True
        snv, snt = mesh_stats([S[k] for k in S if k != 'root'])
        log("skiff verts", snv, "tris", snt)
        scene.cycles.samples = int(os.environ.get("DBG_SAMPLES", "20"))
        views = os.environ.get("DBG_VIEWS", "34,top,side,front").split(",")
        if "34" in views:
            point_cam(cam, (5.35, 6.05, 2.75), (0.0, -0.05, 0.66), lens=52, res=(1000, 640)); render_to(RENDER_DIR + "/_dbg_skiff_34.png")
        if "top" in views:
            point_cam(cam, (2.2, 3.1, 6.9), (0.0, -0.05, 0.55), lens=56, res=(1000, 640)); render_to(RENDER_DIR + "/_dbg_skiff_top.png")
        if "side" in views:
            point_cam(cam, (6.5, 0.0, 0.95), (0.0, 0.05, 0.60), lens=58, res=(1000, 640)); render_to(RENDER_DIR + "/_dbg_skiff_side.png")
        if "front" in views:
            point_cam(cam, (0.0, 6.5, 1.1), (0.0, 0.0, 0.62), lens=58, res=(1000, 640)); render_to(RENDER_DIR + "/_dbg_skiff_front.png")
        if "back" in views:
            point_cam(cam, (-2.4, -5.4, 2.0), (0.0, -0.3, 0.62), lens=58, res=(1000, 640)); render_to(RENDER_DIR + "/_dbg_skiff_back.png")
    elif os.environ.get("STAGE") == "ride_dbg":
        # full pose check: hero in Ride_Skiff on the skiff, plus hero bind stats
        define_materials()
        cam = setup_stage()
        arm, H, hero_objs = build_hero_all()
        build_hero_animations(arm)
        rest_hero(arm)
        S = build_skiff(COL_SKIFF)
        set_collection_visible(COL_HERO, True); set_collection_visible(COL_SKIFF, True)
        scene.cycles.samples = int(os.environ.get("DBG_SAMPLES", "20"))
        pose_hero(arm, "Ride_Skiff", 1)
        arm.location = RIDE_HERO_ORIGIN_SKIFF
        bpy.context.view_layer.update()
        for nm, pb in arm.pose.bones.items():
            if nm in ("Hand.L", "Hand.R", "Foot.L", "Foot.R", "Head"):
                log("posed", nm, "head", tuple(round(c, 3) for c in pb.head), "tail", tuple(round(c, 3) for c in pb.tail))
        views = os.environ.get("DBG_VIEWS", "34,side,portrait,back").split(",")
        if "34" in views:
            point_cam(cam, (3.6, 4.4, 1.9), (0.0, 0.0, 0.85), lens=58, res=(1050, 760)); render_to(RENDER_DIR + "/_dbg_ride_34.png")
        if "side" in views:
            point_cam(cam, (5.2, -0.1, 1.25), (0.0, 0.0, 0.92), lens=70, res=(1050, 760)); render_to(RENDER_DIR + "/_dbg_ride_side.png")
        if "portrait" in views:
            point_cam(cam, (0.92, 1.02, 1.96), (-0.045, -0.27, 1.585), lens=78, res=(1100, 950)); render_to(RENDER_DIR + "/_dbg_ride_portrait.png")
        if "back" in views:
            point_cam(cam, (-1.6, -4.6, 2.1), (0.0, -0.4, 0.95), lens=62, res=(1050, 760)); render_to(RENDER_DIR + "/_dbg_ride_back.png")
        if "idle" in views:
            arm.location = (0, 0, 0)
            pose_hero(arm, "Idle_Stand", 1)
            bpy.context.view_layer.update()
            point_cam(cam, (2.7, 4.6, 1.15), (0, 0, 0.95), lens=85, res=(760, 950)); render_to(RENDER_DIR + "/_dbg_idle_34.png")
    else:
        main()
