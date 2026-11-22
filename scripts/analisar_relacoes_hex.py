"""Estudo interno: chuva, temperatura e abastecimento x ovitrampas por hexágono. Só lê dados.

Uso: docker compose run --rm --no-deps -T -v "$PWD/scripts/analisar_relacoes_hex.py:/tmp/a.py:ro" worker-ingest sh -c "PYTHONPATH=/app python /tmp/a.py"
Método e resultados: docs/metodologia-relacoes.md
"""
import warnings; warnings.filterwarnings('ignore')
import numpy as np, pandas as pd
from aedes.comum import conectar
with conectar() as c:
    def q(s):
        k=c.execute(s); return pd.DataFrame(k.fetchall(),columns=[d.name for d in k.description])
    R=q("""SELECT a.area_id,g.id celula_id,(COALESCE(a.economias,0)*ST_Area(ST_CollectionExtract(ST_Intersection(ST_MakeValid(a.geom),ST_MakeValid(g.geom)),3)::geography)/NULLIF(ST_Area(a.geom::geography),0))::float e,
           (ST_Area(ST_CollectionExtract(ST_Intersection(ST_MakeValid(a.geom),ST_MakeValid(g.geom)),3)::geography)/NULLIF(ST_Area(g.geom::geography),0))::float cob
           FROM ref.area_abastecimento a JOIN ref.grade_chuva g ON g.municipio_ibge='2611606' AND a.geom && g.geom AND ST_Intersects(a.geom,g.geom) WHERE a.municipio_ibge='2611606' OR a.area_id IN (SELECT area_id FROM ref.area_bairro)""")
    R=R[R.e>0]
    A=q("""SELECT area_id,data,horas_agua::float h FROM gold.abastecimento_area_dia WHERE horas_agua IS NOT NULL AND situacao NOT IN ('nao_publicado','sem_dados') AND status NOT IN ('desconhecido','previsto') AND area_id IN (SELECT area_id FROM ref.area_bairro)""")
    T=q("""SELECT t.territorio_id celula_id,t.ciclo_id,t.examinadas n,t.ciclo numero,t.ipo::float ipo,t.ido::float ido,t.idv::float idv,c.instalacao_prevista i,c.coleta_prevista f FROM gold.ovt_territorio_ciclo t JOIN vig.ciclo c ON c.id=t.ciclo_id WHERE t.nivel='hexagono' AND t.examinadas>=5""")
    TM=q("SELECT celula_id,data,tmed_c::float t FROM gold.v_clima_hexagono_dia WHERE status<>'previsto' AND celula_id IN (SELECT id FROM ref.grade_chuva WHERE municipio_ibge='2611606')")
    H=q("SELECT celula_id,data,chuva_mm::float chuva FROM gold.chuva_celula_dia WHERE celula_id IN (SELECT id FROM ref.grade_chuva WHERE municipio_ibge='2611606')")
for d in (A,H,TM): d['data']=pd.to_datetime(d.data)
T['i']=pd.to_datetime(T.i); T['f']=pd.to_datetime(T.f)
cob=R.groupby('celula_id').cob.sum()
print('hexagonos com area Compesa',R.celula_id.nunique(),'| mediana da cobertura',round(cob.median()*100),'% | hexagono-ciclos',len(T),'| hexagonos',T.celula_id.nunique(),'| mediana n',int(T.n.median()))
M={a:g.set_index('data').h.sort_index() for a,g in A.groupby('area_id')}
HH={a:g.set_index('data').chuva.sort_index() for a,g in H.groupby('celula_id')}
def seq(v):
    m=k=0
    for x in v:
        k=k+1 if x==0 else 0; m=max(m,k)
    return m
C=T[['ciclo_id','i','f']].drop_duplicates(); L=[]
J=lambda c:(('14 antes',c.i-pd.Timedelta(days=14),c.i-pd.Timedelta(days=1)),('30 antes',c.i-pd.Timedelta(days=30),c.i-pd.Timedelta(days=1)),('exposicao',c.i,c.f))
for _,c_ in C.iterrows():
    for w,de,ate in J(c_):
        n=(ate-de).days+1
        for a,s in M.items():
            v=s.loc[de:ate].values
            if len(v)>=.9*n: L.append((c_.ciclo_id,w,a,seq(v),(v==0).mean()*100,v.mean(),(v<2).mean()*100))
X=pd.DataFrame(L,columns=['ciclo_id','w','area_id','seq','zero','horas','pouco']).merge(R[['area_id','celula_id','e']],on='area_id')
X['ee']=X.e
for k in ('seq','zero','horas','pouco'): X[k+'_p']=X[k]*X.e
X['e7']=X.e*(X.seq>=7); X['e14']=X.e*(X.seq>=14)
G=X.groupby(['ciclo_id','w','celula_id'])[['ee','seq_p','zero_p','horas_p','pouco_p','e7','e14']].sum().reset_index()
for k in ('seq','zero','horas','pouco'): G[k]=G[k+'_p']/G.ee
G['p7']=100*G.e7/G.ee; G['p14']=100*G.e14/G.ee
Y=G.merge(T,on=['ciclo_id','celula_id'])
ch=[]
for _,c_ in C.iterrows():
    for w,de,ate in J(c_):
        n=(ate-de).days+1
        for a,s in HH.items():
            v=s.loc[de:ate].values
            if len(v)==n: ch.append((c_.ciclo_id,w,a,v.sum()))
Y=Y.merge(pd.DataFrame(ch,columns=['ciclo_id','w','celula_id','chuva']),on=['ciclo_id','w','celula_id'],how='left')

TT={a:g.set_index('data').t.sort_index() for a,g in TM.groupby('celula_id')}
tm=[]
for _,c_ in C.iterrows():
    for w,de,ate in J(c_):
        n=(ate-de).days+1
        for a,x in TT.items():
            v=x.loc[de:ate].values
            if len(v)==n: tm.append((c_.ciclo_id,w,a,v.mean()))
Y=Y.merge(pd.DataFrame(tm,columns=['ciclo_id','w','celula_id','temp']),on=['ciclo_id','w','celula_id'],how='left')
rng=np.random.default_rng(7)
def assoc(d,xc,yc):
    z=d[[xc,yc,'celula_id','ciclo_id','numero']].dropna().copy()
    g=z.groupby(['celula_id','numero'])
    z=z[g[xc].transform('size')>=2]; g=z.groupby(['celula_id','numero'])
    a=(z[xc]-g[xc].transform('mean')).rank().values; b=(z[yc]-g[yc].transform('mean')).rank().values
    r=np.corrcoef(a,b)[0,1]; u=z.ciclo_id.values; idx={k:np.where(u==k)[0] for k in np.unique(u)}; ks=list(idx); R=[]
    for _ in range(500):
        s=np.concatenate([idx[k] for k in rng.choice(ks,len(ks))]); R.append(np.corrcoef(a[s],b[s])[0,1])
    return r,np.percentile(R,2.5),np.percentile(R,97.5),len(z),len(ks)
print('Mesmo hexagono x mesmo numero de ciclo em outros anos; intervalo reamostrando ciclos')
for w in ('14 antes','30 antes','exposicao'):
    d=Y[Y.w==w]; print('\n',w)
    for x,n in (('chuva','chuva'),('temp','temperatura'),('horas','horas de agua'),('zero','% dias sem agua'),('p7','% econ >=7d sem agua')):
        o=[]
        for y in ('ipo','ido','idv'):
            s=assoc(d,x,y); o.append(f"{y} {s[0]:+.2f} [{s[1]:+.2f},{s[2]:+.2f}]"+('*' if s[1]>0 or s[2]<0 else ''))
        print('  ',n.ljust(22),' | '.join(o),'n',s[3],'ciclos',s[4])
