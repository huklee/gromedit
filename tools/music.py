"""Is the expected music really in each finished mp4? Correlates final audio with a rebuilt music bed, per second."""
import sys,json,subprocess
sys.path.insert(0,__import__('os').getcwd())
import numpy as np, samples; from gromedit import render as R
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
FF=samples.FF
def pcm(args):
    p=subprocess.run([FF,'-v','error',*args,'-ac','1','-ar','8000','-f','s16le','-'],capture_output=True)
    return np.frombuffer(p.stdout,np.int16).astype(float),p.stderr[-200:]
def go(id):
    cut=json.loads((samples.WORK/f'{id}.json').read_text()); C=cut['clips']
    T=[0]
    for c in C: T.append(T[-1]+R.length(cut,c))
    parts=[[0,cut['bgm'],None]] if cut.get('bgm') else []
    parts+=[[t,c['bgm'],c.get('bgm_in')] for t,c in zip(T,C) if c.get('bgm')]
    if not parts: return id,'no music'
    bed=np.zeros(int(T[-1]*8000)+8000);used={}
    for n,(a,b,start) in enumerate(parts):
        sec=(parts[n+1][0] if n+1<len(parts) else T[-1])-a;off=used.get(b,0) if start is None else start;used[b]=off+sec
        if sec<=0: continue
        x,e=pcm(['-stream_loop','-1','-i',str(Path(b).expanduser()),'-ss',f'{off:.3f}','-t',f'{sec:.3f}'])
        if not len(x): return id,f'{Path(b).name}: {e}'
        i=int(a*8000);bed[i:i+len(x)]=x[:len(bed)-i]
    f,_=pcm(['-i',cut['output'],'-vn'])
    good=[];bad=[]
    for n,c in enumerate(C):
        lv=c.get('music',cut.get('bgm_gain',.35))
        if lv<.3 or T[n+1]-T[n]<1.2: continue
        i=int((T[n]+.5)*8000);j=int((T[n+1]-.4)*8000);y=f[i:j]
        best=max(abs(np.corrcoef(y,bed[i+s:i+s+len(y)])[0,1]) for s in range(-40,41)) if y.std()>0 else 0
        (good if best>.25 else bad).append((n,round(T[n],1),round(float(best),2),c.get('gain')))
    return id,f'music heard in {len(good)} of {len(good)+len(bad)} music-led clips; missing: {bad}'
with ThreadPoolExecutor(3) as p:
    for r in p.map(go,sys.argv[1:]): print(*r,flush=True)
