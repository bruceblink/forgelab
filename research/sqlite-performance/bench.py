#!/usr/bin/env python3
"""Independent SQLite benchmark. Python standard library only."""
import argparse, concurrent.futures as cf, hashlib, itertools, json, math, os, platform, random, sqlite3, sys, tempfile, threading, time
from collections import Counter, defaultdict
from pathlib import Path
T=time.perf_counter_ns
SCHEMA='CREATE TABLE events(id INTEGER PRIMARY KEY, tenant INTEGER NOT NULL, state INTEGER NOT NULL, amount INTEGER NOT NULL, payload TEXT NOT NULL)'
INSERT='INSERT INTO events VALUES (?,?,?,?,?)'
UPDATE='UPDATE events SET amount=amount+1 WHERE id=?'
LOOKUP='SELECT amount FROM events WHERE tenant=?'
PLAN='SELECT sum(amount) FROM events WHERE tenant=? AND state=0'
RANGE='SELECT sum(amount) FROM events WHERE tenant<?'
IDX={'none':'','ordinary':'CREATE INDEX ix_tenant ON events(tenant)','covering':'CREATE INDEX ix_cover ON events(tenant,amount)'}
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def row(i): return (i,i*37%1000,int(i%101==0),i*17%10000,'x'*128)
def metric(lat):
    a=sorted(lat); return dict(samples=len(a),**{f'p{k}_ms':a[math.ceil(len(a)*k/100)-1]/1e6 if a else None for k in (50,95,99)},max_ms=a[-1]/1e6 if a else None)
def wal(p):
    w=Path(str(p)+'-wal'); return w.stat().st_size if w.exists() else 0
def connect(p,sync='FULL',timeout=100,auto=1000):
    c=sqlite3.connect(p,timeout=timeout/1000,isolation_level=None)
    for k,v in [('busy_timeout',timeout),('synchronous',sync),('cache_size',-32768),('temp_store','MEMORY'),('mmap_size',0),('wal_autocheckpoint',auto)]: c.execute(f'PRAGMA {k}={v}')
    require(c.execute('PRAGMA synchronous').fetchone()[0]=={'FULL':2,'NORMAL':1}[sync],'sync mismatch'); require(c.execute('PRAGMA wal_autocheckpoint').fetchone()[0]==auto,'checkpoint mismatch'); return c
def setup(p,n,journal='WAL',sync='FULL',auto=1000,index='none'):
    c=connect(p,sync,100,auto); c.execute('PRAGMA page_size=4096'); require(c.execute(f'PRAGMA journal_mode={journal}').fetchone()[0].upper()==journal,'journal mismatch')
    c.execute('BEGIN IMMEDIATE'); c.execute(SCHEMA); c.executemany(INSERT,(row(i) for i in range(1,n+1)))
    if IDX[index]: c.execute(IDX[index])
    c.execute('COMMIT')
    if journal=='WAL': require(c.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()==(0,0,0),'setup checkpoint')
    return c
def checkpoint(c,p,mode='TRUNCATE'):
    before=wal(p); t=T(); result=c.execute(f'PRAGMA wal_checkpoint({mode})').fetchone(); dt=T()-t
    return dict(mode=mode,result=list(result),ms=dt/1e6,wal_before_bytes=before,wal_after_bytes=wal(p))
def finish(c,p,journal,n,changes=None):
    cp=checkpoint(c,p) if journal=='WAL' else None
    if cp: require(cp['result']==[0,0,0],'final checkpoint')
    c.close(); changes=changes or Counter(); c=sqlite3.connect(p)
    try:
        require(c.execute('PRAGMA integrity_check').fetchone()==('ok',),'integrity check'); actual=c.execute('SELECT * FROM events ORDER BY id').fetchall(); require(len(actual)==n,'row count')
        for i,a in enumerate(actual,1):
            r=row(i); require(a==(*r[:3],r[3]+changes[i],r[4]),f'row mismatch {i}')
    finally: c.close()
    return cp
def busy(e): return (getattr(e,'sqlite_errorcode',-1)&255) in (sqlite3.SQLITE_BUSY,sqlite3.SQLITE_LOCKED)
def txn(c,sql,params,rng,cnt):
    start=T(); deadline=start+5_000_000_000
    while True:
        try:
            c.execute('BEGIN IMMEDIATE'); c.executemany(sql,params); c.execute('COMMIT'); return T()-start
        except sqlite3.OperationalError as e:
            if c.in_transaction: c.execute('ROLLBACK')
            if not busy(e): raise
            cnt['busy']+=1
            if T()>=deadline: raise RuntimeError('retry budget exceeded') from e
            time.sleep(rng.uniform(.0005,.002))
def query(p,s,seed,a):
    n=s['n']; planner=s['exp']=='E02'; c=setup(p,n,index=s.get('index','none'))
    if planner:
        c.execute('CREATE INDEX ix_tenant ON events(tenant)'); c.execute('CREATE INDEX ix_state ON events(state)')
        if s['analyzed']: c.execute('ANALYZE')
    sql=PLAN if planner else LOOKUP; expected=defaultdict(list)
    for i in range(1,n+1):
        _,tenant,state,amount,_=row(i)
        if not planner or state==0: expected[tenant].append(amount)
    rng=random.Random(seed); keys=[rng.randrange(1000) for _ in range(a.queries)]; plan=[x[3] for x in c.execute('EXPLAIN QUERY PLAN '+sql,(keys[0],))]; stat=c.execute('SELECT * FROM sqlite_stat1 ORDER BY idx').fetchall() if planner and s['analyzed'] else []
    for k in keys[:50]: c.execute(sql,(k,)).fetchall()
    lat=[]; results=[]; t=T()
    for k in keys:
        t0=T(); v=c.execute(sql,(k,)).fetchall(); lat.append(T()-t0); results.append(v)
    elapsed=(T()-t)/1e9
    for k,v in zip(keys,results):
        if planner: require(v==[(sum(expected[k]) if expected[k] else None,)],'planner result')
        else: require(sorted(x[0] for x in v)==sorted(expected[k]),'lookup result')
    pages=c.execute('PRAGMA page_count').fetchone()[0]; cp=finish(c,p,'WAL',n)
    return dict(elapsed_s=elapsed,queries=len(keys),query_qps=len(keys)/elapsed,returned_rows=sum(map(len,results)),plan=plan,sqlite_stat1=stat,db_pages=pages,query_latency=metric(lat),latency_ns={'query':lat},final_checkpoint=cp)
def insert(p,s,seed,a):
    j=s['journal']; b=s['batch']; n=a.inserts; c=setup(p,0,j,s['sync']); params=[row(i) for i in range(1,n+1)]; rng=random.Random(seed); cnt=Counter(); lat=[]; t=T()
    for i in range(0,n,b): lat.append(txn(c,INSERT,params[i:i+b],rng,cnt))
    elapsed=(T()-t)/1e9; wb=wal(p); cp=finish(c,p,j,n)
    return dict(elapsed_s=elapsed,writes=n,commits=len(lat),write_rows_s=n/elapsed,write_rows_s_with_final_checkpoint=n/(elapsed+(cp['ms']/1000 if cp else 0)),write_latency=metric(lat),latency_ns={'write_txn':lat},wal_bytes=wb,final_checkpoint=cp,busy=cnt['busy'])
def parallel(p,s,seed,a):
    mixed=s['exp']=='E05'; j=s.get('journal','WAL'); auto=s.get('auto',1000); timeout=s.get('timeout',100); n=a.rows; batch=10; w=s.get('writers',1); r=3 if mixed else 0
    keeper=setup(p,n,j,'FULL',auto,'covering' if mixed else 'none'); barrier=threading.Barrier(w+r+1,timeout=15); state={}; per=a.updates//w
    def worker(i):
        c=connect(p,'FULL',timeout,auto); rng=random.Random(seed+i+1); cnt=Counter(); changes=Counter(); lat=[]; point=[]; scan=[]
        try:
            barrier.wait(); start=T()
            if i<w:
                fixed=[(k,) for k in range(i*per+1,(i+1)*per+1)] if not mixed else None
                for offset in (itertools.count() if mixed else range(0,per,batch)):
                    if mixed and T()>=state['deadline']: break
                    params=[(rng.randrange(1,n+1),) for _ in range(batch)] if mixed else fixed[offset:offset+batch]
                    lat.append(txn(c,UPDATE,params,rng,cnt)); changes.update(k for k, in params)
            else:
                while T()<state['deadline']:
                    broad=rng.randrange(10)==0; sql=RANGE if broad else LOOKUP; arg=500 if broad else rng.randrange(1000); t=T()
                    try:
                        v=c.execute(sql,(arg,)).fetchall(); dt=T()-t; require(len(v)==(1 if broad else n//1000),'mixed read cardinality')
                        if broad: require(v[0][0] is not None,'mixed aggregate null')
                        (scan if broad else point).append(dt)
                    except sqlite3.OperationalError as e:
                        if not busy(e): raise
                        cnt['read_busy']+=1
            return dict(worker=i,start=start,end=T(),changes=changes,lat=lat,point=point,scan=scan,counts=cnt)
        finally: c.close()
    with cf.ThreadPoolExecutor(max_workers=w+r) as pool:
        fut=[pool.submit(worker,i) for i in range(w+r)]; wait_until=time.monotonic()+14
        while barrier.n_waiting<w+r:
            if any(f.done() for f in fut): barrier.abort(); [f.result() for f in fut]
            require(time.monotonic()<wait_until,'worker setup timeout'); time.sleep(.0005)
        state['deadline']=T()+int(a.seconds*1e9); barrier.wait(); out=[f.result() for f in fut]
    elapsed=(max(x['end'] for x in out)-min(x['start'] for x in out))/1e9; changes=Counter(); cnt=Counter(); lat=[]; point=[]; scan=[]
    for x in out: changes.update(x['changes']); cnt.update(x['counts']); lat.extend(x['lat']); point.extend(x['point']); scan.extend(x['scan'])
    writes=sum(changes.values()); reads=len(point)+len(scan); require(writes>0 and (not mixed or reads>0),'no operations')
    if not mixed: require(writes==a.updates and len(changes)==writes,'fixed workload mismatch')
    wb=wal(p); cp=finish(keeper,p,j,n,changes)
    return dict(elapsed_s=elapsed,writes=writes,commits=len(lat),write_rows_s=writes/elapsed,read_queries=reads,read_qps=reads/elapsed,write_latency=metric(lat),point_latency=metric(point),range_latency=metric(scan),latency_ns={'write_txn':lat,'point':point,'range':scan},wal_bytes=wb,final_checkpoint=cp,busy=cnt['busy'],read_busy=cnt['read_busy'],workers=[dict(worker=x['worker'],elapsed_s=(x['end']-x['start'])/1e9,writes=sum(x['changes'].values()),point_queries=len(x['point']),range_queries=len(x['scan']),**x['counts']) for x in out])
def pin(p,s,seed,a):
    n=a.rows; c=setup(p,n,'WAL','FULL',0); reader=None
    if s['pinned']:
        reader=connect(p,'FULL',0,0); reader.execute('BEGIN'); old=reader.execute('SELECT amount FROM events WHERE id=1').fetchone()[0]
    rng=random.Random(seed); cnt=Counter(); changes=Counter(); lat=[]; t=T()
    for i in range(a.checkpoint_writes):
        k=i%n+1; lat.append(txn(c,UPDATE,[(k,)],rng,cnt)); changes[k]+=1
    elapsed=(T()-t)/1e9; c.execute('PRAGMA busy_timeout=0'); passive=checkpoint(c,p,'PASSIVE'); trunc=checkpoint(c,p,'TRUNCATE')
    if reader:
        require(reader.execute('SELECT amount FROM events WHERE id=1').fetchone()[0]==old,'snapshot changed'); require(c.execute('SELECT amount FROM events WHERE id=1').fetchone()[0]==old+changes[1],'new commit not visible'); require(passive['result'][1]>passive['result'][2] and trunc['result'][0]==1,'pinned checkpoint did not block'); reader.execute('COMMIT'); reader.close()
    else: require(passive['result'][1]==passive['result'][2] and trunc['result']==[0,0,0],'unpinned checkpoint')
    final=finish(c,p,'WAL',n,changes)
    return dict(elapsed_s=elapsed,writes=sum(changes.values()),write_rows_s=sum(changes.values())/elapsed,write_latency=metric(lat),latency_ns={'write_txn':lat},passive=passive,truncate_before_release=trunc,final_checkpoint=final)
def cases(a):
    out=[dict(exp='E01',n=n,index=i) for n in a.query_sizes for i in IDX]
    out += [dict(exp='E02',n=a.rows,analyzed=b) for b in (False,True)]
    out += [dict(exp='E03',journal=j,sync=s,batch=b) for j,s in [('DELETE','FULL'),('WAL','FULL'),('WAL','NORMAL')] for b in (1,20,100)]
    out += [dict(exp='E04',writers=w,timeout=t,batch=10) for w,t in [(1,100),(2,100),(4,100),(4,0)]]
    out += [dict(exp='E05',journal=j,auto=t,writers=1,readers=3,batch=10) for j,t in [('DELETE',1000),('WAL',100),('WAL',1000),('WAL',0)]]
    out += [dict(exp='E06',pinned=b) for b in (False,True)]; return out
def read_file(p):
    try: return Path(p).read_text().strip()
    except OSError: return None
def main():
    ap=argparse.ArgumentParser(description=__doc__); ap.add_argument('--out',type=Path,required=True); ap.add_argument('--work-dir',type=Path); ap.add_argument('--repeats',type=int,default=3); ap.add_argument('--seed',type=int,default=20261204); ap.add_argument('--query-sizes',type=int,nargs='+',default=[10000,100000]); ap.add_argument('--rows',type=int,default=10000); ap.add_argument('--queries',type=int,default=600); ap.add_argument('--inserts',type=int,default=2000); ap.add_argument('--updates',type=int,default=2400); ap.add_argument('--seconds',type=float,default=.8); ap.add_argument('--checkpoint-writes',type=int,default=300); ap.add_argument('--experiments',nargs='+',choices=[f'E{i:02}' for i in range(1,7)],default=[f'E{i:02}' for i in range(1,7)]); ap.add_argument('--require-version',default='3.46.1'); a=ap.parse_args()
    require(sqlite3.sqlite_version==a.require_version or a.require_version=='any',f'SQLite {sqlite3.sqlite_version} != {a.require_version}')
    require(a.rows>=1000 and a.rows%1000==0 and a.updates<=a.rows and a.updates%40==0,'rows/updates invalid'); require(all(n>=1000 and n%1000==0 for n in a.query_sizes),'query sizes must be multiples of 1000'); require(all(v>0 for v in [a.repeats,a.queries,a.inserts,a.updates,a.seconds,a.checkpoint_writes]),'positive parameters')
    a.out.mkdir(parents=True,exist_ok=False)
    if a.work_dir: a.work_dir.mkdir(parents=True,exist_ok=True)
    c=sqlite3.connect(':memory:'); opts=[x[0] for x in c.execute('PRAGMA compile_options')]; sid=c.execute('SELECT sqlite_source_id()').fetchone()[0]; c.close()
    cfg={k:str(v) if isinstance(v,Path) else v for k,v in vars(a).items()}
    with tempfile.TemporaryDirectory(prefix='sqlite-lab-',dir=a.work_dir) as temp:
        meta=dict(sqlite=sqlite3.sqlite_version,sqlite_source_id=sid,python=sys.version,platform=platform.platform(),cpu_count=os.cpu_count(),cpu_affinity=sorted(os.sched_getaffinity(0)) if hasattr(os,'sched_getaffinity') else None,cpu_max=read_file('/sys/fs/cgroup/cpu.max'),memory_max=read_file('/sys/fs/cgroup/memory.max'),mountinfo=read_file('/proc/self/mountinfo'),db_parent=str(Path(temp).parent),compile_options=opts,config=cfg,code_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),timer='perf_counter_ns',started_utc=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()))
        (a.out/'environment.json').write_text(json.dumps(meta,indent=2)+'\n'); all_cases=[s for s in cases(a) if s['exp'] in a.experiments]; completed=0; funcs={'E01':query,'E02':query,'E03':insert,'E04':parallel,'E05':parallel,'E06':pin}
        with (a.out/'trials.jsonl').open('w') as f:
            for rep in range(a.repeats):
                order=list(all_cases); random.Random(a.seed+rep).shuffle(order)
                for pos,s in enumerate(order):
                    with tempfile.TemporaryDirectory(dir=temp) as d:
                        seed=a.seed+rep*10000; record=dict(repeat=rep+1,position=pos+1,case=s,seed=seed)
                        try: record.update(funcs[s['exp']](Path(d)/'trial.db',s,seed,a)); record['status']='ok'
                        except Exception as e: record.update(status='failed',error=repr(e)); f.write(json.dumps(record)+'\n'); f.flush(); raise
                        f.write(json.dumps(record,separators=(',',':'))+'\n'); f.flush(); completed+=1; print(f'{completed}/{len(all_cases)*a.repeats} {s} OK',flush=True)
        (a.out/'completed.json').write_text(json.dumps(dict(completed=completed,expected=len(all_cases)*a.repeats,status='ok'),indent=2)+'\n')
if __name__=='__main__': main()
