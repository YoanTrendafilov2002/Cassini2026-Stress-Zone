import json, math, heapq, numpy as np
from PIL import Image, ImageDraw
from skimage import measure
from scipy import ndimage
R='/home/user/dam/raw/'
dem=np.load('/home/user/dam/work/dem.npy'); H,W=dem.shape
tx0,ty0,tx1,ty1=map(float,open('/home/user/dam/work/extent.txt').read().split())
def uv(lon,lat):
  tx=(lon+180)/360*128; la=math.radians(max(min(lat,85),-85))
  ty=(1-math.log(math.tan(la)+1/math.cos(la))/math.pi)/2*128
  return (tx-tx0)/(tx1-tx0),(ty-ty0)/(ty1-ty0)
inb=lambda u,v:-0.02<=u<=1.02 and -0.02<=v<=1.02
# ---- rivers
rivers=[]
for f in ['ne_10m_rivers_lake_centerlines','ne_10m_rivers_europe']:
  for ft in json.load(open(R+f+'.geojson'))['features']:
    g=ft['geometry']
    if not g: continue
    lines=g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]
    p=ft['properties']
    for ln in lines:
      pts=[uv(*c[:2]) for c in ln]
      if not any(inb(*q) for q in pts) or len(pts)<2: continue
      rivers.append({'n':p.get('name') or p.get('name_en') or '','r':int(p.get('scalerank') or 9),'p':pts,'ll':[c[:2] for c in ln]})
print('river lines',len(rivers))
# connectivity: endpoints + vertex snapping (grid 0.01 deg)
key=lambda c:(round(c[0]*40),round(c[1]*40))
idx={}
for i,r in enumerate(rivers):
  for c in r['ll']: idx.setdefault(key(c),set()).add(i)
par=list(range(len(rivers)))
def fnd(a):
  while par[a]!=a: par[a]=par[par[a]]; a=par[a]
  return a
for s in idx.values():
  s=list(s)
  for j in s[1:]: par[fnd(j)]=fnd(s[0])
comp={};
for i in range(len(rivers)): rivers[i]['c']=comp.setdefault(fnd(i),len(comp))
print('systems',len(comp))
# ---- lakes/reservoirs
lakes=[]
for f in ['ne_10m_lakes','ne_10m_lakes_europe']:
  for ft in json.load(open(R+f+'.geojson'))['features']:
    g=ft['geometry']
    if not g: continue
    polys=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    p=ft['properties']
    for pl in polys:
      ring=pl[0];pts=[uv(*c[:2]) for c in ring]
      if not all(inb(*q) for q in pts[:1]): continue
      lakes.append({'n':p.get('name') or p.get('name_en') or '','res':'eserv' in str(p.get('featurecla')),'p':pts,'ll':[c[:2] for c in ring]})
print('lakes',len(lakes))
# ---- basins: priority flood on 4x-downsampled dem with river burn
S=4;h,w=H//S,W//S
d=dem[:h*S,:w*S].reshape(h,S,w,S).mean((1,3))
burn=Image.new('L',(w,h),0);dr=ImageDraw.Draw(burn)
for r in rivers:
  dr.line([(u*w,v*h) for u,v in r['p']],fill=255,width=1)
burn=np.asarray(burn)>0
land=d>0
d=np.where(burn&land,d-np.minimum(150,d*0.5),d)
lab=np.full((h,w),-1,np.int64);done=np.zeros((h,w),bool);pq=[]
sea=~land
lab_ids=np.arange(h*w).reshape(h,w)
# seed: land cells adjacent to sea or map edge
edge=np.zeros((h,w),bool);edge[0,:]=edge[-1,:]=edge[:,0]=edge[:,-1]=True
adj=ndimage.binary_dilation(sea)&land|edge&land
ys,xs=np.nonzero(adj)
for y,x in zip(ys,xs):
  heapq.heappush(pq,(d[y,x],y,x));done[y,x]=True;lab[y,x]=y*w+x
done|=sea
N8=[(-1,0),(1,0),(0,-1),(0,1),(-1,-1),(-1,1),(1,-1),(1,1)]
while pq:
  z,y,x=heapq.heappop(pq);L=lab[y,x]
  for dy,dx in N8:
    yy,xx=y+dy,x+dx
    if 0<=yy<h and 0<=xx<w and not done[yy,xx]:
      done[yy,xx]=True;lab[yy,xx]=L;heapq.heappush(pq,(max(d[yy,xx],z+1e-3),yy,xx))
# merge outlets that are adjacent along coast? keep: big basins by area
vals,counts=np.unique(lab[lab>=0],return_counts=True)
order=np.argsort(-counts)
big=vals[order[:60]]
print('largest basin cells',counts[order[:10]])
# name basins by river with lowest scalerank whose vertices fall inside
names={}
for r in sorted(rivers,key=lambda r:(r['r'],-len(r['p']))):
  if not r['n']: continue
  for u,v in r['p'][::3]:
    x,y=int(u*w),int(v*h)
    if 0<=x<w and 0<=y<h:
      L=lab[y,x]
      if L in set(big.tolist()) and L not in names: names[L]=r['n']
basins=[]
for k,L in enumerate(big):
  m=(lab==L)
  m=ndimage.binary_opening(m,iterations=1)
  cs=measure.find_contours(np.pad(m,1).astype(float),.5)
  if not cs: continue
  c=max(cs,key=len)
  from shapely.geometry import LineString
  ls=LineString([((p[1]-1)/w,(p[0]-1)/h) for p in c]).simplify(1.2/w)
  basins.append({'n':names.get(L,''),'a':int(counts[order[k]]),'p':[[round(a,5),round(b,5)] for a,b in ls.coords]})
basins=[b for b in basins if b['n']][:40]
print('basins',[(b['n'],b['a']) for b in basins][:25])
np.save('/home/user/dam/work/lab.npy',lab)
json.dump({'rivers':rivers,'lakes':lakes,'basins':basins,'w':w,'h':h},open('/home/user/dam/work/geo.json','w'))
