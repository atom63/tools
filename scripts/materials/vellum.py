# A sheet of tracing paper lying on a table: it rests on it in places and stands off in others. Upper half: how it leans
# across (red) and down (green), 0.5 is flat, and how far it stands off (blue). Lower half: where its fold left it white.
import sys,numpy as np
from PIL import Image
out=sys.argv[1]; r=np.random.default_rng(11); W,H=1000,1250
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
def noise(cx,cy):
  g=r.standard_normal((int(H/cy)+3,int(W/cx)+3)).astype(np.float32)
  return np.asarray(Image.fromarray(g).resize((W,H),Image.BICUBIC,box=(.5,.5,.5+W/cx,.5+H/cy)),np.float32)
sm=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def blur(a,s):
  p=np.pad(a,96,mode='reflect'); fy=np.fft.fftfreq(p.shape[0])[:,None]; fx=np.fft.rfftfreq(p.shape[1])[None]
  return np.fft.irfft2(np.fft.rfft2(p)*np.exp(-2*(np.pi*s)**2*(fx**2+fy**2)),p.shape)[96:-96,96:-96].astype(np.float32)
u,v=xx/W,yy/H
# It has been damp or in a hand, so it waves; the waves are long and run mostly down the sheet.
wave=4.5*noise(330,620)+1.2*noise(170,340)
# The lower edge and two corners curl up, the top is held.
curl=17*sm(.68,1.05,v+.10*(u-.5))**2+13*np.clip(1-np.hypot(1-u,(v-.02)*1.2)/.42,0,1)**2+7*np.clip(1-np.hypot(u,1-v)/.36,0,1)**2
h=wave-1.5+curl
h=2.2*np.log1p(np.exp(np.clip(h/2.2,-30,30)))
white=np.zeros_like(h)
# It was folded once and opened again: a soft ridge, white along its line.
at=.555*H+2.2*noise(260,260)+.5*noise(40,40)+.012*(xx-W/2); d=yy-at; a=np.abs(d)
h+=5.0*np.exp(-a/30)*np.clip(.75+.3*noise(200,200),.25,1.3); run=sm(-1.6,.6,noise(130,130))
white+=run*(.75*np.exp(-(a/1.0)**1.5)+.20*np.exp(-a/3.5))
h=blur(h,1.3); gy,gx=np.gradient(h);
off=np.clip(blur(h,5)/26,0,1)
print(np.percentile(gx,[1,50,99]).round(3),np.percentile(gy,[1,50,99]).round(3),np.percentile(off,[5,50,95]).round(2))
top=np.stack([np.clip(.5+gx*4,0,1),np.clip(.5+gy*4,0,1),off],-1); low=np.repeat(np.clip(white,0,1)[...,None],3,2)
Image.fromarray((np.concatenate([top,low],0)*255+.5).astype(np.uint8)).save(out,quality=92,subsampling=0)
