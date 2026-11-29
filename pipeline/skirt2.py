import math,requests,io,numpy as np,concurrent.futures as cf,json
from PIL import Image
from scipy import ndimage
z=6;X=range(20,47);Y=range(14,31)
def get(xy):
  x,y=xy
  for a in range(4):
    try:
      r=requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',timeout=40);return xy,np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(np.float32)
    except Exception:pass
  return xy,np.full((256,256,3),[128,0,0],np.float32)
T=np.zeros((len(Y)*256,len(X)*256),np.float32)
with cf.ThreadPoolExecutor(24) as ex:
  for (x,y),a in ex.map(get,[(x,y) for x in X for y in Y]):
    T[(y-Y[0])*256:(y-Y[0]+1)*256,(x-X[0])*256:(x-X[0]+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
H,W=T.shape
ty=Y[0]+(np.arange(H)+.5)/H*len(Y);lat=np.degrees(np.arctan(np.sinh(math.pi*(1-2*ty/2**z))))
cell=(156543.03/2**z*np.cos(np.radians(lat)))[:,None]*1.0
land=T>0;zz=np.where(land,T,0)*2.2;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
def hs(az,alt):
  az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
h=hs(315,40)*.5+hs(270,45)*.2+hs(0,45)*.15+hs(225,50)*.15
base=.5*math.sin(math.radians(40))+.35*math.sin(math.radians(45))+.15*math.sin(math.radians(50))
e=np.clip(T/2500,0,1)
v=0.15+1.1*(h-base)+0.10*np.sqrt(np.clip(slope/0.5,0,1))+0.07*e
v=np.where(land,np.clip(v,0.03,0.85),0.03)
img=np.stack([v*.96,v*.98,v],2)
im=Image.fromarray((img*255).astype(np.uint8))
if max(im.size)>8192:k=8192/max(im.size);im=im.resize((int(im.size[0]*k),int(im.size[1]*k)),Image.LANCZOS)
O='/home/user/dam/site/data/'
im.save(O+'skirt.jpg',quality=84)
hd=np.clip(ndimage.zoom(T,.25,order=1),0,6000).astype(np.int32)+1000
q=np.zeros(hd.shape+(3,),np.uint8);q[...,0]=hd>>8;q[...,1]=hd&255;Image.fromarray(q).save(O+'skirt_h.png')
json.dump({'tiles':[X[0],Y[0],len(X),len(Y),z]},open(O+'skirt.json','w'));print(T.shape,im.size,hd.shape)