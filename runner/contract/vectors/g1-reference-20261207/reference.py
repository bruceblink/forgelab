#!/usr/bin/env python3
# Independent codec/parser check only; not the production Manifest validator.
import json, hashlib
from pathlib import Path
class Reject(ValueError): pass
def bad(code): raise Reject(code)
def num(s):
    if not s.isascii() or not s.isdecimal() or (len(s)>1 and s[0]=="0") or int(s)>9007199254740991:
        bad("INVALID_NUMBER")
    return int(s)
def pairs(items):
    obj={}
    for k,v in items:
        if k in obj: bad("DUPLICATE_KEY")
        obj[k]=v
    return obj
def check(x,d=0):
    if d>24: bad("LIMIT")
    if isinstance(x,str):
        if any(not 32<=ord(c)<=126 for c in x): bad("SCHEMA")
    elif isinstance(x,dict):
        for k,v in x.items(): check(k,d+1);check(v,d+1)
    elif isinstance(x,list):
        for v in x: check(v,d+1)
    elif x is None: bad("SCHEMA")
def parse(b):
    if len(b)>262144: bad("MANIFEST_SIZE")
    if b.startswith(b"\xef\xbb\xbf"): bad("MANIFEST_ENCODING")
    try: s=b.decode("utf-8","strict")
    except UnicodeDecodeError: bad("MANIFEST_ENCODING")
    try: x=json.loads(s,object_pairs_hook=pairs,parse_int=num,
                      parse_float=lambda _:bad("INVALID_NUMBER"),parse_constant=lambda _:bad("JSON_SYNTAX"))
    except json.JSONDecodeError: bad("JSON_SYNTAX")
    if type(x) is not dict: bad("SCHEMA")
    check(x);return x
def raw(v):
    return bytes.fromhex(v["raw_hex"]) if "raw_hex" in v else v["raw_json"].encode()
v=json.loads(Path("canonical-vectors.json").read_bytes())
for t in v["canonical_codec"]:
    b=json.dumps(parse(raw(t)),sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()
    assert b==t["expected_canonical_utf8"].encode(), t["id"]
    assert hashlib.sha256(b).hexdigest()==t["expected_sha256"],t["id"]
    print("PASS",t["id"])
for t in v["negative_manifests"]:
    try: parse(raw(t))
    except Reject as e: assert str(e)==t["expected"]["error_code"],(t["id"],str(e))
    else: raise AssertionError(("accepted negative",t["id"]))
    print("PASS",t["id"])
print("Python reference: 20/20")
