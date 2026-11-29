import math,requests,io,numpy as np,concurrent.futures as cf,json
from PIL import Image
from scipy import ndimage
z=5;X=range(10,23);Y=range(7,15)   # lon -67.5..78.75, lat ~ 79..0
def get(xy):
  x,y=xy
  for a in range(4):
    try:
      r=requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',timeout=40);return xy,np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(np.float32)
    except Exception:pass
T=np.zeros((len(Y)*256,len(X)*256),np.float32)
with cf.ThreadPoolExecutor(24) as ex:
  for (x,y),a in ex.map(get,[(x,y) for x in X for y in Y]):
    T[(y-Y[0])*256:(y-Y[0]+1)*256,(x-X[0])*256:(x-X[0]+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
cell=156543.03/2**z*0.7
zz=ndimage.gaussian_filter(T,.8)*1.6;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
def hs(az,alt):
  az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
h=hs(315,40)*.6+hs(270,45)*.2+hs(0,45)*.2;base=.6*math.sin(math.radians(40))+.4*math.sin(math.radians(45))
v=np.clip(0.15+1.1*(h-base)+0.10*np.clip(T/2500,0,1),0.03,0.8)
img=np.stack([v*.96,v*.98,v],2);img[T<=0]=7/255
O='/home/user/dam/site/data/'
Image.fromarray((img*255).astype(np.uint8)).save(O+'skirt.jpg',quality=85)
hd=np.clip(ndimage.zoom(T,.5,order=1),0,6000).astype(np.int32)+1000
q=np.zeros(hd.shape+(3,),np.uint8);q[...,0]=hd>>8;q[...,1]=hd&255;Image.fromarray(q).save(O+'skirt_h.png')
json.dump({'tiles':[X[0],Y[0],len(X),len(Y),z]},open(O+'skirt.json','w'));print(T.shape,hd.shape)
