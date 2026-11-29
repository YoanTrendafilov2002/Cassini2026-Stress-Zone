import json, math, numpy as np
g=json.load(open('/home/user/dam/work/geo.json'))
dem=np.load('/home/user/dam/work/dem.npy');H,W=dem.shape
tx0,ty0,tx1,ty1=map(float,open('/home/user/dam/work/extent.txt').read().split())
FIX={'Gta lv':'Göta älv','ngermanlven':'Ångermanälven','Stora Lule lv':'Stora Luleälven','Kiz?lirmak':'Kızılırmak','Glma':'Glomma'}
fx=lambda n:FIX.get(n,n)
def uv(lon,lat):
  tx=(lon+180)/360*128; la=math.radians(lat)
  ty=(1-math.log(math.tan(la)+1/math.cos(la))/math.pi)/2*128
  return (tx-tx0)/(tx1-tx0),(ty-ty0)/(ty1-ty0)
q=lambda a:round(a,5)
rivers=[{'n':fx(r['n']),'r':r['r'],'c':r['c'],'p':[c for u,v in r['p'] for c in (q(u),q(v))]} for r in g['rivers']]
lakes=[{'n':l['n'],'res':l['res'],'p':[c for u,v in l['p'] for c in (q(u),q(v))]} for l in g['lakes'] if len(l['p'])>3]
basins=[{'n':fx(b['n']),'a':b['a'],'p':[c for u,v in b['p'] for c in (u,v)]} for b in g['basins'] if fx(b['n']) not in ('Kızılırmak','Sakarya','Patsoyoki','Kem','Svir','Neva','Velikaya','Dnipro')]
# dams: curated list, approximate coordinates; t: 2 fully analysed, 1 area tracked, 0 inventory
D=[('Kardzhali',41.646,25.335,'Arda','BG',2),('Studen Kladenets',41.618,25.636,'Arda','BG',2),('Ivaylovgrad',41.580,26.065,'Arda','BG',2),
('Iron Gate I',44.671,22.530,'Danube','RS/RO',1),('Vidraru',45.367,24.632,'Argeș','RO',1),('Gabčíkovo',47.880,17.540,'Danube','SK',1),
('Kölnbrein',47.080,13.340,'Malta','AT',0),('Sylvenstein',47.570,11.530,'Isar','DE',1),('Edersee',51.180,9.060,'Eder','DE',1),('Möhne',51.490,8.060,'Möhne','DE',0),
('Bigge',51.100,7.880,'Bigge','DE',0),('Rappbode',51.740,10.890,'Bode','DE',0),('Bleiloch',50.520,11.720,'Saale','DE',0),('Orlík',49.610,14.170,'Vltava','CZ',1),
('Lipno',48.630,14.230,'Vltava','CZ',0),('Solina',49.390,22.470,'San','PL',1),('Czorsztyn',49.430,20.310,'Dunajec','PL',0),('Grande Dixence',46.080,7.400,'Dixence','CH',0),
('Vajont',46.270,12.330,'Vajont','IT',0),('Serre-Ponçon',44.470,6.360,'Durance','FR',1),('Vouglans',46.400,5.660,'Ain','FR',0),('Tignes',45.500,6.930,'Isère','FR',0),
('Alqueva',38.200,-7.500,'Guadiana','PT',1),('Castelo do Bode',39.540,-8.320,'Zêzere','PT',0),('Alto Lindoso',41.870,-8.200,'Lima','PT',0),
('Mequinenza',41.370,0.270,'Ebro','ES',1),('Almendra',41.220,-6.270,'Tormes','ES',0),('Aldeadávila',41.210,-6.690,'Duero','ES',1),('Buendía',40.380,-2.770,'Guadiela','ES',0),
('Entrepeñas',40.510,-2.700,'Tajo','ES',1),('La Serena',38.920,-5.430,'Zújar','ES',0),('Kremasta',38.880,21.500,'Acheloos','GR',1),('Mornos',38.530,22.130,'Mornos','GR',0),
('Thisavros',41.350,24.380,'Nestos','GR',0),('Mratinje',43.280,18.830,'Piva','ME',0),('Kielder',55.190,-2.480,'North Tyne','UK',0),('Porttipahta',68.080,26.600,'Kitinen','FI',0),
('Lokka',67.820,27.700,'Luiro','FI',0),('Suorva',67.550,19.250,'Stora Luleälven','SE',0),('Iskar',42.460,23.560,'Iskar','BG',1),('Batak',41.980,24.180,'Matnitsa','BG',0),
('Dospat',41.650,24.130,'Dospat','BG',0),('Zhrebchevo',42.620,25.850,'Tundzha','BG',1),('Ogosta',43.380,23.170,'Ogosta','BG',0)]
dams=[]
for n,la,lo,riv,cc,t in D:
  u,v=uv(lo,la);x,y=int(u*W),int(v*H)
  dams.append({'n':n,'u':q(u),'v':q(v),'lat':la,'lon':lo,'river':riv,'cc':cc,'t':t,'z':int(dem[min(y,H-1),min(x,W-1)])})
# link dam -> nearest river system within ~12 km
P=np.array([[u,v,i] for i,r in enumerate(rivers) for u,v in zip(r['p'][::2],r['p'][1::2])])
for d in dams:
  dd=np.hypot(P[:,0]-d['u'],(P[:,1]-d['v'])*H/W);k=dd.argmin()
  d['sys']=rivers[int(P[k,2])]['c'] if dd[k]<0.004 else -1
json.dump({'w':W,'h':H,'mw':625,'mh':900,'ext':[tx0,ty0,tx1,ty1],'rivers':rivers,'lakes':lakes,'basins':basins,'dams':dams},open('/home/user/dam/site/data/geo.json','w'),separators=(',',':'),ensure_ascii=False)
print(len(rivers),len(lakes),len(basins),len(dams),sum(d['sys']>=0 for d in dams))
