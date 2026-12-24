import bpy,sys,math,time,numpy as np
from mathutils import Vector
a=sys.argv; size=int(a[2]); out=a[3]; samples=int(a[4]); t0=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; W,H=1.6,2.0
z=np.load(a[1]); v=z['v']; nx,ny=int(z['nx']),int(z['ny'])
cols=nx+1; rows=len(v)//cols; assert cols*rows==len(v),(len(v),cols)
i=np.arange(len(v)).reshape(rows,cols); f=np.stack([i[:-1,:-1],i[:-1,1:],i[1:,1:],i[1:,:-1]],-1).reshape(-1,4)
g=v.reshape(rows,cols,3)
for _ in range(2):
  p=np.pad(g,((1,1),(1,1),(0,0)),'edge'); g=.5*g+.125*(p[:-2,1:-1]+p[2:,1:-1]+p[1:-1,:-2]+p[1:-1,2:])
v=g.reshape(-1,3)
nm=bpy.data.meshes.new('n'); nm.from_pydata(v.tolist(),[],f.tolist()); r=bpy.data.objects.new('r',nm); S.collection.objects.link(r)
nm.polygons.foreach_set('use_smooth',[True]*len(nm.polygons))
ss=r.modifiers.new('s','SUBSURF'); ss.levels=ss.render_levels=2
m=bpy.data.materials.new('f'); m.use_nodes=True; n=m.node_tree.nodes; l=m.node_tree.links; n.clear()
O=n.new('ShaderNodeOutputMaterial'); mix=n.new('ShaderNodeMixShader'); T=n.new('ShaderNodeBsdfTransparent'); Gl=n.new('ShaderNodeBsdfGlossy'); Gl.inputs['Roughness'].default_value=0.10
F=n.new('ShaderNodeFresnel'); F.inputs['IOR'].default_value=1.9
l.new(F.outputs[0],mix.inputs[0]); l.new(T.outputs[0],mix.inputs[1]); l.new(Gl.outputs[0],mix.inputs[2]); l.new(mix.outputs[0],O.inputs[0]); nm.materials.clear(); nm.materials.append(m)
def area(loc,sx,sy,e):
  L=bpy.data.lights.new('l','AREA'); L.shape='RECTANGLE'; L.size=sx; L.size_y=sy; L.energy=e; q=bpy.data.objects.new('l',L); q.location=loc; q.rotation_euler=(Vector((0,0,0))-Vector(loc)).to_track_quat('-Z','Y').to_euler(); S.collection.objects.link(q)
area((-3.0,2.6,3.4),0.5,4,300); area((-1.6,3.6,4.2),2.6,.5,50); area((3.6,-1.0,2.2),.4,4.0,70); area((0.5,-4,2.6),4,.4,40)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; N=w.node_tree.nodes; K=w.node_tree.links; bg=N['Background']
# A studio around the sheet: soft lamps that fade out at their edges, a pale wall, dark elsewhere.
co=N.new('ShaderNodeTexCoord'); total=None
def lamp(d,tight,e,stretch=(1,1,1)):
  global total
  d=Vector(d).normalized(); dot=N.new('ShaderNodeVectorMath'); dot.operation='DOT_PRODUCT'; dot.inputs[1].default_value=d; K.new(co.outputs['Generated'],dot.inputs[0])
  mr=N.new('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHERSTEP'; mr.inputs[1].default_value=tight[0]; mr.inputs[2].default_value=tight[1]; mr.inputs[4].default_value=e; K.new(dot.outputs['Value'],mr.inputs[0])
  if total is None: total=mr.outputs[0]
  else:
    ad=N.new('ShaderNodeMath'); ad.inputs[1].default_value=0; K.new(total,ad.inputs[0]); K.new(mr.outputs[0],ad.inputs[1]); total=ad.outputs[0]
lamp((-.55,.62,.56),(.80,.99),2.6); lamp((.8,-.1,.5),(.75,.98),.9); lamp((.1,-.85,.5),(.7,.98),.6); lamp((-.9,-.3,.3),(.6,1),.5); lamp((.3,.9,.35),(.7,1),.8)
K.new(total,bg.inputs['Strength']); bg.inputs[0].default_value=(1,1,1,1)
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=H; C=bpy.data.objects.new('c',cam); C.location=(0,0,4); S.collection.objects.link(C); S.camera=C
S.render.engine='CYCLES'; S.cycles.device='CPU'; S.cycles.samples=samples; S.cycles.use_denoising=True; S.cycles.max_bounces=4
S.render.resolution_x=int(size*.8); S.render.resolution_y=size; S.view_settings.view_transform='Standard'
S.render.image_settings.file_format='PNG'; S.render.filepath=out
bpy.ops.render.render(write_still=True); print('done',time.time()-t0)
