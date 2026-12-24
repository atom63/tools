# A strip of tape pressed on by hand: a cloth strip pushed together in places, flattened, textured and rendered with its alpha.
import bpy,sys,math,random,time,numpy as np
from mathutils import noise,Vector
a=sys.argv; kind=a[1]; seed=int(a[2]); size=int(a[3]); out=a[4]; samples=int(a[5]); t0=time.time(); R=random.Random(seed*97+sum(map(ord,kind)))
K={'masking':dict(col=(.86,.70,.40),rough=.75,spec=.25,slack=1.0,alpha=.93,tex='crepe'),
'kraft':dict(col=(.42,.255,.125),rough=.33,spec=.5,slack=1.1,alpha=1,tex='film'),
'duct':dict(col=(.36,.37,.39),rough=.36,spec=.6,slack=.9,alpha=1,tex='weave'),
'clear':dict(col=(.9,.9,.9),rough=.08,spec=.5,slack=1.0,alpha=.06,tex='film'),
'matte':dict(col=(.92,.92,.90),rough=.55,spec=.4,slack=.7,alpha=.30,tex='film'),
'black':dict(col=(.012,.012,.013),rough=.28,spec=.5,slack=.8,alpha=1,tex='vinyl'),
'white':dict(col=(.80,.79,.76),rough=.5,spec=.4,slack=.9,alpha=1,tex='weave')}[kind]
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
L,W=6.0,1.0; nx,ny=760,126
z=np.load(f'tape-{kind}-{seed}.npz'); g=z['g']; uv=z['uv']
for ob in list(S.collection.objects): ob.hide_render=True
i=np.arange((nx+1)*(ny+1)).reshape(ny+1,nx+1); F=np.stack([i[:-1,:-1],i[:-1,1:],i[1:,1:],i[1:,:-1]],-1).reshape(-1,4)
nm=bpy.data.meshes.new('n'); nm.from_pydata(g.reshape(-1,3).tolist(),[],F.tolist()); nm.polygons.foreach_set('use_smooth',[True]*len(nm.polygons))
ul=nm.uv_layers.new(name='u'); li=np.empty(len(nm.loops),np.int32); nm.loops.foreach_get('vertex_index',li); ul.data.foreach_set('uv',np.array(uv,np.float32)[li].ravel())
r=bpy.data.objects.new('r',nm); S.collection.objects.link(r); ss=r.modifiers.new('s','SUBSURF'); ss.levels=ss.render_levels=1
m=bpy.data.materials.new('t'); m.use_nodes=True; N=m.node_tree.nodes; X=m.node_tree.links; B=N['Principled BSDF']
B.inputs['Roughness'].default_value=K['rough']; B.inputs['Specular IOR Level'].default_value=K['spec']
UV=N.new('ShaderNodeUVMap'); UV.uv_map='u'
def nz(sx,sy,scale,detail=4,rough=.6):
  mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(sx,sy,1); mp.inputs['Location'].default_value=(seed*3.1,seed,0); X.new(UV.outputs[0],mp.inputs[0]); t=N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=detail; t.inputs['Roughness'].default_value=rough; X.new(mp.outputs[0],t.inputs[0]); return t.outputs['Fac'] if 'Fac' in t.outputs else t.outputs[0]
def math_(op,x,y):
  q=N.new('ShaderNodeMath'); q.operation=op
  for k,z in enumerate((x,y)):
    if isinstance(z,(int,float)): q.inputs[k].default_value=z
    else: X.new(z,q.inputs[k])
  return q.outputs[0]
def wave(ax,scale,dist=.4):
  q=N.new('ShaderNodeTexWave'); q.bands_direction=ax; q.inputs['Scale'].default_value=scale; q.inputs['Distortion'].default_value=dist; q.inputs['Detail Scale'].default_value=2; X.new(UV.outputs[0],q.inputs[0]); return q.outputs['Fac']
if K['tex']=='crepe': h=math_('ADD',math_('MULTIPLY',nz(6,1,22,6,.7),1.0),math_('MULTIPLY',nz(1,1,170),.5)); dist=.010; st=.65
elif K['tex']=='weave': h=math_('ADD',math_('ADD',math_('MULTIPLY',wave('X',26),.6),math_('MULTIPLY',wave('Y',15),.45)),math_('MULTIPLY',nz(1,1,14),.8)); dist=.006; st=.28
elif K['tex']=='vinyl': h=math_('ADD',nz(1,5,7,3,.5),math_('MULTIPLY',nz(1,1,220),.12)); dist=.010; st=.25
else: h=math_('ADD',nz(1,2.2,6,5,.55),math_('MULTIPLY',nz(1,1,90),.10)); dist=.012; st=.22
b=N.new('ShaderNodeBump'); b.inputs['Strength'].default_value=st; b.inputs['Distance'].default_value=dist; X.new(h,b.inputs['Height']); X.new(b.outputs[0],B.inputs['Normal'])
mx=N.new('ShaderNodeMix'); mx.data_type='RGBA'; c0=K['col']; amt=.88 if kind!='black' else .8
mx.inputs[6].default_value=(*[q*amt for q in c0],1); mx.inputs[7].default_value=(*[min(1,q*1.08) for q in c0],1)
fine=nz(3,1,60,8,.75) if K['tex'] in('crepe','film') else nz(1,1,9,6,.6)
rp=N.new('ShaderNodeMapRange'); rp.inputs[1].default_value=.3; rp.inputs[2].default_value=.7; X.new(fine,rp.inputs[0]); X.new(rp.outputs[0],mx.inputs[0]); X.new(mx.outputs[2],B.inputs['Base Color'])
if K['alpha']<1:
  # Clear film: what is under it shows, its gloss stays whole.
  T=N.new('ShaderNodeBsdfTransparent'); mi=N.new('ShaderNodeMixShader'); Gl=N.new('ShaderNodeBsdfGlossy'); Gl.inputs['Roughness'].default_value=K['rough']; X.new(b.outputs[0],Gl.inputs['Normal'])
  D=N.new('ShaderNodeBsdfDiffuse'); X.new(mx.outputs[2],D.inputs[0]); X.new(b.outputs[0],D.inputs['Normal']); mi.inputs[0].default_value=K['alpha']; X.new(T.outputs[0],mi.inputs[1]); X.new(D.outputs[0],mi.inputs[2])
  Fr=N.new('ShaderNodeFresnel'); Fr.inputs[0].default_value=2.1 if kind=='clear' else 1.6; X.new(b.outputs[0],Fr.inputs[1]); m2=N.new('ShaderNodeMixShader'); X.new(Fr.outputs[0],m2.inputs[0]); X.new(mi.outputs[0],m2.inputs[1]); X.new(Gl.outputs[0],m2.inputs[2]); X.new(m2.outputs[0],N['Material Output'].inputs[0])
nm.materials.append(m)
# ground so folds get their shade; it does not show itself
def area(loc,sx,sy,en):
  l=bpy.data.lights.new('l','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=en; q=bpy.data.objects.new('l',l); q.location=loc; q.rotation_euler=(-Vector(loc)).to_track_quat('-Z','Y').to_euler(); S.collection.objects.link(q)
area((-3.6,3.6,2.8),1.0,2.6,190 if kind!='clear' else 620); area((3.5,-2.4,3),2,2,30)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.42,.425,.43,1) if kind!='clear' else (.1,.1,.1,1)
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=L; C=bpy.data.objects.new('c',cam); C.location=(0,0,4); S.collection.objects.link(C); S.camera=C
S.render.engine='CYCLES'; S.cycles.device='CPU'; S.cycles.samples=samples; S.cycles.use_denoising=samples<40; S.cycles.max_bounces=5; S.render.film_transparent=True
S.render.resolution_x=size; S.render.resolution_y=int(size*1.06/L); S.view_settings.view_transform='Standard'; S.render.image_settings.file_format='PNG'; S.render.image_settings.color_mode='RGBA'; S.render.filepath=out
bpy.ops.render.render(write_still=True); print('done',time.time()-t0)
