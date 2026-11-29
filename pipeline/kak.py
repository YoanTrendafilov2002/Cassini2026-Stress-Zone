import re,sys,json,base64,io,numpy as np
from PIL import Image
s=open(sys.argv[1]).read()
m=re.search(r'const D=(\{.*?\});const EV',s,re.S);D=json.loads(m.group(1))
dec=lambda b:np.array(Image.open(io.BytesIO(base64.b64decode(b))))
out={'event':D['event'],'ext':D['ext'],'landmarks':D['landmarks'],'layers':[]}
for li,L in enumerate(D['layers']):
  msk=dec(L['mask']) if L['mask'] else None
  if msk is not None and msk.ndim==3: msk=msk[...,0]
  sc=[];Gs=[];Ws=[]
  import datetime as dt
  trk=lambda d:((dt.date.fromisoformat(d)-dt.date(2023,1,1)).days)%12
  for i,S in enumerate(L['scenes']):
    G=dec(S['png']).astype(int);G=G[...,0] if G.ndim==3 else G
    gt=round((-S['thr']-D['g0'])/D['gstep'])+1
    w=(G>=gt)&(G>0)
    if msk is not None: w&=msk>0
    Gs.append(G);Ws.append(w)
  for i,S in enumerate(L['scenes']):
    G=Gs[i];w=Ws[i];valid=G>0;lim=min(S['d'],D['event'])
    r=[j for j,q in enumerate(L['scenes']) if trk(q['d'])==trk(S['d']) and q['d']<lim] or [j for j,q in enumerate(L['scenes']) if q['d']<lim] or [i]
    r=r[-1];Gr=Gs[r];wr=Ws[r];both=(G>0)&(Gr>0)
    if msk is not None: both&=msk>0
    neu=w&~wr&both&(G-Gr>=6);lost=~w&wr&both&(Gr-G>=6)
    rgba=np.zeros(G.shape+(4,),np.uint8);rgba[...,0]=w*255;rgba[...,1]=valid*255;rgba[...,2]=neu*255+lost*128;rgba[...,3]=255
    Image.fromarray(rgba[...,:3]).save('/home/user/dam/kak/%d_%s.png'%(li,S['d']),optimize=True)
    sc.append({'d':S['d'],'ref':L['scenes'][r]['d'],'km2':round(float(w.sum())*L['cell'],1),'ref_km2':round(float(wr.sum())*L['cell'],1),'neu':round(float(neu.sum())*L['cell'],1),'lost':round(float(lost.sum())*L['cell'],1)})
  print(L['name'],[(x['d'],x['km2'],x['neu'],x['lost']) for x in sc])
  out['layers'].append({'name':L['name'],'geo':L['geo'],'cell':L['cell'],'px':[int(G.shape[1]),int(G.shape[0])],'scenes':sc})
json.dump(out,open('/home/user/dam/kak/meta.json','w'))
