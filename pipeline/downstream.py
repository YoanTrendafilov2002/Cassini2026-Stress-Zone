import json,math,heapq,numpy as np
from scipy.spatial import cKDTree
from scipy import ndimage
G=json.load(open('../site/data/geo.json'));W,H=G['w'],G['h'];tx0,ty0,tx1,ty1=G['ext']
dem=np.load('dem.npy');dem=ndimage.grey_erosion(dem,size=5)  # follow valley floors
def ll(u,v):
  tx=tx0+u*(tx1-tx0);ty=ty0+v*(ty1-ty0);return tx/128*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*ty/128))))
def uv(lon,lat):
  tx=(lon+180)/360*128;la=math.radians(lat);ty=(1-math.log(math.tan(la)+1/math.cos(la))/math.pi)/2*128
  return (tx-tx0)/(tx1-tx0),(ty-ty0)/(ty1-ty0)
def km(a,b):
  return math.hypot((a[0]-b[0])*111.32*math.cos(math.radians((a[1]+b[1])/2)),(a[1]-b[1])*110.57)
# nodes
key={};pts=[];comp=[];adj=[]
def node(u,v,c):
  k=(round(u*6000),round(v*6000))
  if k not in key:key[k]=len(pts);pts.append((u,v));comp.append(c);adj.append({})
  return key[k]
ends=[]
for r in G['rivers']:
  p=r['p'];ids=[node(p[i],p[i+1],r['c']) for i in range(0,len(p),2)]
  for a,b in zip(ids,ids[1:]):
    if a!=b:
      d=km(ll(*pts[a]),ll(*pts[b]));adj[a][b]=d;adj[b][a]=d
  ends+= [ids[0],ids[-1]]
P=np.array(pts);LL=np.array([ll(u,v) for u,v in pts]);tree=cKDTree(P)
# join dangling ends to nearby vertices (tributary mouths)
for e in set(ends):
  if len(adj[e])!=1:continue
  for j in tree.query_ball_point(P[e],0.0012):
    if j!=e and j not in adj[e] and comp[j]==comp[e]:
      d=km(LL[e],LL[j]);
      if d<3: adj[e][j]=d;adj[j][e]=d
elev=np.array([dem[min(H-1,int(v*H)),min(W-1,int(u*W))] for u,v in pts])
# outlets: lowest end nodes of each component
dist=np.full(len(pts),np.inf);par=np.full(len(pts),-1);pq_=[]
C=np.array(comp)
def walk(i,n=10):
  prev=-1;cur=i
  for _ in range(n):
    nx=[j for j in adj[cur] if j!=prev]
    if not nx:break
    prev,cur=cur,nx[0]
  return cur
for c in set(comp):
  idx=np.where(C==c)[0];deg1=[i for i in idx if len(adj[i])==1] or list(idx)
  m=min(elev[i] for i in deg1)
  for i in deg1:
    if elev[i]<=m+8 or elev[i]<=elev[walk(i)]-3: dist[i]=0;heapq.heappush(pq_,(0,i))
while pq_:
  d,i=heapq.heappop(pq_)
  if d>dist[i]:continue
  for j,w in adj[i].items():
    w2=w+4*max(0,elev[i]-elev[j])
    if d+w2<dist[j]:dist[j]=d+w2;par[j]=i;heapq.heappush(pq_,(d+w2,j))
T=json.load(open('towns.json'));TP=np.array([uv(t[1],t[2]) for t in T]);ttree=cKDTree(TP)
dams=G['dams']
EXTRA=[{'n':'Kakhovka','river':'Dnipro','cc':'UA','lon':33.37,'lat':46.778,'t':2,'case':1}]
out=[]
for d in dams+EXTRA:
  u,v=uv(d['lon'],d['lat']);cand=tree.query_ball_point((u,v),0.0025)
  if d.get('sys',0)>=0 and 'sys' in d: cand=[i for i in cand if comp[i]==d['sys']] or cand
  if not cand: out.append(None);continue
  s=min(cand,key=lambda i:(P[i][0]-u)**2+(P[i][1]-v)**2)
  path=[s];L=[0.0]
  while par[path[-1]]>=0 and L[-1]<1300:
    n=par[path[-1]];L.append(L[-1]+adj[path[-1]][n]);path.append(n)
  pp=P[path];ptree=cKDTree(pp)
  # towns within ~6 km of the path
  cities={}
  for ti in set(sum(ttree.query_ball_point(pp,0.0016),[])):
    dd,k=ptree.query(TP[ti]);dk=km(T[ti][1:3],LL[path[k]])
    if dk>7: continue
    t=T[ti];nm=t[0]
    if 'hromada' in nm or '(' in nm or ' e ' in nm or ',' in nm: continue
    if nm in cities and cities[nm][3]>=t[3]:continue
    cities[nm]=[nm,t[1],t[2],t[3],round(L[k]),t[4],round(dk,1)]
  cs=sorted(cities.values(),key=lambda c:c[4])
  cs=[c for c in cs if c[3]>=12000 or c[4]<120][:16]
  # dams downstream on the path
  dd=[]
  for j,o in enumerate(dams):
    if o is d:continue
    ou,ov=uv(o['lon'],o['lat']);q,k=ptree.query((ou,ov))
    if km((o['lon'],o['lat']),LL[path[k]])<6 and L[k]>2: dd.append([j,round(L[k])])
  step=max(1,len(path)//400);sp=[round(float(x),5) for i in range(0,len(path),step) for x in pp[i]]
  out.append({'s':int(s),'km':round(L[-1]),'p':sp,'cities':cs,'dn':sorted(dd,key=lambda x:x[1])})
  print(d['n'],round(L[-1]),'km',[(c[0],c[4]) for c in cs][:8],[(dams[j]['n'],k) for j,k in dd])
up=[[] for _ in out]
for i,o in enumerate(out):
  if o:
    for j,k in o['dn']: up[j].append([i,k])
for i,o in enumerate(out):
  if o:o['up']=up[i]
json.dump({'dams':out,'extra':EXTRA},open('../site/data/downstream.json','w'),separators=(',',':'))
if __name__=='__main__' and 0: pass
