import numpy as np,json
from PIL import Image,ImageDraw
from scipy import ndimage
dem=np.load('dem.npy');H,W=dem.shape
G=json.load(open('../site/data/geo.json'))
im=Image.new('L',(W,H),0);d=ImageDraw.Draw(im)
for r in G['rivers']:
  p=r['p'];d.line([(p[i]*W,p[i+1]*H) for i in range(0,len(p),2)],fill=255,width=1)
riv=np.asarray(im)>0
tx0,ty0,tx1,ty1=map(float,open('extent.txt').read().split())
O=np.load('gsw8.npy').astype(np.float32)/255
gx0=(tx0*2-120)*256;gy0=(ty0*2-55)*256;gx1=(tx1*2-120)*256;gy1=(ty1*2-55)*256
O=O[int(gy0):int(gy1),int(gx0):int(gx1)]
O=np.asarray(Image.fromarray(O).resize((W,H),Image.BILINEAR))
Omax=np.asarray(Image.fromarray(ndimage.maximum_filter(np.load('gsw8.npy')[int(gy0):int(gy1),int(gx0):int(gx1)],2)).resize((W,H),Image.NEAREST)).astype(np.float32)/255
perm=(O>0.5)|riv
land=dem>0
rel=np.where(perm&land,ndimage.minimum_filter(dem,3),1e9)
dist,ind=ndimage.distance_transform_edt(~(perm&land),return_indices=True)
relev=rel[ind[0],ind[1]]
hand=dem-relev
low=land&(hand<6)&(dist<9)
occ=land&(Omax>0.02)&(Omax<0.65)
fp=np.maximum(low*0.6,ndimage.maximum_filter(occ,2)*1.0)
fp=ndimage.gaussian_filter(fp.astype(np.float32),1.0)
fp[~land]=0
Image.fromarray((np.clip(fp,0,1)*255).astype(np.uint8)).save('../site/data/fp.png',optimize=True)
print(fp.mean(),(fp>.3).mean())
