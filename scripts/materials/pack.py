import sys,os
import numpy as np
from PIL import Image,ImageEnhance
O=sys.argv[1].rstrip('/')+'/'
def save(a,n,q=84): 
  im=a if isinstance(a,Image.Image) else Image.fromarray(np.clip(a,0,255).astype('uint8')); im.save(O+n+'.jpg',quality=q,subsampling=0,progressive=False); print(n,im.size,os.path.getsize(O+n+'.jpg')//1024,'KB')
g=lambda p:np.asarray(Image.open(p).convert('L'),np.float32)
for k in['masking','kraft','duct','clear','matte','black','white']:
  t=Image.open(f't-{k}.png').convert('RGBA').resize((1800,318),Image.LANCZOS); a=np.asarray(t,np.float32)
  rgb=a[...,:3].copy(); al=a[...,3]
  # Colour runs on past the edge, so the JPEG has none.
  if k not in('clear','matte'):
    for x in range(rgb.shape[1]):
      ok=np.where(al[:,x]>(230 if k=='masking' else 250))[0]
      if len(ok): rgb[:ok[0]+2,x]=rgb[ok[0]+2,x]; rgb[ok[-1]-1:,x]=rgb[ok[-1]-2,x]
  gain={'masking':1.17,'white':1.13,'kraft':1.12,'duct':1.1,'black':.9,'clear':1.14,'matte':1.06}.get(k,1); rgb*=gain
  if k in('duct','black','white'): m=rgb@np.array([.299,.587,.114],np.float32); rgb=m[...,None]*np.array({'duct':[.985,1,1.03],'black':[1,1,1.02],'white':[1.0,.998,.985]}[k],np.float32)
  if k in('masking',): rgb*=np.array([1.03,1,.98],np.float32)
  if k in('clear','matte'): al=np.clip(al+np.maximum(0,al-np.median(al))*.6,0,255)
  save(np.concatenate([rgb,np.repeat(al[...,None],3,2)],0),'tape-'+k,92 if k=='black' else 88)
def crop(a,m): h,w=a.shape[:2]; return a[int(h*m):int(h*(1-m)),int(w*m):int(w*(1-m))]
def pair(sh,gl,n,m,lift=1):
  s=crop(g(sh),m); l=crop(g(gl),m); s=np.asarray(Image.fromarray(s.astype('uint8')).resize(l.shape[::-1],3),np.float32)
  s=128+(s-np.median(s))*1.3; l=np.maximum(0,l-np.percentile(l,20)); save(np.stack([s,l,np.zeros_like(s)+128],-1),n,88)
pair('s-v1shade.png','s-v1gloss.png','vinyl',.08)
f=Image.open('s-foil.png').convert('RGB'); w,h=f.size; f=f.crop((int(w*.09),int(h*.09),int(w*.91),int(h*.91))); save(ImageEnhance.Contrast(ImageEnhance.Color(f).enhance(1.75)).enhance(1.12),'foil',88)
for k,p in {'crumpled':'crumpled-2','crumpled-2':'crumpled-3','pulled':'pulled-1','pulled-2':'pulled-2','sleeve':'sleeve-2','scuffed':'film-scuffed'}.items():
  save(Image.open(f'{p}.png').convert('L'),'film-'+k,82)
for k in('acrylic','acrylic-2'): save(Image.open(k+'.png').convert('RGB'),k,78)
