import fsspec, pyarrow.parquet as pq, re, requests, json, concurrent.futures as cf, time, shapely
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
P='release/2026-11-18.0/theme=base/type=infrastructure/'
keys=[];tok=None
while True:
  u=B+'?list-type=2&prefix='+P+('&continuation-token='+requests.utils.quote(tok) if tok else '')
  x=requests.get(u,timeout=60).text;keys+=re.findall(r'<Key>([^<]*)</Key>',x)
  m=re.search(r'<NextContinuationToken>([^<]*)<',x)
  if not m:break
  tok=m.group(1)
print('files',len(keys),flush=True)
BB=(-11,34,35,71)
fs=fsspec.filesystem('http')
def check(k):
  for a in range(3):
    try:
      with fs.open(B+k,block_size=2**20) as f: md=pq.ParquetFile(f).metadata
      ix={md.schema.column(i).path:i for i in range(md.num_columns)};hits=[]
      for r in range(md.num_row_groups):
        rg=md.row_group(r);s=lambda n:rg.column(ix[n]).statistics
        if s('bbox.xmax').max>=BB[0] and s('bbox.xmin').min<=BB[2] and s('bbox.ymax').max>=BB[1] and s('bbox.ymin').min<=BB[3]:
          st=rg.column(ix['class']).statistics
          if st is None or st.min<='dam'<=st.max: hits.append(r)
      return k,hits
    except Exception as e: err=e
  return k,[]
t=time.time();res=[]
with cf.ThreadPoolExecutor(32) as ex:
  for k,h in ex.map(check,keys):
    if h:res.append((k,h))
print('scan',time.time()-t,len(res),sum(len(h) for k,h in res),flush=True)
out=[]
def read(kh):
  k,rgs=kh;o=[]
  with fs.open(B+k,block_size=2**23) as f:
    pf=pq.ParquetFile(f)
    for r in rgs:
      tb=pf.read_row_group(r,columns=['class']).column(0).to_pylist()
      if 'dam' not in tb: continue
      d=pf.read_row_group(r,columns=['class','bbox','names','geometry']).to_pydict()
      for cl,bb,nm,g in zip(d['class'],d['bbox'],d['names'],d['geometry']):
        if cl!='dam':continue
        if not(BB[0]<bb['xmin']<BB[2] and BB[1]<bb['ymin']<BB[3]):continue
        geom=shapely.from_wkb(g);
        if geom.geom_type in('Polygon','MultiPolygon'):geom=geom.boundary
        if geom.geom_type=='MultiLineString':geom=max(geom.geoms,key=lambda x:x.length)
        if geom.geom_type!='LineString':
          c=geom.centroid;coords=[(c.x,c.y)]
        else: coords=list(geom.simplify(0.0002).coords)
        L=geom.length*111000*0.65
        o.append({'n':(nm or {}).get('primary'),'L':round(L),'c':[[round(x,5),round(y,5)] for x,y in coords]})
  return o
with cf.ThreadPoolExecutor(8) as ex:
  for o in ex.map(read,res): out+=o
print(len(out),sum(1 for o in out if o['n']),sum(1 for o in out if o['L']>150),time.time()-t)
json.dump(out,open('dams_all.json','w'))
