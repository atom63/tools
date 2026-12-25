# What years of handling leave on an acrylic sheet. Upper half: hairlines, split by the way they run (red along x, green along y,
# blue along the diagonal), so the shader can light them from anywhere. Lower half: fingerprints (red), wipes and palms (green), dust (blue).
import numpy as np
from PIL import Image,ImageDraw
W,H=1600,2000;S=2
def smooth(n,seed,w=W,h=H):
  g=np.random.default_rng(seed).random((max(2,n*h//w),n)).astype('float32'); return np.asarray(Image.fromarray(g).resize((w,h),3)).clip(0,1)
def blur(a,s):
  n=int(3*s+1); k=np.exp(-.5*(np.arange(-n,n+1)/s)**2); k/=k.sum()
  for axis in(0,1): a=np.apply_along_axis(np.convolve,axis,np.pad(a,[(n,n) if i==axis else (0,0) for i in(0,1)],'edge'),k,'valid')
  return a

# --- hairlines ---
def hairlines(seed,sets):
  r=np.random.default_rng(seed); out=np.zeros((H,W,3),'float32'); worn=smooth(5,seed+9)
  for n,lmin,lmax,power,wide,gain in sets:
    ims=[Image.new('L',(W*S,H*S)) for _ in range(3)]; ds=[ImageDraw.Draw(i) for i in ims]
    for _ in range(n):
      x,y=r.random()*W,r.random()*H
      if r.random()>.25+1.1*worn[int(y),int(x)]**1.5: continue
      L=lmin+(lmax-lmin)*r.random()**power
      # Half of them follow the hand that wiped it, the rest run anywhere.
      a=r.normal(-.5,.35) if r.random()<.62 else r.random()*np.pi
      b=gain*(.12+.88*r.random()**2.6); bend=r.normal(0,.22)/max(L,80); m=max(4,int(L/12)); on=1.
      # A family: grit under the cloth draws two or three lines side by side.
      for k in range(1+(r.random()<.22)*r.integers(1,4)):
        px,py,pa=x+k*r.normal(0,5),y+k*r.normal(0,5),a+r.normal(0,.015); f0=b*(1 if k==0 else r.uniform(.3,.9))
        for i in range(m):
          if r.random()<.16: on=.1+.9*r.random()
          qx,qy=px+np.cos(pa)*L/m,py+np.sin(pa)*L/m; v=f0*on*np.sin(np.pi*(i+.6)/(m+.2))**.5
          for d,p in zip(ds,(np.cos(pa)**2,np.sin(pa)**2,np.cos(pa-np.pi/4)**2)): d.line([(px*S,py*S),(qx*S,qy*S)],fill=int(255*min(1,v*p)),width=wide)
          px,py=qx,qy; pa+=bend*L/m
    out=np.maximum(out,np.stack([np.asarray(i.resize((W,H),Image.BOX),'float32')/255 for i in ims],-1))
  return out

# --- fingerprints: ridges grown out of noise by filters turned along the flow of a finger (after SFinGe, Cappelli 2004) ---
N=256
def ridges(seed):
  r=np.random.default_rng(seed); yy,xx=np.mgrid[0:N,0:N].astype('float32'); z=xx+1j*yy
  kind=r.choice(['loop','loop','whorl','arch']); lean=r.choice([-1,1])
  z=np.conj(z); at=lambda x,y:(N*(.5+x)+r.normal(0,7))-1j*(N*(.5+y)+r.normal(0,7)); ang=lambda p:np.angle(z-p)
  # Sherlock and Monro 1993: ridges turn half round about a core, and the other way about a delta.
  if kind=='loop': o=.5*(ang(at(0,-.06))-ang(at(.27*lean,.33)))
  elif kind=='whorl': d=r.uniform(.03,.08); o=.5*(ang(at(0,-.04-d))+ang(at(0,-.04+d))-ang(at(-.34,.36))-ang(at(.34,.36)))
  else: o=np.arctan(1.5*np.exp(-((yy/N-.62)/.3)**2)*np.exp(-((xx/N-.5)/.2)**2)*-(xx/N-.5)/.14)
  o=-o+.10*(smooth(4,seed+3,N,N)-.5)
  B=16
  fx,fy=np.meshgrid(np.fft.fftfreq(N),np.fft.fftfreq(N)); im=r.normal(0,1,(N,N))*(r.random((N,N))<.02); bins=((o%np.pi)/np.pi*B).astype(int)%B
  banks=[]
  for b in range(B):
    t=(b+.5)*np.pi/B+np.pi/2; f=1/8.4; u,v=np.cos(t)*f,np.sin(t)*f; s=.021
    banks.append(np.exp(-((fx-u)**2+(fy-v)**2)/(2*s*s))+np.exp(-((fx+u)**2+(fy+v)**2)/(2*s*s)))
  for _ in range(26):
    F=np.fft.fft2(im); sides=np.stack([np.fft.ifft2(F*b).real for b in banks]); im=np.take_along_axis(sides,bins[None],0)[0]; im=np.tanh(im/(im.std()+1e-6)*1.6)
  return im
def finger(seed):
  r=np.random.default_rng(seed+500); im=ridges(seed); yy,xx=np.mgrid[0:N,0:N]/N-.5
  # The pad presses hardest in its middle and leaves a ragged rim; skin is dry in places, and pores leave holes.
  tilt=r.normal(0,.10,2); d=np.sqrt(((xx-tilt[0]*.4)/.33)**2+((yy-tilt[1]*.4)/.44)**2); edge=.16*(smooth(7,seed+1,N,N)-.5)+.10*(smooth(30,seed+2,N,N)-.5)
  press=np.clip((1-d-edge)/.22,0,1)
  wet=np.clip(.62+.9*(smooth(6,seed+5,N,N)-.42)+.5*(smooth(60,seed+6,N,N)-.5),.05,1.15)
  line=np.clip((im+.18+.55*(wet-.6))/.5,0,1); pores=blur((r.random((N,N))<.012).astype('float32'),.9)*5
  body=line*(1-np.clip(pores,0,.7))*(.8+.4*r.random((N,N)))
  # A film of grease fills the furrows where it was pressed wet.
  return np.clip(press**.7*wet*(.86*body+.14),0,1)
def stamp(on,g,x,y,size,turn,gain,drag=0):
  im=Image.fromarray(g.astype('float32'))
  if drag:
    a=np.pad(np.asarray(im),70); size*=(N+140)/N; im=Image.fromarray(np.mean([np.roll(a,(int(k*drag*.1),int(k*drag*.4)),(0,1))*(1-k/14) for k in range(12)],0).astype('float32')*1.5)
  w=int(size*N/170); im=im.resize((w,w),3).rotate(turn,3,expand=True); a=np.asarray(im)*gain; h,w=a.shape; x0,y0=int(x-w/2),int(y-h/2)
  X0,Y0,X1,Y1=max(0,x0),max(0,y0),min(W,x0+w),min(H,y0+h)
  if X1>X0 and Y1>Y0: on[Y0:Y1,X0:X1]=np.maximum(on[Y0:Y1,X0:X1],a[Y0-y0:Y1-y0,X0-x0:X1-x0])
def handled(seed):
  r=np.random.default_rng(seed); prints=np.zeros((H,W),'float32'); fingers=[finger(seed*31+k) for k in range(9)]
  pick=lambda:fingers[r.integers(len(fingers))]
  # Four fingers of a hand that took the sheet by its side, the thumb of the other, and strays.
  def hand(x,y,to,size,gain):
    for k in range(4):
      along=(k-1.5)*size*1.12; out=[0,26,20,-18][k]; ca,sa=np.cos(to),np.sin(to)
      stamp(prints,fingers[k],x+ca*out-sa*along,y+sa*out+ca*along,size*[.92,1,.97,.8][k],-np.degrees(to)-90+r.normal(0,5),gain*r.uniform(.55,1),drag=9 if r.random()<.18 else 0)
  hand(1370,1290,np.pi+.22,150,1.); hand(250,560,-.35,142,.72)
  stamp(prints,fingers[5],170,1560,205,-28,.95); stamp(prints,fingers[6],1330,330,196,24,.8)
  for _ in range(9): stamp(prints,pick(),r.uniform(80,W-80),r.uniform(80,H-80),r.uniform(130,165),r.uniform(-70,70),r.uniform(.18,.62),drag=r.choice([0,0,0,12,20]))
  # Wipes: a cloth goes round and leaves the grease in fine arcs. Palms: broad and blotched.
  yy,xx=np.mgrid[0:H,0:W].astype('float32'); smear=np.zeros((H,W),'float32')
  for _ in range(11):
    cx,cy=r.uniform(-300,W+300),r.uniform(-300,H+300); rad=np.hypot(xx-cx,yy-cy)+70*(smooth(4,seed+77+_)-.5)+7*(smooth(40,seed+99+_)-.5); R=r.uniform(300,1100); wide=r.uniform(50,130); th=np.arctan2(yy-cy,xx-cx); t0=r.uniform(-3,3)
    dth=np.angle(np.exp(1j*(th-t0))); prof=np.interp((rad-R+wide*1.6).ravel(),np.arange(0,wide*3.2,1.5),blur(r.random((1,len(np.arange(0,wide*3.2,1.5)))).repeat(3,0),1.1)[1]).reshape(H,W)
    smear=np.maximum(smear,np.clip((prof-.38)*2.1,0,1)*np.exp(-((rad-R)/wide)**2)*np.exp(-(dth/r.uniform(.25,.6))**2)*r.uniform(.2,.6)*np.clip(1.7*(smooth(14,seed+55+_)-.15),0,1.1))
  for x,y,sx,sy,g in[(1230,1500,150,210,.5),(330,860,130,170,.38),(820,1840,260,90,.3)]:
    blob=np.exp(-(((xx-x)/sx)**2+((yy-y)/sy)**2)**1.6); smear=np.maximum(smear,g*blob*np.clip(.2+.9*smooth(9,seed+x)+.5*(smooth(37,seed+y)-.5)+.45*(smooth(150,seed+x+y)-.5),0,1.2)**1.5)
  # Dust and lint.
  im=Image.new('L',(W*S,H*S)); d=ImageDraw.Draw(im)
  for _ in range(2300):
    x,y=r.random()*W*S,r.random()*H*S; s=.6+3.4*r.random()**8; d.ellipse([x-s,y-s*r.uniform(.5,1),x+s,y+s],fill=int(40+215*r.random()**1.5))
  for _ in range(26):
    x,y=r.random()*W*S,r.random()*H*S; a=r.random()*6.3; p=[]; turn=r.normal(0,.05)
    for k in range(r.integers(14,46)): p.append((x,y)); x+=np.cos(a)*4; y+=np.sin(a)*4; a+=turn+r.normal(0,.12)
    d.line(p,fill=int(90+120*r.random()),width=2)
  return np.stack([prints,smear,np.asarray(im.resize((W,H),Image.BOX),'float32')/255],-1)
fine=(6200,14,190,2.6,1,.75); long=(1100,160,1500,1.5,1,1.1); deep=(130,90,900,1.8,2,1.2)
for name,seed in[('acrylic',7),('acrylic-2',23)]:
  a=np.concatenate([hairlines(seed,[fine,long,deep]),handled(seed)],0)
  Image.fromarray((np.clip(a,0,1)*255).astype('uint8')).save(name+'.png')
