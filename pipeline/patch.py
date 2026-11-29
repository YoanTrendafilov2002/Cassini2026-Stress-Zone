import math,requests,io,numpy as np,concurrent.futures as cf,json,sys,os
from PIL import Image
from scipy import ndimage
name,lon0,lat0,lon1,lat1,z,ds=sys.argv[1],*map(float,sys.argv[2:6]),int(sys.argv[6]),int(sys.argv[7])
def t(lon,lat,z):n=2**z;return (lon+180)/360*n,(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
xa,ya=t(lon0,lat1,z);xb,yb=t(lon1,lat0,z);X=range(int(xa),int(xb)+1);Y=range(int(ya),int(yb)+1)
def fetch(url,conv):
  for a in range(4):
    try:
      r=requests.get(url,timeout=40)
      if r.status_code==404:return None
      return np.asarray(Image.open(io.BytesIO(r.content)).convert(conv)).astype(np.float32)
    except Exception:pass
T=np.zeros((len(Y)*256,len(X)*256),np.float32);G=np.zeros_like(T)
def get(xy):
  x,y=xy
  a=fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png','RGB')
  g=fetch(f'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png','RGBA')
  return xy,a,g
with cf.ThreadPoolExecutor(24) as ex:
  for (x,y),a,g in ex.map(get,[(x,y) for x in X for y in Y]):
    sl=np.s_[(y-Y[0])*256:(y-Y[0]+1)*256,(x-X[0])*256:(x-X[0]+1)*256]
    if a is not None:T[sl]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
    if g is not None:
      R,B,A=g[...,0],g[...,2],g[...,3];G[sl]=np.where((A>0)&(R+B>0),B/np.maximum(R+B,1),0)
O=f'/home/user/dam/site/data/{name}/';os.makedirs(O,exist_ok=True)
np.save(f'patch_{name}_T.npy',T);np.save(f'patch_{name}_G.npy',G)
lat=(lat0+lat1)/2;cell=156543.03/2**z*math.cos(math.radians(lat))
zz=ndimage.gaussian_filter(T,1.0)*1.6;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
def hs(az,alt):
  az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
h=hs(315,40)*.6+hs(270,45)*.2+hs(0,45)*.2;base=.6*math.sin(math.radians(40))+.4*math.sin(math.radians(45))
v=np.clip(0.15+1.3*(h-base)+0.08*np.sqrt(np.clip(slope/0.3,0,1))+0.10*np.clip(T/2500,0,1),0.03,0.88)
G=ndimage.gaussian_filter(ndimage.maximum_filter(G,3),1.3)
glow=ndimage.gaussian_filter((G>0.05).astype(np.float32),7)*0.5
t_=np.clip((G-.05)/.9,0,1)[...,None];a=(np.clip(G*1.6,0,1)*(G>0.02))[...,None]
wc=np.array([.10,.36,.37])*(1-t_)+np.array([.25,.90,.80])*t_
img=np.stack([v*.96,v*.98,v],2)*(1-a)+wc*a
img=img+glow[...,None]*np.array([.03,.14,.13])
sea=ndimage.binary_opening(T<=0.5,iterations=2);img[sea]=7/255
im=Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8))
if max(im.size)>8192: k=8192/max(im.size);im=im.resize((int(im.size[0]*k),int(im.size[1]*k)),Image.LANCZOS)
im.save(O+'terrain.jpg',quality=86)
hd=ndimage.zoom(ndimage.gaussian_filter(T,ds/3),1/ds,order=1) if ds>1 else T
hd=np.clip(hd,0,4000).astype(np.int32)+1000
q=np.zeros(hd.shape+(3,),np.uint8);q[...,0]=hd>>8;q[...,1]=hd&255;Image.fromarray(q).save(O+'height.png')
json.dump({'tiles':[X[0],Y[0],len(X),len(Y),z]},open(O+'patch.json','w'))
print(name,T.shape,im.size,hd.shape,T.max(),os.path.getsize(O+'terrain.jpg')//1024,'KB')
