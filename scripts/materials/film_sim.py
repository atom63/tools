import bpy,sys,math,random,time
from mathutils import noise,Vector
a=sys.argv; kind=a[1]; seed=int(a[2]); res=int(a[3]); out=a[4]
random.seed(seed); t0=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
W,H=1.6,2.0
M=1.25
nx=int(res*W/H); ny=res
bpy.ops.mesh.primitive_grid_add(x_subdivisions=nx,y_subdivisions=ny,size=1)
o=bpy.context.object; o.scale=(W*M,H*M,1); bpy.ops.object.transform_apply(scale=True)
me=o.data
off=Vector((seed*7.3,seed*1.7,0))
for v in me.vertices: v.co.z=0.03+0.012*noise.noise(v.co*2.5+off)+0.004*noise.noise(v.co*11+off)
# hands: spots that are gripped and drawn together
def grips():
  g=[]; R=random.uniform
  if kind=='pulled':
    ang=math.radians(R(28,42)); d=Vector((math.cos(ang),math.sin(ang),0)); n=Vector((-d.y,d.x,0))
    for k in range(7):
      p=n*(-1.05+k*.35+R(-.08,.08)); q=n*R(-.10,.10)
      g+=[(p+d*R(.5,1.1),R(.03,.09),d*R(.02,.05)+q),(p-d*R(.5,1.1),R(.03,.09),-d*R(.02,.05)-q)]
    return g
  if kind=='sleeve':
    for x in(-1,1):
      for k in range(9): g.append((Vector((x*W*M/2,(-1+k/4)*H*M/2,0)),0.13,Vector((-x*R(.05,.11),R(-.05,.05),0))))
    for y in(-1,1):
      for k in range(4): g.append((Vector(((-.6+k*.4)*W*M/2,y*H*M/2,0)),0.1,Vector((R(-.05,.05),-y*R(.03,.09),0))))
    return g
  for k in range(26):
    p=Vector((R(-1,1),R(-1.25,1.25),0)); q=Vector((R(-1,1),R(-1,1),0)).normalized()
    g.append((p,R(.015,.05),q*R(.05,.12)-p*.09))
  return g
G=grips()
vg=o.vertex_groups.new(name='pin')
base=o.shape_key_add(name='base'); mv=o.shape_key_add(name='move')
for v in me.vertices:
  w=0;d=Vector()
  for p,r,m in G:
    q=(Vector((v.co.x,v.co.y,0))-p).length/r
    if q<1: k=1; w=1; d=d+m
  if kind=='crumpled' and (abs(v.co.x)>W*M/2-.02 or abs(v.co.y)>H*M/2-.02): w=1; d=-v.co*.09; d.z=0
  if w: vg.add([v.index],1.0,'REPLACE'); mv.data[v.index].co=v.co+d
mv.value=0; mv.keyframe_insert('value',frame=1); mv.value=1; mv.keyframe_insert('value',frame=28)
c=o.modifiers.new('c','CLOTH'); s=c.settings
s.quality=5; s.mass=0.05; s.air_damping=1; s.effector_weights.gravity=0.15
s.tension_stiffness=60; s.compression_stiffness=60; s.shear_stiffness=40; s.bending_stiffness={'crumpled':.006,'pulled':.01,'sleeve':.03}[kind]
s.tension_damping=8;s.compression_damping=8;s.shear_damping=8;s.bending_damping=0.1
s.vertex_group_mass='pin'
c.collision_settings.use_collision=True; c.collision_settings.distance_min=0.002; c.collision_settings.use_self_collision=False; c.collision_settings.collision_quality=2
c.point_cache.frame_end=40
bpy.ops.mesh.primitive_plane_add(size=6); fl=bpy.context.object; fl.modifiers.new('k','COLLISION'); fl.collision.thickness_outer=0.002; fl.collision.cloth_friction=8; fl.hide_render=True
bpy.ops.mesh.primitive_plane_add(size=6,location=(0,0,.22)); ce=bpy.context.object; ce.modifiers.new('k','COLLISION'); ce.collision.thickness_outer=0.002; ce.collision.cloth_friction=2
top={'crumpled':.045,'pulled':.035,'sleeve':.05}[kind]
ce.keyframe_insert('location',frame=6); ce.location.z=top; ce.keyframe_insert('location',frame=34)
for f in range(1,41): S.frame_set(f)
print('sim',time.time()-t0,flush=True)

import numpy as np
dg=bpy.context.evaluated_depsgraph_get(); e=o.evaluated_get(dg).data
v=np.empty(len(e.vertices)*3,np.float32); e.vertices.foreach_get('co',v); np.savez(out,v=v.reshape(-1,3),nx=nx,ny=ny)
