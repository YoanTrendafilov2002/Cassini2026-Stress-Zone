import numpy as np, json, math
from PIL import Image
from scipy import ndimage
G=np.load('gsw13.npy');X0,Y0,z=json.load(open('gsw13.json'))
m=np.asarray(Image.open('/home/user/slider_out/mask25.png').convert('RGBA'))[...,3]>0
m0=np.asarray(Image.open('/home/user/slider_out/mask0.png').convert('RGBA'))[...,3]>0
w=(m|m0).astype(np.float32)
g=(G>0.4).astype(np.float32);ga=ndimage.gaussian_filter(g,2);ga-=ga.mean()
FG=np.fft.fft2(ga)
best=None
for r in np.arange(8,26,0.5):
  s=r/13.77;h,wd=int(w.shape[0]*s),int(w.shape[1]*s)
  mm=np.asarray(Image.fromarray((w*255).astype(np.uint8)).resize((wd,h),Image.BILINEAR))/255.
  mm=ndimage.gaussian_filter(mm,2);P=np.zeros_like(ga);P[:h,:wd]=mm-mm.mean()
  c=np.real(np.fft.ifft2(FG*np.conj(np.fft.fft2(P))))
  # normalise by overlap energy
  dy,dx=np.unravel_index(c.argmax(),c.shape);sc=c.max()/np.sqrt((P**2).sum())
  if dx+wd>G.shape[1] or dy+h>G.shape[0]: continue
  if not best or sc>best[0]: best=(sc,r,dx,dy,wd,h)
  print(round(r,1),dx,dy,round(sc,2))
sc,r,dx,dy,wd,h=best;print('best',best)
n=2**z
def lonlat(px,py):
  tx=X0+px/256;ty=Y0+py/256;return tx/n*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*ty/n))))
L,T=lonlat(dx,dy);R,B=lonlat(dx+wd,dy+h);print('bounds',L,B,R,T)
json.dump({'b':[L,B,R,T],'res':float(r)},open('ruse_bounds.json','w'))
crop=G[dy:dy+h,dx:dx+wd];mm=np.asarray(Image.fromarray((w*255).astype(np.uint8)).resize((wd,h)))
ov=np.stack([(crop*255).astype(np.uint8),mm,np.zeros_like(mm)],2);Image.fromarray(ov).save('/tmp/al4.png')
