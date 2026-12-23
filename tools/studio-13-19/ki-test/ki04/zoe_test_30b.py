# KI-04: Kopie von zoe_test.py (KI-03, SHA-256 f09f3118...) mit genau drei Aenderungen: Modell qwen3:30b-a3b, num_predict im Denkmodus 6000, Aufrufgrenze 120 s.
"""Python 3.9+ standard library. Offline by default. Synthetic events only."""
import argparse, concurrent.futures as cf, http.client, json, random, sqlite3, statistics, time
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
def calc(rows):
    seen={}; rooms=Counter(); counts=Counter()
    for eid,room,kind,value in rows:
        if not (type(eid) is str and eid and type(room) is str and room and
                kind in ('gift','visit') and type(value) is int and value>=0 and
                (kind=='gift' or value==0)): raise ValueError('bad row')
        key=(room,kind,value)
        if eid in seen:
            if key!=seen[eid]: raise ValueError('conflict')
            continue
        seen[eid]=key
        rooms[room]+=value
        counts[kind]+=1
    return dict(total=sum(rooms.values()), gifts=counts['gift'], visits=counts['visit'],
                duplicates=len(rows)-len(seen), rooms=sorted(rooms.items(),key=lambda x:(-x[1],x[0])))
def oracle(rows):
    db=sqlite3.connect(':memory:')
    try:
        db.execute('create table events(id text, room text, kind text, v integer)')
        db.executemany('insert into events values (?,?,?,?)',rows)
        db.execute('create view uni as select distinct * from events')
        q=lambda s:db.execute(s).fetchall()
        if q('select id from uni group by id having count(*)>1'): raise ValueError('conflict')
        t,g,v,d=q("select total_value, g, v, (select count(*) from events)-n from (select coalesce(sum(v),0) total_value,count(*) filter(where kind='gift') g, count(*) filter(where kind='visit') v,count(*) n from uni)")[0]
        return dict(total=t,gifts=g,visits=v,duplicates=d,rooms=q('select room,sum(v) from uni group by room order by sum(v) desc,room'))
    finally: db.close()
def dataset(n,seed):
    r=random.Random(seed); a=[]
    for i in range(n):
        gift=r.random()<.78
        a.append((str(i),r.choice('ABCDEF'),'gift' if gift else 'visit',r.randint(1,9999) if gift else 0))
        if r.random()<.19:a.append(a[-1])
    r.shuffle(a)
    return a
def check(ok):
    if not ok: raise AssertionError('verification failed')
def offline():
    start=time.monotonic()
    sample=[('A1','A','gift',250),('B1','B','gift',540),('B1','B','gift',540),('C1','C','gift',110),('C2','C','visit',0)]
    check(calc(sample)==oracle(sample)==dict(total=900,gifts=3,visits=1,duplicates=1,rooms=[('B',540),('A',250),('C',110)]))
    for bad in [sample+[('A1','A','gift',500)],[('x','B','gift',-2)],[('x','A','visit',4)],[('x','A','gift',True)],[('x','A','gift',.3)],[('','A','gift',1)]]:
        try:calc(bad)
        except ValueError:continue
        raise AssertionError('bad row accepted')
    for num in range(1000):
        rows=dataset(num%201,num)
        check(calc(rows)==oracle(rows))
    rows=dataset(100000,1000); result=calc(rows);check(result==oracle(rows))
    check(calc([('x','Z','gift',9007199254740993),('y','A','gift',9007199254740993)])['rooms'][0][0]=='A')
    for units in range(10000):
        cents=int((Decimal(units)*Decimal('0.075')).quantize(Decimal(1),rounding=ROUND_HALF_UP))
        check(cents==(units*75+500)//1000)
    print(json.dumps(dict(test='offline',seed_cases=1000,large_input_rows=len(rows),large_totals=result,
        invalid_cases_rejected=6,rounding_examples_synthetic=10000,seconds=round(time.monotonic()-start,3))),flush=True)
def ask(prompt,schema,think,ctx,deadline):
    budget=min(120,deadline-time.monotonic())
    if budget<2:raise TimeoutError('budget')
    req=dict(model='qwen3:30b-a3b',stream=False,think=think,keep_alive='2m',prompt=prompt,
             options=dict(temperature=0,num_ctx=ctx,num_predict=6000 if think else 200))
    if schema:req['format']=schema
    con=http.client.HTTPConnection('127.0.0.1',11435,timeout=budget)
    try:
        con.request('POST','/api/generate',json.dumps(req),{'Content-Type':'application/json'})
        r=con.getresponse()
        if r.status!=200:raise RuntimeError('HTTP '+str(r.status))
        out=json.loads(r.read())
    finally:con.close()
    if not out.get('done'):raise RuntimeError('incomplete')
    return out
def schema(fields):
    return dict(type='object',additionalProperties=False,required=list(fields),properties={k:dict(type=v) for k,v in fields.items()})
def trial(spec,end):
    typ,n,seed,ctx,parallel=spec
    rows=dataset(n,seed); gold=oracle(rows)
    rid='Z'+str(seed);lang=['DE','FR'][seed%2]
    base='Antworte nur als JSON. Gib id exakt als '+rid+' aus. '
    if typ=='tool':
        action=['total','top','visits'][seed%3]
        query={'DE':['Wie viele Diamanten insgesamt?','Welcher Raum liegt vorne?','Wie viele Besuche?'],
               'FR':['Combien de diamants au total ?','Quelle salle arrive en tête ?','Combien de visites ?']}[lang][seed%3]
        prompt=base+'Wähle op aus total (Summe der Diamanten), top (bester Raum), visits (Besuchszahl). Frage: '+query
        shape=schema(dict(id='string',op='string'))
    elif typ=='fr':
        prompt='Traduis en français naturel, tutoiement, sans emoji ni commentaire: '+['Bitte starte am Mittwoch um 19:45 Uhr.','Du hast 2.350 Diamanten gesammelt.','Sende deine Zeiten bitte bis Sonntag um 23:59 Uhr.'][seed%3]
        shape=None
    else:
        prompt=base+'Zähle jede Ereignis-ID nur einmal. total ist Summe der Diamanten, gifts und visits sind Anzahlen. Format ID,Raum,Art,Diamanten. '+json.dumps(rows,separators=(',',':'))
        shape=schema(dict(id='string',total='integer',gifts='integer',visits='integer'))
    t=time.monotonic(); out=ask(prompt,shape,typ=='think',ctx,end)
    rec=dict(mode=typ,seed=seed,n=n,ctx=ctx,clients=parallel,sec=round(time.monotonic()-t,3),
             reason=out.get('done_reason'),tokens=out.get('eval_count'),prompt_tokens=out.get('prompt_eval_count'))
    if out.get('eval_duration'):rec['tok_s']=round(out['eval_count']*1e9/out['eval_duration'],1)
    if typ=='fr':return dict(rec,answer=out['response'],review='manual')
    try:a=json.loads(out['response'])
    except ValueError:a={}
    if type(a)!=dict:a={}
    ok=out.get('done_reason')=='stop' and a.get('id')==rid
    if typ=='tool':
        op=a.get('op');ok=ok and op==action
        if ok:
            result=calc(rows)
            key={'top':'rooms','visits':'visits','total':'total'}[op]
            ok=result[key]==gold[key]
        return dict(rec,ok=ok,lang=lang,expected_op=action,op=op)
    expected={k:gold[k] for k in ('total','gifts','visits')}
    ok=ok and all(type(a.get(k)) is int and a[k]==v for k,v in expected.items())
    return dict(rec,ok=ok,expected=expected,answer=a)
def live():
    end=time.monotonic()+540
    for clients in [1,2,4,8]:
        tasks=[('tool',1000,i,4096,clients) for i in range(24)]
        if clients==1:
            tasks+=[('fr',0,i,4096,1) for i in range(3)]
            tasks+=[('direct',n,i,8192,1) for n in (6,25,100,250) for i in range(3)]
            tasks+=[('think',n,i,8192,1) for n in (6,25,100) for i in range(3)]
        with cf.ThreadPoolExecutor(max_workers=clients) as ex:
            for j in range(0,len(tasks),clients):
                if time.monotonic()>end-60:print('time limit, remaining cases untested');return
                group=tasks[j:j+clients]
                batch=list(ex.map(lambda s:trial(s,end),group))
                for rec in batch:print(json.dumps(rec,ensure_ascii=True),flush=True)
                if clients>1 and any(x['sec']>20 for x in batch):
                    print('latency limit, stop');return
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--local-ollama',action='store_true'); args=p.parse_args()
    offline()
    if args.local_ollama:live()
