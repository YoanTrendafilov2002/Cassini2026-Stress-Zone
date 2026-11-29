import numpy as np, math, json, re, base64, io
from PIL import Image
from scipy import ndimage
O='/home/user/dam/site/data/ruse/'
T=np.load('ter13.npy');X0,Y0,NX,NY,z=json.load(open('ter13.json'))
# hillshade at ~13.7 m
lat=43.86;cell=156543.03/2**z*math.cos(math.radians(lat))
zz=ndimage.gaussian_filter(T,1.2)*1.6;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
def hs(az,alt):
  az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
h=hs(315,40)*.6+hs(270,45)*.2+hs(0,45)*.2;base=.6*math.sin(math.radians(40))+.4*math.sin(math.radians(45))
v=np.clip(0.15+1.3*(h-base)+0.08*np.sqrt(np.clip(slope/0.3,0,1)),0.03,0.85)
# GSW occurrence z13 aligned to the same tile grid
G=np.load('gsw13.npy');gX0,gY0,_=json.load(open('gsw13.json'))
ox,oy=(X0-gX0)*256,(Y0-gY0)*256;G=G[oy:oy+T.shape[0],ox:ox+T.shape[1]]
t=np.clip((G-.05)/.9,0,1)[...,None];a=(np.clip(G*1.6,0,1)*(G>0.02))[...,None]
wc=np.array([.10,.36,.37])*(1-t)+np.array([.25,.90,.80])*t
img=np.stack([v*.96,v*.98,v],2)*(1-a)+wc*a
Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)).save(O+'terrain.jpg',quality=88)
# heights for patch mesh: downsample 8x
hs8=T[::8,::8];hs8=np.clip(hs8,0,4000).astype(np.int32)+1000
im=np.zeros(hs8.shape+(3,),np.uint8);im[...,0]=hs8>>8;im[...,1]=hs8&255;Image.fromarray(im).save(O+'height.png')
# slider data
s=open('/mnt/user-data/uploads/1e0bd5d4-slider.html',encoding='utf-8').read()
D=json.loads(re.search(r'const D=(\{.*?\});\n',s,re.S).group(1))
for i,dt in enumerate(D['dates']):
  open(O+f'rgb_{dt}.jpg','wb').write(base64.b64decode(D['rgb'][i].split(',',1)[1]))
  m=np.asarray(Image.open(io.BytesIO(base64.b64decode(D['mask'][i].split(',',1)[1]))).convert('RGBA'))[...,3]>0
  Image.fromarray((m*255).astype(np.uint8)).save(O+f'mask_{dt}.png',optimize=True)
# occurrence from the 26 masks (S2 dynamics)
ms=[np.asarray(Image.open(O+f'mask_{d}.png'))>0 for d in D['dates']]
occ=np.mean(ms,0);Image.fromarray((occ*255).astype(np.uint8)).save(O+'occ.png',optimize=True)
B=json.load(open('ruse_bounds.json'))
# change vs previous date (pixels changed / total)
ch=[0]+[int(((ms[i]^ms[i-1]).sum())) for i in range(1,len(ms))]
json.dump({'tiles':[X0,Y0,NX,NY,z],'bounds':B['b'],'res':B['res'],'dates':D['dates'],'area':D['area'],'changed':ch,'px':ms[0].shape[::-1]},open(O+'meta.json','w'))
print(T.shape,hs8.shape,ch)
