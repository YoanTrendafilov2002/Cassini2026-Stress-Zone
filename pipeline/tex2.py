import numpy as np, math, json
from PIL import Image
from scipy import ndimage
dem=np.load('dem.npy');H,W=dem.shape
tx0,ty0,tx1,ty1=map(float,open('extent.txt').read().split())
TH=8192;TW=round(W*TH/H)
# hillshade at native then upsample
ty=ty0+(np.arange(H)+.5)/H*(ty1-ty0);lat=np.degrees(np.arctan(np.sinh(math.pi*(1-2*ty/128))))
cell=1222.99*np.cos(np.radians(lat))[:,None];land=dem>0
z=np.where(land,dem,0)*2.2;gy,gx=np.gradient(z);gx/=cell;gy/=cell
slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
def hs(az,alt):
  az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
h=hs(315,40)*.5+hs(270,45)*.2+hs(0,45)*.15+hs(225,50)*.15
base=.5*math.sin(math.radians(40))+.35*math.sin(math.radians(45))+.15*math.sin(math.radians(50))
e=np.clip(dem/2500,0,1)
v=0.15+1.1*(h-base)+0.10*np.sqrt(np.clip(slope/0.5,0,1))+0.07*e
v=np.where(land,np.clip(v,0.03,0.85),0.03)
V=np.asarray(Image.fromarray(v.astype(np.float32)).resize((TW,TH),Image.BICUBIC))
L=np.asarray(Image.fromarray(land.astype(np.uint8)*255).resize((TW,TH),Image.BILINEAR))>127
# water occurrence z8 crop
G=np.load('gsw8.npy').astype(np.float32)/255
gx0=(tx0*2-120)*256;gy0=(ty0*2-55)*256;gx1=(tx1*2-120)*256;gy1=(ty1*2-55)*256
G=G[int(gy0):int(gy1),int(gx0):int(gx1)]
G=ndimage.maximum_filter(G,2)
O=np.asarray(Image.fromarray(G).resize((TW,TH),Image.BILINEAR))
O=np.where(L|(O>0.02),O,0)  # keep inland
O=np.where(L,O,0)
glow=ndimage.gaussian_filter((O>0.05).astype(np.float32),3)*0.5
# compose
grey=np.stack([V*.96,V*.98,V*1.0],2)
teal_lo=np.array([.10,.36,.37]);teal_hi=np.array([.25,.90,.80])
o=O[...,None];t=np.clip((o-.05)/.9,0,1)
wc=teal_lo*(1-t)+teal_hi*t
alpha=np.clip(o*1.6,0,1)*(o>0.02)
img=grey*(1-alpha)+wc*alpha
img=img+glow[...,None]*np.array([.03,.14,.13])
Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)).save('/home/user/dam/site/data/terrain.jpg',quality=88)
print(TW,TH)
