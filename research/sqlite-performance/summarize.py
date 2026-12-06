#!/usr/bin/env python3
"""Validate trial evidence and produce a CSV and a readable Markdown summary."""
import argparse,csv,hashlib,json,statistics,sys
from collections import defaultdict
from pathlib import Path
from bench import cases,metric,require
from types import SimpleNamespace

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('directory',type=Path);a=p.parse_args();d=a.directory
    meta=json.loads((d/'environment.json').read_text()); cfg=SimpleNamespace(**meta['config']); done=json.loads((d/'completed.json').read_text()); rows=[json.loads(x) for x in (d/'trials.jsonl').read_text().splitlines()]
    require(meta['code_sha256']==hashlib.sha256(Path(__file__).with_name('bench.py').read_bytes()).hexdigest(),'benchmark source digest mismatch')
    expected={json.dumps(c,sort_keys=True) for c in cases(cfg) if c['exp'] in cfg.experiments}; require(done==dict(completed=len(rows),expected=len(expected)*cfg.repeats,status='ok'),'completion mismatch'); require(len(rows)==len(expected)*cfg.repeats,'missing trial')
    groups=defaultdict(list); seen=set()
    for x in rows:
        k=json.dumps(x['case'],sort_keys=True); ident=(k,x['repeat']); require(k in expected and 1<=x['repeat']<=cfg.repeats and ident not in seen and x['status']=='ok','invalid trial identity');seen.add(ident);groups[k].append(x)
        for name,lat in x['latency_ns'].items():
            require(all(isinstance(v,int) and v>=0 for v in lat),'invalid latency'); field={'query':'query_latency','write_txn':'write_latency','point':'point_latency','range':'range_latency'}[name]; require(metric(lat)==x[field],'latency statistic mismatch')
        for count,qps in [('queries','query_qps'),('writes','write_rows_s'),('read_queries','read_qps')]:
            if qps in x: require(abs(x[count]/x['elapsed_s']-x[qps])<1e-7*max(1,x[qps]),'throughput mismatch')
    output=[]
    for key,g in sorted(groups.items()):
        c=json.loads(key); row=dict(exp=c.pop('exp'),case=json.dumps(c,ensure_ascii=False,sort_keys=True),trials=len(g))
        def add(label,vals):
            vals=[v for v in vals if v is not None]
            if vals: row[label+'_median']=statistics.median(vals); row[label+'_min']=min(vals); row[label+'_max']=max(vals)
        for name in ('query_qps','write_rows_s','write_rows_s_with_final_checkpoint','read_qps','wal_bytes','busy','read_busy','elapsed_s','db_pages','writes','commits','read_queries'): add(name,[x.get(name) for x in g])
        for name in ('query','write','point','range'):
            for m in ('samples','p50_ms','p95_ms','p99_ms','max_ms'): add(f'{name}_{m}',[x.get(name+'_latency',{}).get(m) for x in g])
        add('final_checkpoint_ms',[(x.get('final_checkpoint') or {}).get('ms') for x in g])
        if 'plan' in g[0]: row['plans']=json.dumps(sorted({'; '.join(x['plan']) for x in g}),ensure_ascii=False)
        for f in ('passive','truncate_before_release','final_checkpoint'):
            if g[0].get(f): row[f+'_results']=json.dumps(sorted({tuple(x[f]['result']) for x in g})); add(f+'_wal_before_bytes',[x[f]['wal_before_bytes'] for x in g]); add(f+'_wal_after_bytes',[x[f]['wal_after_bytes'] for x in g])
        output.append(row)
    columns=list(dict.fromkeys(k for row in output for k in row));
    with (d/'summary.csv').open('w',newline='') as f: w=csv.DictWriter(f,fieldnames=columns);w.writeheader();w.writerows(output)
    (d/'summary.json').write_text(json.dumps(output,indent=2)+'\n'); print(f'Validated {len(rows)} trials / {len(groups)} cases, wrote summary.csv and summary.json')
if __name__=='__main__': main()
