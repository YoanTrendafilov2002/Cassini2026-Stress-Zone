import json,shapely,math
from shapely.geometry import Polygon
D=json.load(open('bld_kak.json'));O='/home/user/dam/site/data/kak/';import os;os.makedirs(O,exist_ok=True)
info={}
for city,bs in D.items():
  L=min(min(x for x,y in b['p']) for b in bs);B=min(min(y for x,y in b['p']) for b in bs)
  n=[];p=[];h=[];est=0
  for b in bs:
    poly=Polygon(b['p'])
    if not poly.is_valid: poly=poly.buffer(0)
    lat=poly.centroid.y;k=111320*111320*math.cos(math.radians(lat))
    a=poly.area*k
    if a<45: continue
    r=poly.minimum_rotated_rectangle
    if r.geom_type!='Polygon': continue
    cs=list(r.exterior.coords)[:4]
    e1=math.dist(cs[0],cs[1]);e2=math.dist(cs[1],cs[2]);asp=max(e1,e2)/max(1e-9,min(e1,e2))
    hh=b['h']
    if not hh:
      est+=1;hh=27 if (a>600 and asp>2.8) else 15 if a>450 else 7 if a>150 else 4
    n.append(4);h.append(round(min(hh,120),1))
    for x,y in cs: p+= [round((x-L)*1e5),round((y-B)*1e5)]
  json.dump({'L':L,'B':B,'n':n,'p':p,'h':h},open(O+f'bld_{city}.json','w'),separators=(',',':'))
  info[city]=[len(n),est];print(city,len(n),est,os.path.getsize(O+f'bld_{city}.json')//1024,'KB')
