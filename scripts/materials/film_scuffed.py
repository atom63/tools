# A film that lies flat and has been handled: the soft light of a lamp on it, and hairlines that show where they run across the way to the lamp.
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
r=np.random.default_rng(7);W,H=1600,2000;S=2
def smooth(n,seed):
  g=np.random.default_rng(seed).random((n*5//4,n)).astype('float32'); return np.asarray(Image.fromarray(g).resize((W,H),3))
yy,xx=np.mgrid[0:H,0:W].astype('float32')
warp=90*(smooth(4,1)-.5),90*(smooth(4,2)-.5)
u=((xx+warp[0]*4)*.8+(yy+warp[1]*4)*.6)
# two lamps' light as broad bands across the sheet
band=np.exp(-((u-900)/260)**2)*.20+np.exp(-((u-1750)/120)**2)*.13+np.exp(-((u-330)/90)**2)*.07
band*=.55+.9*smooth(5,3)
light=band+.018
near=np.clip(np.exp(-((u-900)/620)**2)+.6*np.exp(-((u-1750)/380)**2)+.35*np.exp(-((u-330)/300)**2),0,1)
rub=np.clip((smooth(5,4)-.3)*2,0,1)*.7+.3
edge=np.minimum.reduce([xx,W-xx,yy,H-yy]); rub=np.clip(rub+.9*np.exp(-edge/90),0,1.3)
acc=np.zeros((H,W),'float32')
def layer(n,lmin,lmax,power,wid):
  im=Image.new('L',(W*S,H*S)); d=ImageDraw.Draw(im)
  for _ in range(n):
    x,y=r.random()*W,r.random()*H; L=lmin+(lmax-lmin)*r.random()**power
    a=r.normal(-.95,.8) if r.random()<.5 else r.random()*np.pi; bend=r.normal(0,.35)/max(L,60)
    # the light runs along 0.8,0.6: a line across it flashes
    across=abs(np.sin(a-np.arctan2(.6,.8))); b=(.12+.88*across**3)*(.25+.75*r.random()**2)
    m=max(4,int(L/14)); pts=[]
    for k in range(m+1):
      pts.append((x*S,y*S)); x+=np.cos(a)*L/m; y+=np.sin(a)*L/m; a+=bend*L/m
    on=1
    for k in range(m):
      if r.random()<.12: on=.25+.75*r.random()
      f=np.sin(np.pi*(k+.6)/(m+.2))**.6
      d.line([pts[k],pts[k+1]],fill=int(255*min(1,b*f*on)),width=wid)
  return np.asarray(im.resize((W,H),Image.BOX),np.float32)/255
fine=layer(3400,12,200,2.6,1)+layer(420,120,1000,1.5,1)
deep=layer(70,60,620,2,3)
acc=fine*.9+deep*.8
haze=np.asarray(Image.fromarray(np.clip(fine*255,0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(9)),np.float32)/255
light=light*(1+.35*haze)+acc*rub*(.10+.95*near)+haze*.05*near*rub
# dust and lint
im=Image.new('L',(W*S,H*S)); d=ImageDraw.Draw(im)
for _ in range(900):
  x,y=r.random()*W*S,r.random()*H*S; s=.5+2.4*r.random()**5*2; d.ellipse([x-s,y-s*r.uniform(.5,1),x+s,y+s],fill=int(255*r.random()**1.6))
for _ in range(16):
  x,y=r.random()*W*S,r.random()*H*S; a=r.random()*6.3; p=[]
  for k in range(26): p.append((x,y)); x+=np.cos(a)*4; y+=np.sin(a)*4; a+=r.normal(0,.28)
  d.line(p,fill=int(90+120*r.random()),width=2)
light+=np.asarray(im.resize((W,H),Image.BOX),np.float32)/255*.6
light=1-np.exp(-light*1.15)
Image.fromarray((np.clip(light+r.normal(0,.006,light.shape),0,1)*255).astype('uint8')).save('film-scuffed.png')
