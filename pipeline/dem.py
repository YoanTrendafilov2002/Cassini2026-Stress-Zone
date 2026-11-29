import numpy as np, math
from PIL import Image
X0,X1,Y0,Y1=60,76,27,51
W=(X1-X0+1)*256;H=(Y1-Y0+1)*256
dem=np.zeros((H,W),np.float32)
for x in range(X0,X1+1):
  for y in range(Y0,Y1+1):
    a=np.asarray(Image.open(f'/home/user/dam/raw/tiles/7_{x}_{y}.png').convert('RGB')).astype(np.float32)
    dem[(y-Y0)*256:(y-Y0+1)*256,(x-X0)*256:(x-X0+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
def tile(lon,lat,z=7):
  n=2**z;return (lon+180)/360*n,(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
tx0,ty0=tile(-11,71);tx1,ty1=tile(35,34)
px0,py0=int((tx0-X0)*256),int((ty0-Y0)*256);px1,py1=int((tx1-X0)*256),int((ty1-Y0)*256)
dem=dem[py0:py1,px0:px1]
print(dem.shape,dem.min(),dem.max())
np.save('/home/user/dam/work/dem.npy',dem)
open('/home/user/dam/work/extent.txt','w').write(f'{tx0} {ty0} {tx1} {ty1}')
