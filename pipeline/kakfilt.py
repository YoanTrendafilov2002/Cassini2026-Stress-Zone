import json,math,numpy as np
from PIL import Image
from scipy import ndimage
O='site/data/kak/';M=json.load(open(O+'meta.json'));pm=json.load(open('site/data/kak/patch.json'))
X0,Y0,NX,NY,z=pm['tiles']
T=np.asarray(Image.open(O+'../kak/terrain.jpg').convert('RGB')).astype(int)
H=np.asarray(Image.open(O+'height.png').convert('RGB')).astype(int);H=H[...,0]*256+H[...,1]-1000
gsw=(T[...,1]-T[...,0]>60)
def tile(lon,lat):n=2**z;return (lon+180)/360*n,(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
L=M['layers'][1];L0,B0,L1,T1=L['geo'];w,h=L['px']
lon=L0+(np.arange(w)+.5)/w*(L1-L0);lat=T1-(np.arange(h)+.5)/h*(T1-B0)
tx=np.array([tile(x,46)[0] for x in lon]);ty=np.array([tile(33,y)[1] for y in lat])
gx=((tx-X0)/NX*T.shape[1]).astype(int).clip(0,T.shape[1]-1);gy=((ty-Y0)/NY*T.shape[0]).astype(int).clip(0,T.shape[0]-1)
hx=((tx-X0)/NX*H.shape[1]).astype(int).clip(0,H.shape[1]-1);hy=((ty-Y0)/NY*H.shape[0]).astype(int).clip(0,H.shape[0]-1)
g=gsw[np.ix_(gy,gx)];g=ndimage.binary_dilation(g,iterations=4)  # ~1.3 km at ~0.0013 deg px
el=H[np.ix_(hy,hx)]
keep=g|(el<8)
print('keep frac',keep.mean())
for sc in L['scenes']:
  f=O+f"1_{sc['d']}.png";a=np.asarray(Image.open(f)).copy()
  for c in (0,2):a[...,c]=np.where(keep,a[...,c],0)
  # drop specks
  a[...,0]=ndimage.binary_opening(a[...,0]>127,iterations=1)*255
  Image.fromarray(a).save(f,optimize=True)
  nw=((a[...,2]>200)).sum()*L['cell'];sc['neu']=round(float(nw),1);sc['km2']=round(float((a[...,0]>127).sum())*L['cell'],1)
print([ (s['d'],s['neu']) for s in L['scenes']])
json.dump(M,open(O+'meta.json','w'))
