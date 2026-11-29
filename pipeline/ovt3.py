import fsspec, pyarrow.parquet as pq, re, requests, json, concurrent.futures as cf, time, shapely, sys
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
P='release/2026-11-18.0/theme=buildings/type=building/'
BOX={'kherson':(32.45,46.48,32.78,46.72),'novakakhovka':(33.30,46.73,33.52,46.84),'nikopol':(34.30,47.53,34.48,47.62),'enerhodar':(34.60,47.47,34.70,47.53),'zaporizhzhia':(35.00,47.74,35.30,47.93)}
keys=[];tok=None
while True:
  u=B+'?list-type=2&prefix='+P+('&continuation-token='+requests.utils.quote(tok) if tok else '')
  x=requests.get(u,timeout=60).text;keys+=re.findall(r'<Key>([^<]*)</Key>',x)
  m=re.search(r'<NextContinuationToken>([^<]*)<',x)
  if not m:break
  tok=m.group(1)
fs=fsspec.filesystem('http')
ov=lambda a,b:a[2]>=b[0] and a[0]<=b[2] and a[3]>=b[1] and a[1]<=b[3]
def check(k):
  for a in range(3):
    try:
      with fs.open(B+k,block_size=2**20) as f: md=pq.ParquetFile(f).metadata
      ix={md.schema.column(i).path:i for i in range(md.num_columns)};hits=[]
      for r in range(md.num_row_groups):
        rg=md.row_group(r);s=lambda n:rg.column(ix[n]).statistics
        bb=(s('bbox.xmin').min,s('bbox.ymin').min,s('bbox.xmax').max,s('bbox.ymax').max)
        if any(ov(bb,b) for b in BOX.values()): hits.append(r)
      return k,hits
    except Exception as e: err=e
  return k,[]
t=time.time();res=[]
with cf.ThreadPoolExecutor(32) as ex:
  for k,h in ex.map(check,keys):
    if h: res.append((k,h))
print('scan',time.time()-t,len(res),sum(len(h) for k,h in res),flush=True)
out={n:[] for n in BOX}
def read(kh):
  k,rgs=kh
  with fs.open(B+k,block_size=2**22) as f: return pq.ParquetFile(f).read_row_groups(rgs,columns=['bbox','height','num_floors','geometry']).to_pydict()
with cf.ThreadPoolExecutor(8) as ex:
  for d in ex.map(read,res):
    for bb,h,nf,g in zip(d['bbox'],d['height'],d['num_floors'],d['geometry']):
      for n,b in BOX.items():
        if bb['xmin']<b[0] or bb['xmax']>b[2] or bb['ymin']<b[1] or bb['ymax']>b[3]: continue
        geom=shapely.from_wkb(g)
        if geom.geom_type=='MultiPolygon': geom=max(geom.geoms,key=lambda p:p.area)
        if geom.geom_type!='Polygon': break
        geom=geom.simplify(0.00002)
        out[n].append({'h':h or (nf*3.2 if nf else None),'p':[[round(x,6),round(y,6)] for x,y in geom.exterior.coords]})
        break
print({n:len(v) for n,v in out.items()},time.time()-t)
json.dump(out,open('bld_kak.json','w'))
