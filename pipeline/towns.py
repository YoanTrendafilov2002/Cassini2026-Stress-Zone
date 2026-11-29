import fsspec, pyarrow.parquet as pq, re, requests, json, concurrent.futures as cf
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
P='release/2026-11-18.0/theme=divisions/type=division/'
x=requests.get(B+'?list-type=2&prefix='+P,timeout=60).text;keys=re.findall(r'<Key>([^<]*)</Key>',x);print(keys)
fs=fsspec.filesystem('http');out=[]
for k in keys:
  with fs.open(B+k,block_size=2**23) as f:
    pf=pq.ParquetFile(f);print(pf.schema_arrow.names)
    for rg in range(pf.num_row_groups):
      t=pf.read_row_group(rg,columns=['subtype','names','population','bbox','country']).to_pydict()
      for st,nm,pop,bb,cc in zip(t['subtype'],t['names'],t['population'],t['bbox'],t['country']):
        if st!='locality' or not pop or pop<7000: continue
        lon=(bb['xmin']+bb['xmax'])/2;lat=(bb['ymin']+bb['ymax'])/2
        if not(-30<lon<50 and 30<lat<72):continue
        en=(nm.get('common') or {}) if nm else {}
        name=en.get('en') if isinstance(en,dict) else None
        if not name and isinstance(en,list):
          name=dict(en).get('en')
        out.append([name or nm['primary'],round(lon,4),round(lat,4),int(pop),cc])
print(len(out))
json.dump(out,open('towns.json','w'))
