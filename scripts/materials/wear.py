# A poster that was folded, carried and unfolded: where its ink is rubbed (red), how it leans to the light (green), where grime settled (blue).
import sys,numpy as np
from PIL import Image,ImageFilter
seed,out=int(sys.argv[1]),sys.argv[2]
r=np.random.default_rng(seed);W,H=1600,2000
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
def noise(cell,aspect=1):
  n=(int(H/cell)+3,int(W/cell/aspect)+3); g=r.standard_normal(n).astype(np.float32)
  return np.asarray(Image.fromarray(g).resize((W,H),Image.BICUBIC,box=(.5,.5,.5+W/cell/aspect,.5+H/cell)),np.float32)
def fbm(cell,k=4,g=.5): return sum(noise(max(2,cell/2**i))*g**i for i in range(k))
def blur(a,s): 
  from numpy.fft import rfft2,irfft2,rfftfreq,fftfreq
  p=np.pad(a,128,mode='reflect'); fy=fftfreq(p.shape[0])[:,None];fx=rfftfreq(p.shape[1])[None]
  return irfft2(rfft2(p)*np.exp(-2*(np.pi*s)**2*(fx**2+fy**2)),p.shape)[128:-128,128:-128].astype(np.float32)
sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
wx,wy=7*fbm(420,3)+1.6*fbm(46,3),7*fbm(420,3)+1.6*fbm(46,3)
X,Y=xx+wx,yy+wy
h=np.zeros((H,W),np.float32); worn=np.zeros_like(h); dirt=np.zeros_like(h)
edge=np.minimum.reduce([xx,W-xx,yy,H-yy])
# The folds it was carried in: halved and halved again, then in thirds or halves the other way.
cols=[.5+r.normal(0,.006)]; rows=[1/3+r.normal(0,.006),2/3+r.normal(0,.006)] if seed%2 else [.25+r.normal(0,.006),.5+r.normal(0,.005),.75+r.normal(0,.006)]
lines=[('c',c*W) for c in cols]+[('r',c*H) for c in rows]
hub=np.zeros_like(h)
for k,(way,at) in enumerate(lines):
  d=(xx+wx*.45-at if way=='c' else yy+wy*.45-at)+r.normal(0,.006)*(yy-H/2 if way=='c' else xx-W/2)
  up=1 if r.random()<.6 else -1; a=np.abs(d)
  h+=up*(5.5*np.exp(-a/5)+13*np.exp(-a/75))
  run=.55+.45*sm(-1,1,fbm(170,3))
  worn+=run*(1.25*np.exp(-(a/2.6)**1.4)+.62*np.exp(-a/9)+.22*np.exp(-a/34)); dirt+=.35*np.exp(-a/16)*run
  # small wrinkles gather along a fold
for c in cols:
  for q in rows:
    d=np.hypot(xx-c*W,yy-q*H); hub+=np.exp(-d/26); 
worn+=1.5*hub*(.6+.4*fbm(20,3)); dirt+=.4*hub
# Crumples: every crease is a straight line of limited reach the sheet bends along; flat facets lie between them.
crack=np.zeros_like(h)
for k in range(170):
  big=k<22; L=r.uniform(260,900) if big else r.uniform(40,260); 
  if big or r.random()<.35: cx,cy=r.random()*W,r.random()*H
  elif r.random()<.5: # near a fold
    way,at=lines[r.integers(len(lines))]; cx,cy=(at+r.normal(0,60),r.random()*H) if way=='c' else (r.random()*W,at+r.normal(0,60))
  else: # near an edge or a corner
    s=r.integers(4); e=abs(r.normal(0,110)); t=r.beta(.7,.7); cx,cy=[(e,t*H),(W-e,t*H),(t*W,e),(t*W,H-e)][s]
  a=r.random()*np.pi; ca,sa=np.cos(a),np.sin(a); reach=L*1.35+30
  x0,x1,y0,y1=[int(v) for v in(max(0,cx-reach),min(W,cx+reach),max(0,cy-reach),min(H,cy+reach))]
  if x1-x0<8 or y1-y0<8: continue
  sl=(slice(y0,y1),slice(x0,x1)); dx,dy=X[sl]-cx,Y[sl]-cy; u=(dx*ca+dy*sa)/(L/2); v=-dx*sa+dy*ca+ (r.normal(0,.05)*L)*u*u
  f=np.clip(1-u*u,0,1)**1.3; wide=L*r.uniform(.10,.24); one=np.sign(r.random()-.45)
  s=r.uniform(.035,.085)*(1.1 if big else 1)
  h[sl]+=one*s*f*(wide*np.exp(-np.abs(v)/wide*(1+.8*(v>0))))
  c=f*np.exp(-(np.abs(v)/1.35)**1.3); crack[sl]=np.maximum(crack[sl],c*r.uniform(.35,1)*(1 if big else .85))
worn+=crack*(.35+.75*sm(-.6,.9,fbm(60,3))); dirt+=.14*blur(crack,5)*3
# Edges and corners, knocked and thumbed.
corner=np.hypot(np.minimum(xx,W-xx),np.minimum(yy,H-yy))
some=sm(-.9,1.3,fbm(300,4))
worn+=(.22+.95*some)*np.exp(-edge/(3+15*some*some))+ .26*some**2*np.exp(-edge/70)+1.3*np.exp(-corner/36)+.3*np.exp(-corner/130)
# Rubs: broad, faint, the way the sheet slid.
c,s=np.cos(.5),np.sin(.5)
worn+=.30*sm(.5,1.9,fbm(380,5))+.13*sm(.2,1.6,fbm(120,4))
worn+=.05*fbm(26,4)
h+=5*fbm(520,3)+.10*fbm(26,3)
L=3.9; gy,gx=np.gradient(h); lit=gx*np.cos(L)+gy*np.sin(L)
lit=lit+.55*blur(lit,1.2)
dirt+=.42*np.exp(-edge/60)*(.4+.6*some)+.18*np.exp(-edge/260)+.22*sm(-.4,1.9,fbm(460,5))+.10*worn.clip(0,1)
# One old tide line, from an edge.
t=fbm(700,6,.5)+1.35*np.exp(-np.hypot(xx-W*(r.random()<.5),yy-H*r.uniform(.55,.95))/330)
tide=t-1.75; dirt+=.17*sm(0,.05,tide)+.42*np.exp(-(tide/.012)**2)*sm(-.8,1.2,fbm(140,3))+.16*np.where(tide>0,np.exp(-tide/.09),0)
rgb=np.stack([np.clip(worn/1.6,0,1),np.clip(.5+lit*.62,0,1),np.clip(dirt/1.5,0,1)],-1)
print(np.percentile(lit,[1,10,50,90,99]).round(3),worn.mean().round(3),dirt.mean().round(3))
Image.fromarray((rgb*255+.5).astype(np.uint8)).save(out,quality=88,subsampling=0)
