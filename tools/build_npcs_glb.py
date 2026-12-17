"""Blender 4.3.2 --background --python tools/build_npcs_glb.py
Model in metres in game coordinates (x, height, forward), then convert to Blender.
"""
import bpy, json, struct
from pathlib import Path
from math import sin, cos, pi, tau
from mathutils import Vector as V

OUT = Path('/tmp/moebius-v5b-npcs')
OUT.mkdir(exist_ok=True)
MODELS = Path(__file__).resolve().parents[1]/'assets/models'
colors = dict(Robe='574957', Cloak='698986', Tunic='f6dfb4', Scarf='bc4930',
              Hat='d99f52', Porcelain='fff1cc', Hair='302737', Leather='834931',
              Brass='eab05a', BrassDark='744624', Parchment='ffedca',
              GoggleGlass='31bbba', LanternGlow='ffda70')
gold, dark, hide, ink = 'Brass','BrassDark','Leather','Hair'
def xyz(p):
    x,h,d = p
    return V((x,-d,h))*scale

# A continuous UV island follows each sweep. Close ends with planar UV fans.
def skin(mat, rows, closed=True, caps=True, smooth=True):
    verts, faces, attrs = parts.setdefault((group,mat),([],[],[]))
    base = len(verts)
    n, m = len(rows[0]), len(rows)-1
    for row in rows:
        verts.extend(xyz(p) for p in row)
    count = n if closed else n-1
    for j in range(m):
        for i in range(count):
            a = base+j*n+i
            b = base+j*n+(i+1)%n
            faces.append((a,b,b+n,a+n))
            u,v,U,W = i/count,j/m,(i+1)/count,(j+1)/m
            attrs.append((smooth,[(u,v),(U,v),(U,W),(u,W)]))
    if caps and closed:
        for j in (0,m):
            order = list(range(n)) if j else list(reversed(range(n)))
            faces.append([base+j*n+i for i in order])
            attrs.append((False,[(.5+.5*sin(tau*i/n),.5+.5*cos(tau*i/n)) for i in order]))

def loft(mat, profile, n=20, folds=0, gap=0, tilt=0, square=False):
    rows=[]
    for h,w,r,x,d in profile:
        row=[]
        for i in range(n):
            a=gap+(tau-2*gap)*i/(n-1 if gap else n)
            f=1+folds*(.8*cos(10*a+h)+.3*sin(17*a-h))
            s,c=sin(a),cos(a)
            if square:
                s,c=[(1 if t>=0 else -1)*abs(t)**.28 for t in (s,c)]
            row.append((x+w*s*f,h+tilt*s*w+folds*.16*sin(5*a),d+r*c*f))
        rows.append(row)
    skin(mat,rows,not gap,not gap,n>8)

def ball(mat,x,h,d,w,b=None,r=None,n=12):
    loft(mat,[(h+(b or w)*sin(a),w*cos(a),(r or w)*cos(a),x,d)
              for a in (-1.48,-1,-.52,0,.52,1,1.48)],n)

def tube(mat,path,r,n=8):
    path=list(map(V,path))
    rows=[]
    axis=None
    for i,p in enumerate(path):
        t=(path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
        if axis is None:
            axis=t.orthogonal().normalized()
        axis=(axis-t*axis.dot(t)).normalized()
        side=t.cross(axis)
        size=r[i] if isinstance(r,list) else r
        rows.append([p+size*(axis*cos(tau*k/n)+side*sin(tau*k/n)) for k in range(n)])
    skin(mat,rows)

def ring(mat,x,h,d,r,b,vertical=True,steps=24):
    tube(mat,[(x+r*cos(a),h+r*sin(a)*vertical,d+r*sin(a)*(not vertical))
              for a in (tau*i/steps for i in range(steps+1))],b,6)

def box(mat,x,h,d,w,b,r):
    loft(mat,[(h+j*b,w*k,r*k,x,d) for j,k in [(-1,.93),(-.85,1),(.85,1),(1,.93)]],16,square=True)

def tailor():
    global group
    group='Boots'
    for s in (-1,1):
        x=(.097 if sketch else .075)*s
        z=.033*s
        loft(hide,[(h,w,r,x+s*q,z+q*3) for h,w,r,q in [
            (0,.056,.132,.019),(.027,.061,.137,.019),(.066,.058,.128,.018),
            (.092,.052,.092,.009),(.135,.047,.056,0),(.18,.05,.054,0),
            (.27,.063,.065,0),(.36,.067,.069,0),(.39,.063,.061,0)]])
        ring(gold,x,.382,z,.064,.008,False,20)
        for i in range(5):
            ring(dark if i!=4 else gold,x,.15+i*.047,z,.052+i*.0045,.006,False,16)
        loft('Robe',[(h,w,w*.94,x if sketch else x*.77,z*(1-h)) for h,w in [
            (.35,.053),(.39,.057),(.46,.089),(.51,.08),(.59,.096 if sketch else .059),(.77,.094 if sketch else .04),(.96,.065 if sketch else .03)]],32,.07)
    group="Torso"
    if not sketch:
        loft('Tunic',[(h,w,w*.73,0,0) for h,w in [(.42,.239),(.45,.236),(.69,.192),(.92,.173),(1.03,.151)]],48,.054)
    group='Torso'
    loft('Robe',[(h,w,r,0,0) for h,w,r in [
        (.77 if sketch else .937,.136,.093),(.95,.132,.092),(1.05,.132,.096),(1.19,.146,.11),
        (1.31,.172,.124),(1.406,.193,.092),(1.448,.125,.076),(1.49,.057,.055),(1.57,.054,.05)]],32,.024)
    # Split mantle: trailing flutes, contrasting woven hem and narrow piping.
    hem=.68 if sketch else (.265 if elder else .355)
    cloth='Tunic' if sketch else 'Cloak'
    width=.243 if sketch else .337
    gap=.29 if sketch else .63
    prof=[(hem,width,.258,0,-.048),(hem+.026,width-.003,.254,0,-.046),
          (hem+.041,width-.005,.252,0,-.044),(.862,.213,.164,0,-.01),
          (1.034,.155,.119,0,0),(1.185,.175,.136,0,0),(1.344,.214,.149,0,0),
          (1.408,.208,.124,0,0),(1.455,.127,.095,0,0),(1.469,.076,.071,0,0)]
    for mat,rows in [(cloth,prof[2:]),(gold,prof[1:3]),('Scarf',prof[:2])]:
        loft(mat,rows,48,.045,gap)
    for s in (-1,1):
        a=gap if s>0 else tau-gap
        tube(gold,[(x+w*sin(a)*(1+.045*(.8*cos(10*a+h)+.3*sin(17*a-h))),h,d+r*cos(a)*(1+.045*(.8*cos(10*a+h)+.3*sin(17*a-h)))) for h,w,r,x,d in prof],.005,6)
    for i in range(3):
        loft(hide if i==1 else 'Scarf',[(h+i*.029,.19-i*.009,.151-i*.006,0,0) for h in (.975,1.027)],24,tilt=.024*(-1)**i)
    ring(gold,0,1.031,.16,.035,.007)
    ball('LanternGlow',0,1.031,.162,.019,.026,.012)
    for i in range(3):
        loft('Scarf' if not elder else 'Tunic',[(h+i*.031,w-i*.017,r-i*.009,0,.016)
            for h,w,r in [(1.399,.157,.122),(1.428,.163,.143),(1.46,.141,.128)]],28,.026,tilt=(-1)**i*.13)
    if sketch or elder:
        path=[(-.143,1.436,.083),(-.095,1.358,.142),(-.016,1.261,.149),(.078,1.126,.128),(.15,1.007,.099),(.217,.921,.059)]
        strap=hide if sketch else 'Scarf'
        for j in range(-2,3):
            tube(gold if abs(j)==2 else strap,[(x+j*.012,h+j*.009,d) for x,h,d in path],.005 if abs(j)==2 else .012)
        for x,h,d in path[1:-1]:
            ball(gold,x,h,d+.012,.009,n=8)
    if sketch:
        box(hide,.244,.87,.027,.078,.105,.123)
        box(dark,.25,.921,.032,.081,.048,.128)
        ball(gold,.251,.895,.161,.016)
        for i in range(2):
            p=(.289+i*.048,1.167-i*.032,-.091)
            tube('Parchment',[(.24,.962,-.081+i*.033),p],.024,14)
            ring(dark,*p,.018,.003,False,14)
    if not elder and not sketch:
        tube(gold,[(-.115,1.383,.13),(-.082,1.302,.148),(0,1.241,.156),(.082,1.302,.148),(.115,1.383,.13)],.004)
        ring(gold,0,1.212,.156,.029,.005)
        ball('GoggleGlass',0,1.21,.156,.015,.026,.009)
    for s in (-1,1):
        elbow=(s*.277,1.108,.041 if s<0 or sketch else .121)
        tube(cloth,[(s*.156,1.41,0),(s*.193,1.376,0),(s*.222,1.303,.006),
                    (s*.252,1.205,.031),elbow], [.044,.081,.088,.073,.069],16)
        ball(cloth,*elbow,.072)
        group='PropGroup' if s<0 or sketch else 'Torso'
        hand=((- .086,1.215,.316) if s<0 else (.146,1.102,.324)) if sketch else (
            (-.386,1.159,.303) if s<0 else (.284,.852,.19))
        a,b=V(elbow),V(hand)
        def at(t): return a.lerp(b,t)
        tube('Tunic',[at(t) for t in (0,.23,.45,.71,.86)],[.063,.069,.06,.046,.036],14)
        tube(hide,[at(.095),at(.165)],.074,16)
        tube(gold,[at(.15),at(.18)],.075,16)
        for j in range(4):
            t=.48+j*.085
            tube(gold if j==3 else hide,[at(t),at(t+.077)],.063-j*.004,12)
        ball(hide,*hand,.046,.055,.042)
        for i in range(4):
            x,y,z=hand
            ball(hide,x-s*.011,y-.031+.019*i,z+.029,.033,.011,.019,8)
        ball(hide,x-s*.031,y+.026,z,.023,.032,.021)
        group='Torso'

def portrait():
    global group
    group='HeadGroup'
    ball(ink,0,1.611,-.016,.108,.128,.108,20)
    loft('Porcelain',[(h,w,r,0,d) for h,w,r,d in [
        (1.5,.021,.035,.051),(1.535,.059,.061,.043),(1.585,.087,.076,.041),
        (1.644,.091,.076,.035),(1.696,.075,.06,.027)]],24)
    loft('Porcelain',[(1.566,.013,.012,0,.112),(1.581,.016,.018,0,.112),(1.632,.007,.009,0,.104)],8)
    for s in (-1,1):
        for i in range(3):
            tube(ink,[(s*.078,1.67,.048-i*.049),(s*.104,1.592,.037-i*.045),
                      (s*(.085+.019*i),1.512-i*.014,.048-i*.054)],[.021,.019,.003])
        if elder:
            tube(ink,[(s*.013,1.61,.115),(s*.04,1.605,.109),(s*.072,1.615,.086)],.004)
            for i in range(3):
                tube(gold,[(s*(.031+i*.012),1.592,.113-i*.006),(s*(.022+i*.011),1.542+i*.007,.105-i*.004)],.0024,5)
        else:
            x=s*.043
            ball('GoggleGlass',x,1.612,.115,.034,.034,.016,16)
            ring(gold,x,1.612,.116,.035,.006,True,18)
            tube(hide,[(s*.074,1.613,.113),(s*.106,1.62,.038),(s*.109,1.626,-.038)],.01)
    if elder:
        loft('Hat',[(1.645,.119,.121,0,-.005),(1.693,.133,.116,0,-.013),
                    (1.76,.096,.094,0,-.037),(1.816,.028,.04,0,-.064)],28,.029)
        tube(gold,[(.095*sin(i*pi/16),1.84-.106*cos(i*pi/16),.059) for i in range(-8,9)],
             [.002+.019*cos(i*pi/16) for i in range(-8,9)],10)
        ball('LanternGlow',0,1.798,.06,.022)
        tube(gold,[(0,1.635,.111),(0,1.7,.112),(0,1.744,.066)],.008)
    elif sketch:
        loft('Hat',[(1.649,.118,.131,0,0),(1.678,.155,.149,-.019,0),
                   (1.728,.151,.133,-.038,-.016),(1.758,.089,.079,-.063,-.032),
                   (1.765,.023,.032,-.078,-.033)],32,.038,tilt=.18)
        ring(gold,-.086,1.686,.151,.027,.005)
        ball(dark,-.086,1.686,.145,.027,.027,.009)
        tube(gold,[(-.096,1.665,.157),(-.076,1.707,.157)],.004)
    else:
        loft('Hat',[(1.659,.315,.315,0,0),(1.675,.316,.316,0,0),(1.734,.168,.168,0,0),
                    (1.809,.038,.038,0,0),(1.82,.018,.018,0,0)],48,0)
        for j in range(7):
            ring(dark,0,1.67+j*.009,0,.320-.021*j,.003,False,36)
        for j in range(18):
            a=tau*j/18
            tube(gold,[(r*sin(a),h,r*cos(a)) for h,r in [(1.673,.316),(1.739,.168),(1.816,.025)]],.0027,5)
        for s in (-1,1):
            tube(hide,[(s*.158,1.666,.015),(s*.081,1.524,.069),(0,1.478,.115)],.004)

def instruments():
    global group
    group='PropGroup'
    if sketch:
        for s in (-1,1):
            for mat,b,w in [(hide,0,.151),('Parchment',.012,.144)]:
                rows=[]
                for t in (0,.25,.65,1):
                    x=s*w*t
                    y=1.145+.042*t+b
                    rows.append([(x,y-.035,.247),(x,y+.035,.441),(x,y+.044,.438),(x,y-.026,.244)])
                if s<0: rows.reverse()
                skin(mat,rows,smooth=False)
        tube(gold,[(-.159,1.32,.291),(-.063,1.194,.333)],.008)
        tube(ink,[(-.063,1.194,.333),(-.043,1.171,.34)],[.008,.001])
        return
    x,z=-.386,.303
    tube(gold,[(x,h,z) for h in (.044,.088,.92,1.39,1.686)],[.009,.019,.014,.014,.021],12)
    for h in (.08,.942,1.061,1.251,1.583,1.656):
        tube(dark,[(x,h,z),(x,h+.029,z)],.022,12)
    if elder:
        for r in (.142,.093,.049):
            ring(gold,x,1.82,z,r,.008)
        for i in range(-2,3):
            u=x+i*.054
            h=1.82-(.142**2-(u-x)**2)**.5
            tube(dark,[(u,h,z),(u,h-.119,z)],.002)
            tube(gold,[(u,h-.057,z),(u,h-.174+.017*i,z)],.009)
        loft('LanternGlow',[(1.74,.002,.002,x,z),(1.82,.038,.038,x,z),(1.9,.002,.002,x,z)],6)
    else:
        tube(gold,[(x-.136+.136*cos(i*pi/24),1.681+.144*sin(i*pi/24),z) for i in range(25)],.014,10)
        x-=.272
        ring(dark,x,1.644,z,.036,.006)
        loft('LanternGlow',[(1.392,.071,.071,x,z),(1.567,.087,.087,x,z)],6)
        for i in range(6):
            a=tau*i/6
            tube(gold,[(x+r*sin(a),h,z+r*cos(a)) for h,r in [(1.39,.072),(1.57,.088)]],.006)
        for h in (1.389,1.57):
            loft(dark,[(h-.015,.096,.096,x,z),(h,.105,.105,x,z),(h+.041,.026,.026,x,z)],6)
        ball(gold,x,1.358,z,.018,.031,.018)

def build(name,height):
    global scale,sketch,elder,parts
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sketch,elder=name=='sketcher',name=='elder'
    scale=height/(1.781 if sketch else 1.84 if elder else 1.82)
    parts={}
    tailor()
    portrait()
    instruments()
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=12
    scene.render.bake.target='VERTEX_COLORS'
    def link(label,data=None,parent=None):
        ob=bpy.data.objects.new(label,data)
        scene.collection.objects.link(ob)
        ob.parent=parent
        ob.select_set(True)
        return ob
    torso=link('Torso')
    pivots={'Torso':torso,'Boots':link('Boots'),'HeadGroup':link('HeadGroup',None,torso),
            'PropGroup':link('PropGroup',None,torso)}
    pivots['HeadGroup'].location=xyz((0,1.49,0))
    pivots['PropGroup'].location=xyz((0 if sketch else -.277,1.108,.041))
    meshes=[]
    for (part,mat),(verts,faces,attrs) in parts.items():
        pivot=pivots[part]
        mesh=bpy.data.meshes.new(part+mat)
        mesh.from_pydata([v-pivot.location for v in verts],[],faces)
        uv=mesh.uv_layers.new()
        for poly,(smooth,coords) in zip(mesh.polygons,attrs):
            poly.use_smooth=smooth
            for i,p in zip(poly.loop_indices,coords): uv.data[i].uv=p
        mesh.color_attributes.new(name='AO',type='FLOAT_COLOR',domain='POINT')
        m=bpy.data.materials.get('Mat_'+mat) or bpy.data.materials.new('Mat_'+mat)
        color=('45516a' if mat=='Hat' and (elder or sketch) else colors[mat])
        m.diffuse_color=tuple((c/255)**2.2 for c in bytes.fromhex(color))+(1,)
        mesh.materials.append(m)
        meshes.append(link(mesh.name,mesh,pivot))
    bpy.context.view_layer.objects.active=meshes[0]
    for ob in pivots.values(): ob.select_set(False)
    bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
    for ob in pivots.values(): ob.select_set(True)
    for ob in meshes:
        for c in ob.data.color_attributes.active_color.data:
            c.color=(.24+.76*c.color[0],)*3+(1,)
    path=MODELS/f'npc_{name}.glb'
    bpy.ops.export_scene.gltf(filepath=str(path),use_selection=True,export_vertex_color='ACTIVE',
                              export_animations=False,export_yup=True)
    data=path.read_bytes()
    gltf=json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
    tris=0
    for mesh in gltf['meshes']:
        for p in mesh['primitives']:
            assert {'TEXCOORD_0','COLOR_0'}<=p['attributes'].keys()
            tris+=gltf['accessors'][p['indices']]['count']//3
    assert tris<=24000 and len(data)<1400000 and not gltf.get('images'),(tris,len(data))
    scene.world=bpy.data.worlds.new('Sand')
    scene.world.color=(.57,.54,.49)
    bpy.ops.object.light_add(type='AREA',location=(-2,-3,4))
    light=bpy.context.object
    light.data.energy=340
    light.data.size=3
    target=V((-.198 if not sketch else 0,0,.98))
    light.rotation_euler=(target-light.location).to_track_quat('-Z','Y').to_euler()
    bpy.ops.object.camera_add(location=(1.32,-6,1.83))
    cam=scene.camera=bpy.context.object
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.type='ORTHO'
    cam.data.ortho_scale=2.17
    scene.render.resolution_x,scene.render.resolution_y=640,880
    scene.render.filepath=str(OUT/f'{name}.png')
    bpy.ops.render.render(write_still=True)
    return dict(triangles=tris,bytes=len(data),forward='+Z',feetY=0)

report={name:build(name,h) for name,h in [('ferryman',1.82),('sketcher',1.76),('elder',1.88)]}
(OUT/'report.json').write_text(json.dumps(report,indent=2))
