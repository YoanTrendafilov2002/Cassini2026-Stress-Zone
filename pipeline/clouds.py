import numpy as np,json,math
from PIL import Image
from scipy import ndimage
rng=np.random.default_rng(7)
X0,Y0,NX,NY,z=json.load(open('../site/data/skirt.json'))['tiles'];k=2**(7-z)
sx0,sy0,sx1,sy1=X0*k,Y0*k,(X0+NX)*k,(Y0+NY)*k
tx0,ty0,tx1,ty1=map(float,open('extent.txt').read().split())
W=2048;H=round(W*(sy1-sy0)/(sx1-sx0))
def fbm(scales,ws):
  v=np.zeros((H,W),np.float32)
  for s,w in zip(scales,ws):
    n=ndimage.gaussian_filter(rng.standard_normal((H,W)).astype(np.float32),s,mode='wrap');v+=w*n/n.std()
  return v/sum(ws)
base=fbm([90,45,22,11,5,2.5],[1,.8,.55,.35,.2,.1])
wx=fbm([60,20],[1,.5])*14;wy=fbm([60,20],[1,.5])*14
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
base=ndimage.map_coordinates(base,[yy+wy,xx+wx],order=1,mode='wrap')
det=fbm([6,3,1.5],[1,.6,.3])
# distance outside the main map (tile units)
tx=sx0+(xx+.5)/W*(sx1-sx0);ty=sy0+(yy+.5)/H*(sy1-sy0)
dx=np.maximum(np.maximum(tx0-tx,tx-tx1),0);dy=np.maximum(np.maximum(ty0-ty,ty-ty1),0)
inside=(tx>tx0)&(tx<tx1)&(ty>ty0)&(ty<ty1)
din=np.minimum(np.minimum(tx-tx0,tx1-tx),np.minimum(ty-ty0,ty1-ty))
d=np.where(inside,-din,np.hypot(dx,dy))
edge=np.clip((d+0.6)/3.5,0,1)          # starts just inside the map edge, full cover ~3 tiles out
dn=d+ndimage.gaussian_filter(base,8)*1.1
band=np.exp(-((dn-0.1)/0.9)**2)
v=base*0.6+det*0.06+edge*0.6+band*0.55-0.32
cov=np.clip(v/0.5,0,1);cov=cov*cov*(3-2*cov)
cov*=np.clip((dn+1.3)/1.0,0,1)          # nothing over the map interior
sh=ndimage.gaussian_filter(base,3);gy,gx=np.gradient(sh)
light=np.clip(0.74+0.3*np.clip(v/0.6,0,1)+det*0.04,0.6,1.0)
rgb=np.stack([light*.93,light*.95,light*.98],2)*255
img=np.dstack([rgb,cov*235]).astype(np.uint8)
Image.fromarray(img,'RGBA').save('../site/data/clouds.png',optimize=True)
Image.fromarray(img,'RGBA').resize((1024,H//2)).save('/tmp/clouds_prev.png')
print(W,H,cov.mean())
