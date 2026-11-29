# Split water out of the baked terrain textures: land-only terrain.jpg + smooth water occurrence water.png per area.
# The page draws water from water.png as smooth contours (resolution-independent edges) and can swap in dated masks.
import numpy as np, math, json, sys
from PIL import Image, ImageFilter
from scipy import ndimage
S='/home/user/dam/site/data/'
def sharp(im,r,p): return im.filter(ImageFilter.UnsharpMask(radius=r,percent=p,threshold=1))
def wsave(G,path,size=None):
  im=Image.fromarray((np.clip(G,0,1)*255).astype(np.uint8))
  if size: im=im.resize(size,Image.BICUBIC)
  im.save(path,optimize=True)
which=sys.argv[1:] or ['main','bg','kak','ruse']
if 'main' in which:
  dem=np.load('dem.npy');H,W=dem.shape;tx0,ty0,tx1,ty1=map(float,open('extent.txt').read().split())
  TH=8192;TW=round(W*TH/H)
  ty=ty0+(np.arange(H)+.5)/H*(ty1-ty0);lat=np.degrees(np.arctan(np.sinh(math.pi*(1-2*ty/128))))
  cell=1222.99*np.cos(np.radians(lat))[:,None];land=dem>0
  z=np.where(land,dem,0)*2.2;gy,gx=np.gradient(z);gx/=cell;gy/=cell
  slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
  def hs(az,alt):
    az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
  h=hs(315,40)*.5+hs(270,45)*.2+hs(0,45)*.15+hs(225,50)*.15
  base=.5*math.sin(math.radians(40))+.35*math.sin(math.radians(45))+.15*math.sin(math.radians(50))
  v=0.15+1.1*(h-base)+0.10*np.sqrt(np.clip(slope/0.5,0,1))+0.07*np.clip(dem/2500,0,1)
  v=np.where(land,np.clip(v,0.03,0.85),0.03)
  V=np.asarray(Image.fromarray(v.astype(np.float32)).resize((TW,TH),Image.BICUBIC))
  L=np.asarray(Image.fromarray(land.astype(np.uint8)*255).resize((TW,TH),Image.BILINEAR))>127
  G=np.load('gsw8.npy').astype(np.float32)/255
  gx0=(tx0*2-120)*256;gy0=(ty0*2-55)*256;gx1=(tx1*2-120)*256;gy1=(ty1*2-55)*256
  G=G[int(gy0):int(gy1),int(gx0):int(gx1)];G=ndimage.maximum_filter(G,2)
  O=np.asarray(Image.fromarray(G).resize((TW,TH),Image.BILINEAR));O=np.where(L,O,0)
  glow=ndimage.gaussian_filter((O>0.05).astype(np.float32),3)*0.5
  img=np.stack([V*.96,V*.98,V],2)+glow[...,None]*np.array([.03,.14,.13])
  sharp(Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)),2,90).save(S+'terrain.jpg',quality=86)
  wsave(ndimage.gaussian_filter(O,1.0),S+'water.png',(TW//2,TH//2));print('main',TW,TH)
for name in [n for n in ('bg','kak') if n in which]:
  T=np.load(f'patch_{name}_T.npy');G=np.load(f'patch_{name}_G.npy');pm=json.load(open(S+name+'/patch.json'));z=pm['tiles'][4]
  n=2**z;ty=pm['tiles'][1]+T.shape[0]/512;lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*ty/n))))
  cell=156543.03/2**z*math.cos(math.radians(lat))
  zz=ndimage.gaussian_filter(T,1.0)*1.6;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
  slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
  def hs(az,alt):
    az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
  h=hs(315,40)*.6+hs(270,45)*.2+hs(0,45)*.2;base=.6*math.sin(math.radians(40))+.4*math.sin(math.radians(45))
  v=np.clip(0.15+1.3*(h-base)+0.08*np.sqrt(np.clip(slope/0.3,0,1))+0.10*np.clip(T/2500,0,1),0.03,0.88)
  G=ndimage.gaussian_filter(ndimage.maximum_filter(G,3),1.3)
  glow=ndimage.gaussian_filter((G>0.05).astype(np.float32),7)*0.5
  img=np.stack([v*.96,v*.98,v],2)+glow[...,None]*np.array([.03,.14,.13])
  sea=ndimage.binary_opening(T<=0.5,iterations=2);img[sea]=7/255;G[sea]=0
  im=Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8))
  if max(im.size)>8192: k=8192/max(im.size);im=im.resize((int(im.size[0]*k),int(im.size[1]*k)),Image.LANCZOS)
  sharp(im,2.5,90).save(S+name+'/terrain.jpg',quality=86)
  sz=(G.shape[1],G.shape[0])
  if max(sz)>6144: k=6144/max(sz);sz=(int(sz[0]*k),int(sz[1]*k))
  wsave(G,S+name+'/water.png',sz);print(name,T.shape,sz)
if 'ruse' in which:
  T=np.load('ter13.npy');X0,Y0,NX,NY,z=json.load(open('ter13.json'))
  lat=43.86;cell=156543.03/2**z*math.cos(math.radians(lat))
  zz=ndimage.gaussian_filter(T,1.2)*1.6;gy,gx=np.gradient(zz);gx/=cell;gy/=cell
  slope=np.arctan(np.hypot(gx,gy));aspect=np.arctan2(-gx,gy)
  def hs(az,alt):
    az=math.radians(az);alt=math.radians(alt);return np.clip(np.sin(alt)*np.cos(slope)+np.cos(alt)*np.sin(slope)*np.cos(az-aspect),0,1)
  h=hs(315,40)*.6+hs(270,45)*.2+hs(0,45)*.2;base=.6*math.sin(math.radians(40))+.4*math.sin(math.radians(45))
  v=np.clip(0.15+1.3*(h-base)+0.08*np.sqrt(np.clip(slope/0.3,0,1)),0.03,0.85)
  G=np.load('gsw13.npy');gX0,gY0,_=json.load(open('gsw13.json'))
  ox,oy=(X0-gX0)*256,(Y0-gY0)*256;G=G[oy:oy+T.shape[0],ox:ox+T.shape[1]]
  img=np.stack([v*.96,v*.98,v],2)
  sharp(Image.fromarray((np.clip(img,0,1)*255).astype(np.uint8)),3,100).save(S+'ruse/terrain.jpg',quality=86)
  wsave(ndimage.gaussian_filter(G.astype(np.float32),1.0),S+'ruse/water.png');print('ruse',T.shape)