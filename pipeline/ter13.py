import math,requests,io,numpy as np,concurrent.futures as cf,json
from PIL import Image
def t(lon,lat,z):n=2**z;return (lon+180)/360*n,(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
z=13;xa,ya=t(25.70,44.02,z);xb,yb=t(26.20,43.70,z);X=range(int(xa),int(xb)+1);Y=range(int(ya),int(yb)+1)
M=np.zeros((len(Y)*256,len(X)*256),np.float32)
def get(xy):
  x,y=xy
  for a in range(3):
    try:
      r=requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',timeout=30);a=np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(np.float32);return xy,a
    except Exception:pass
with cf.ThreadPoolExecutor(16) as ex:
  for (x,y),a in ex.map(get,[(x,y) for x in X for y in Y]):
    M[(y-Y[0])*256:(y-Y[0]+1)*256,(x-X[0])*256:(x-X[0]+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
np.save('ter13.npy',M);json.dump([X[0],Y[0],len(X),len(Y),z],open('ter13.json','w'));print(M.shape,M.min(),M.max())
