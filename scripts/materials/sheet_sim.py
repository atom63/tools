# Flat sheets that have been handled: vinyl pressed on with bubbles and creases, tracing paper that bows, paper that was crumpled and smoothed.
import bpy,sys,math,random,time,numpy as np
from mathutils import noise,Vector
a=sys.argv; kind=a[1]; seed=int(a[2]); t0=time.time(); R=random.Random(seed*31+sum(map(ord,kind)))
W,H,n,grips,pull,bend,top=dict(vinyl=(2.1,2.1,300,9,.035,.03,.020),trace=(1.7,2.1,250,9,.03,.25,.05),paper=(1.75,2.15,340,46,.075,.05,.03))[kind]
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
nx,ny=int(n*W/H),n
bpy.ops.mesh.primitive_grid_add(x_subdivisions=nx,y_subdivisions=ny,size=1); o=bpy.context.object; o.scale=(W,H,1); bpy.ops.object.transform_apply(scale=True); me=o.data; off=Vector((seed*5.1,kind.__len__()*3.3,0))
for v in me.vertices: v.co.z=.02+.008*noise.noise(v.co*2.6+off)+.002*noise.noise(v.co*13+off)
G=[]
for k in range(grips):
  p=Vector((R.uniform(-.5,.5)*W,R.uniform(-.5,.5)*H,0)); t=R.uniform(0,6.28); m=pull*R.uniform(.4,1.3)
  if kind=='vinyl' and k<6:  # hands press the rim, not the middle
    e=R.choice(((1,0),(-1,0),(0,1),(0,-1))); p=Vector((e[0]*W*.46 or p.x*.8,e[1]*H*.46 or p.y*.8,0)); 
  G.append((p,R.uniform(.015,.05),Vector((math.cos(t)*m,math.sin(t)*m,0))))
vg=o.vertex_groups.new(name='pin'); o.shape_key_add(name='b'); mv=o.shape_key_add(name='m')
for v in me.vertices:
  w=0;d=Vector()
  for p,r,m in G:
    if (Vector((v.co.x,v.co.y,0))-p).length<r: w=1;d=m
  if w: vg.add([v.index],1.0,'REPLACE'); mv.data[v.index].co=v.co+d+Vector((0,0,-.012))
mv.value=0; mv.keyframe_insert('value',frame=1); mv.value=1; mv.keyframe_insert('value',frame=22)
c=o.modifiers.new('c','CLOTH'); s=c.settings; s.quality=5; s.mass=.05; s.effector_weights.gravity=.6
s.tension_stiffness=60; s.compression_stiffness=60; s.shear_stiffness=40; s.bending_stiffness=bend; s.tension_damping=s.compression_damping=s.shear_damping=8; s.vertex_group_mass='pin'
if kind=='paper': s.use_internal_springs=False; 
c.collision_settings.distance_min=.002; c.collision_settings.use_self_collision=False; c.point_cache.frame_end=36
def plate(z):
  bpy.ops.mesh.primitive_plane_add(size=8,location=(0,0,z)); q=bpy.context.object; q.modifiers.new('k','COLLISION'); q.collision.thickness_outer=.002; q.collision.cloth_friction=6; return q
plate(0); ce=plate(.14); ce.keyframe_insert('location',frame=4); ce.location.z=top; ce.keyframe_insert('location',frame=30)
for f in range(1,37): S.frame_set(f)
e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data; v=np.empty(len(e.vertices)*3,np.float32); e.vertices.foreach_get('co',v); g=v.reshape(ny+1,nx+1,3)
for _ in range(2 if kind!='paper' else 1):
  p=np.pad(g,((1,1),(1,1),(0,0)),'edge'); g=.5*g+.125*(p[:-2,1:-1]+p[2:,1:-1]+p[1:-1,:-2]+p[1:-1,2:])
np.savez(f'sheet-{kind}-{seed}.npz',g=g); print('sim',time.time()-t0)
