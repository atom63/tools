# A strip of tape pressed on by hand: a cloth strip pushed together in places, flattened, textured and rendered with its alpha.
import bpy,sys,math,random,time,numpy as np
from mathutils import noise,Vector
a=sys.argv; kind=a[1]; seed=int(a[2]); size=int(a[3]); out=a[4]; samples=int(a[5]); t0=time.time(); R=random.Random(seed*97+sum(map(ord,kind)))
K={'masking':dict(col=(.80,.70,.42),rough=.75,spec=.25,slack=1.0,alpha=.93,tex='crepe'),
'kraft':dict(col=(.42,.255,.125),rough=.33,spec=.5,slack=1.1,alpha=1,tex='film'),
'duct':dict(col=(.36,.37,.39),rough=.36,spec=.6,slack=.9,alpha=1,tex='weave'),
'clear':dict(col=(.9,.9,.9),rough=.08,spec=.5,slack=1.0,alpha=.06,tex='film'),
'matte':dict(col=(.92,.92,.90),rough=.55,spec=.4,slack=.7,alpha=.30,tex='film'),
'black':dict(col=(.012,.012,.013),rough=.28,spec=.5,slack=.8,alpha=1,tex='vinyl'),
'white':dict(col=(.80,.79,.76),rough=.5,spec=.4,slack=.9,alpha=1,tex='weave')}[kind]
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
L,W=6.0,1.0; nx,ny=760,126
bpy.ops.mesh.primitive_grid_add(x_subdivisions=nx,y_subdivisions=ny,size=1); o=bpy.context.object; o.scale=(L*1.04,W,1); bpy.ops.object.transform_apply(scale=True)
me=o.data; off=Vector((seed*5.1+sum(map(ord,kind))*.37,3.7,0))
for v in me.vertices: v.co.z=.02+.006*noise.noise(v.co*3+off)+.002*noise.noise(v.co*14+off)
uv=[(v.co.x,v.co.y) for v in me.vertices]
G=[]
for k in range(8):
  x=-L/2+(k+.5)*L/8+R.uniform(-.25,.25)
  for y in(-1,1):
    if R.random()<.62:
      t=R.uniform(-.8,.8); G.append((Vector((x+t*.3*y,y*R.uniform(.2,.5),0)),R.uniform(.04,.09),Vector((R.uniform(-.07,.07),-y*R.uniform(.01,.045),0))*K['slack']))
vg=o.vertex_groups.new(name='pin'); o.shape_key_add(name='b'); mv=o.shape_key_add(name='m')
for v in me.vertices:
  w=0;d=Vector()
  for p,r,m in G:
    if (Vector((v.co.x,v.co.y,0))-p).length<r: w=1;d=m
  if abs(v.co.x)>L*.52-.02: w=1; d=Vector((-math.copysign(.03,v.co.x),0,0))
  if w: vg.add([v.index],1.0,'REPLACE'); mv.data[v.index].co=v.co+d+Vector((0,0,-.012))
mv.value=0; mv.keyframe_insert('value',frame=1); mv.value=1; mv.keyframe_insert('value',frame=22)
c=o.modifiers.new('c','CLOTH'); s=c.settings; s.quality=5; s.mass=.05; s.effector_weights.gravity=.6
s.tension_stiffness=60; s.compression_stiffness=60; s.shear_stiffness=40; s.bending_stiffness=.02 if K['tex'] in('film','crepe') else .06
s.tension_damping=s.compression_damping=s.shear_damping=8; s.vertex_group_mass='pin'
c.collision_settings.distance_min=.002; c.collision_settings.use_self_collision=False; c.point_cache.frame_end=36
def plate(z):
  bpy.ops.mesh.primitive_plane_add(size=8,location=(0,0,z)); q=bpy.context.object; q.modifiers.new('k','COLLISION'); q.collision.thickness_outer=.002; q.collision.cloth_friction=10; q.hide_render=True; return q
plate(0); ce=plate(.12); ce.keyframe_insert('location',frame=4); ce.location.z=.022; ce.keyframe_insert('location',frame=30)
for f in range(1,37): S.frame_set(f)
print('sim',time.time()-t0,flush=True)
e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data; v=np.empty(len(e.vertices)*3,np.float32); e.vertices.foreach_get('co',v)
g=v.reshape(ny+1,nx+1,3)
for _ in range(2):
  p=np.pad(g,((1,1),(1,1),(0,0)),'edge'); g=.5*g+.125*(p[:-2,1:-1]+p[2:,1:-1]+p[1:-1,:-2]+p[1:-1,2:])
np.savez(f'tape-{kind}-{seed}.npz',g=g,uv=np.array(uv,np.float32))
