"""Before rendering: length, cuts past the end, missing glyphs, captions without a voice, footage already used by other finished videos.
usage: .venv/bin/python tools/dry.py <id ...> [v]"""
import sys,json,subprocess,re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent; sys.path.insert(0,str(ROOT))
import samples as s; from gromedit import render as r
from fontTools.ttLib import TTFont
J=set(TTFont(str(r.JUA)).getBestCmap()); B=set(TTFont(str(r.LOUD)).getBestCmap())
D={}
def dur(p):
    if p not in D:
        m=re.search(r'Duration: (\d+):(\d+):([\d.]+)',subprocess.run([r.FF,'-i',p],capture_output=True).stderr.decode('utf8','replace')); D[p]=int(m[1])*3600+int(m[2])*60+float(m[3])
    return D[p]
USED={}
for f in sorted((ROOT/'out/samples').glob('*.json')):
    if (s.OUT/f'{f.stem}.mp4').exists():
        for x in json.loads(f.read_text())['clips']: USED.setdefault(x['path'],[]).append((f.stem,x['in'],x['in'] if x.get('freeze') else x['out']))
VERB="v" in sys.argv
for i in [a for a in sys.argv[1:] if a!="v"]:
    cut=next(d for d in s.DEFS if d['id']==i)['cut'](); r.check(cut); t=0; talk=0
    for x in cut['clips']:
        L=r.length(cut,x); n=x['path'][-8:-4]
        if n.isdigit() and not x.get('freeze') and x['path'].lower().endswith('mp4') and x['out']>dur(x['path'])-.05: print('  !! past end',n,x['in'],x['out'],dur(x['path']))
        for f,cm in (('note',J),('hud',J),('pop',B)):
            miss=[ch for ch in x.get(f,'') if ord(ch) not in cm and ch!=' ']
            if miss: print('  !! glyph',f,miss,x[f])
        if x.get('subs') and not any(q>x['in'] and p<x['out'] for p,q,_ in s.VOICE.get(f'{n}',[])): print('  ?? no voice heard',n,x['in'],x['subs'][0][2])
        end=x['in']+.04 if x.get('freeze') else x['out']
        for j,a,b in USED.get(x['path'],[]):
            o=min(end,b)-max(x['in'],a)
            if j!=i and o>.3: print(f'  ?? {o:.1f}s already in {j}:',n,round(max(x['in'],a),1))
        txt=' / '.join(q[2] for q in x.get('subs',[])) or x.get('pop') and '*'+x['pop'] or ''.join(q[2] for q in x.get('narr',[])) and '~'+x['narr'][0][2] or x.get('title','')
        if 'v' in s.__dict__ or VERB: print(f"{int(t//60)}:{t%60:04.1f} {L:4.1f} {n} {x['in']:.1f}-{x['out']:.1f} z{x.get('zoom',1):.2f} [{x.get('tag','')}|{x.get('hud','')}] {txt} {'#'+x['note'] if x.get('note') else ''}")
        t+=L; talk+=L*bool(x.get('subs'))
    print(i,f"{int(t//60)}:{t%60:02.0f}",len(cut['clips']),'cuts, talk',round(talk), 'longest silent-caption cut',max(r.length(cut,x) for x in cut['clips'] if x.get('narr')))
