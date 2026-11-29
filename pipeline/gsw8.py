import math,requests,io,numpy as np,concurrent.futures as cf
from PIL import Image
z=8;X=range(120,154);Y=range(55,103)
M=np.zeros((len(Y)*256,len(X)*256),np.uint8)
def get(xy):
  x,y=xy
  for a in range(3):
    try:
      r=requests.get(f'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png',timeout=30)
      if r.status_code==404:return xy,None
      a=np.asarray(Image.open(io.BytesIO(r.content)).convert('RGBA')).astype(np.float32);return xy,a
    except Exception:pass
  return xy,None
n=0
with cf.ThreadPoolExecutor(24) as ex:
  for (x,y),a in ex.map(get,[(x,y) for x in X for y in Y]):
    if a is None:continue
    n+=1;occ=np.where(a[...,3]>0,np.maximum(1,255*a[...,2]/np.maximum(a[...,0]+a[...,2],1)),0)
    M[(y-55)*256:(y-54)*256,(x-120)*256:(x-119)*256]=occ.astype(np.uint8)
np.save('gsw8.npy',M);print(n,M.shape)
