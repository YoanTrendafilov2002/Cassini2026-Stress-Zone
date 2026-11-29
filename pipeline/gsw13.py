import math,requests,io,numpy as np,concurrent.futures as cf,json
from PIL import Image
def t(lon,lat,z):n=2**z;return (lon+180)/360*n,(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
z=13;xa,ya=t(25.55,44.12,z);xb,yb=t(26.45,43.62,z)
X=range(int(xa),int(xb)+1);Y=range(int(ya),int(yb)+1)
M=np.zeros((len(Y)*256,len(X)*256),np.float32)
def get(xy):
  x,y=xy
  for a in range(3):
    try:
      r=requests.get(f'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png',timeout=30)
      if r.status_code==404:return xy,None
      a=np.asarray(Image.open(io.BytesIO(r.content)).convert('RGBA')).astype(np.float32);return xy,a
    except Exception:pass
  return xy,None
with cf.ThreadPoolExecutor(16) as ex:
  for (x,y),a in ex.map(get,[(x,y) for x in X for y in Y]):
    if a is None:continue
    occ=np.where(a[...,3]>0,a[...,2]/np.maximum(a[...,0]+a[...,2],1),0)
    M[(y-Y[0])*256:(y-Y[0]+1)*256,(x-X[0])*256:(x-X[0]+1)*256]=occ
np.save('gsw13.npy',M);json.dump([X[0],Y[0],z],open('gsw13.json','w'))
Image.fromarray((M*255).astype(np.uint8)).resize((M.shape[1]//4,M.shape[0]//4)).save('/tmp/gsw13.png');print(M.shape,M.max())
