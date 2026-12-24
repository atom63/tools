import bpy,sys,math,time,numpy as np
from mathutils import Vector
a=sys.argv; src=a[1]; mode=a[2]; px=int(a[3]); out=a[4]; samples=int(a[5]); vw,vh=float(a[6]),float(a[7]); t0=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; g=np.load(src)['g']; r_,c_=g.shape[:2]
i=np.arange(r_*c_).reshape(r_,c_); F=np.stack([i[:-1,:-1],i[:-1,1:],i[1:,1:],i[1:,:-1]],-1).reshape(-1,4)
nm=bpy.data.meshes.new('n'); nm.from_pydata(g.reshape(-1,3).tolist(),[],F.tolist()); nm.polygons.foreach_set('use_smooth',[True]*len(nm.polygons)); r=bpy.data.objects.new('r',nm); S.collection.objects.link(r); ss=r.modifiers.new('s','SUBSURF'); ss.levels=ss.render_levels=1
m=bpy.data.materials.new('t'); m.use_nodes=True; N=m.node_tree.nodes; X=m.node_tree.links; O=N['Material Output']
nm.materials.append(m); co=N.new('ShaderNodeTexCoord')
def nz(sc,det,ro=.55,st=(1,1,1)):
  mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=st; X.new(co.outputs['Object'],mp.inputs[0]); t=N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=sc; t.inputs['Detail'].default_value=det; t.inputs['Roughness'].default_value=ro; X.new(mp.outputs[0],t.inputs[0]); return t.outputs[0]
b=N.new('ShaderNodeBump')
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; bg=w.node_tree.nodes['Background']
def area(loc,sx,sy,en):
  l=bpy.data.lights.new('l','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=en; q=bpy.data.objects.new('l',l); q.location=loc; q.rotation_euler=(-Vector(loc)).to_track_quat('-Z','Y').to_euler(); S.collection.objects.link(q)
if mode in('shade','papershade'):
  D=N.new('ShaderNodeBsdfDiffuse'); D.inputs[0].default_value=(.8,.8,.8,1); X.new(D.outputs[0],O.inputs[0])
  if mode=='papershade': b.inputs['Strength'].default_value=.35; b.inputs['Distance'].default_value=.006; X.new(nz(90,6,.7),b.inputs['Height']); X.new(b.outputs[0],D.inputs['Normal'])
  bg.inputs[0].default_value=(.42,.42,.42,1); area((-3.2,3.2,1.9),.8,2.4,150)
elif mode=='gloss':
  G=N.new('ShaderNodeBsdfGlossy'); G.inputs['Roughness'].default_value=.13; Fr=N.new('ShaderNodeFresnel'); Fr.inputs[0].default_value=1.5; mi=N.new('ShaderNodeMixShader'); k=N.new('ShaderNodeBsdfDiffuse'); k.inputs[0].default_value=(0,0,0,1)
  b.inputs['Strength'].default_value=.10; b.inputs['Distance'].default_value=.006; X.new(nz(45,3),b.inputs['Height']); X.new(b.outputs[0],G.inputs['Normal']); X.new(b.outputs[0],Fr.inputs[1])
  X.new(Fr.outputs[0],mi.inputs[0]); X.new(k.outputs[0],mi.inputs[1]); X.new(G.outputs[0],mi.inputs[2]); X.new(mi.outputs[0],O.inputs[0]); bg.inputs[0].default_value=(.10,.10,.10,1); area((-2.2,2.4,4.2),1.2,3.2,420); area((3.2,-1,2.4),.5,3,60)
elif mode=='foil':
  G=N.new('ShaderNodeBsdfGlossy'); G.inputs['Roughness'].default_value=.16; b.inputs['Strength'].default_value=.22; b.inputs['Distance'].default_value=.02; X.new(nz(3.2,2,.4,(1,2.2,1)),b.inputs['Height']); X.new(b.outputs[0],G.inputs['Normal']); X.new(G.outputs[0],O.inputs[0])
  # A grating sends each colour its own way: the room it mirrors is a spectrum over the angle, in pastel, with a bright window.
  n=w.node_tree.nodes; K=w.node_tree.links; tc=n.new('ShaderNodeTexCoord'); sp=n.new('ShaderNodeSeparateXYZ'); K.new(tc.outputs['Generated'],sp.inputs[0])
  def M(op,x,y):
    q=n.new('ShaderNodeMath'); q.operation=op
    for j,z in enumerate((x,y)):
      if isinstance(z,(int,float)): q.inputs[j].default_value=z
      else: K.new(z,q.inputs[j])
    return q.outputs[0]
  t=M('ADD',M('MULTIPLY',sp.outputs[0],2.3),M('MULTIPLY',sp.outputs[1],1.5)); fr=M('FRACT',M('ADD',t,.12),0)
  cr=n.new('ShaderNodeValToRGB'); e=cr.color_ramp; e.interpolation='B_SPLINE'; stops=[(0,(.95,.62,.86)),(.16,(.98,.80,.62)),(.30,(.95,.96,.66)),(.46,(.58,.95,.78)),(.62,(.55,.86,1)),(.80,(.66,.62,1)),(1,(.95,.62,.86))]
  e.elements[0].color=(*stops[0][1],1); e.elements[1].color=(*stops[-1][1],1)
  for p,q in stops[1:-1]: e.elements.new(p).color=(*q,1)
  K.new(fr,cr.inputs[0]); K.new(cr.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=.82; area((-2.0,2.6,4),.7,3,160); area((3,1,2),.4,3,50)
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=max(vw,vh); C=bpy.data.objects.new('c',cam); C.location=(0,0,4); S.collection.objects.link(C); S.camera=C
S.render.engine='CYCLES'; S.cycles.device='CPU'; S.cycles.samples=samples; S.cycles.use_denoising=mode!='papershade'; S.cycles.max_bounces=3
S.render.resolution_x=int(px*vw/max(vw,vh)); S.render.resolution_y=int(px*vh/max(vw,vh)); S.view_settings.view_transform='Standard'; S.render.image_settings.file_format='PNG'; S.render.filepath=out; bpy.ops.render.render(write_still=True); print('done',time.time()-t0)
