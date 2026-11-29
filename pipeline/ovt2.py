import fsspec, pyarrow.parquet as pq, json, shapely
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
BB=(25.79,43.775,26.11,43.955)
fs=fsspec.filesystem('http');out=[]
for k,rgs in json.load(open('ovt_hits.json')):
  with fs.open(B+k,block_size=2**22) as f:
    pf=pq.ParquetFile(f)
    t=pf.read_row_groups(rgs,columns=['bbox','height','num_floors','class','geometry'])
  d=t.to_pydict()
  for bb,h,nf,cl,g in zip(d['bbox'],d['height'],d['num_floors'],d['class'],d['geometry']):
    if bb['xmin']<BB[0] or bb['xmax']>BB[2] or bb['ymin']<BB[1] or bb['ymax']>BB[3]: continue
    geom=shapely.from_wkb(g)
    if geom.geom_type=='MultiPolygon': geom=max(geom.geoms,key=lambda p:p.area)
    if geom.geom_type!='Polygon': continue
    geom=geom.simplify(0.000015)
    out.append({'h':h or (nf*3.2 if nf else None),'c':cl,'p':[[round(x,6),round(y,6)] for x,y in geom.exterior.coords]})
print(len(out),sum(1 for o in out if o['h']))
json.dump(out,open('bld_raw.json','w'))
