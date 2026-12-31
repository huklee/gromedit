"""Picture and sound offset of talking cuts against the originals. usage (in the repo root): .venv/bin/python tools/sync.py <id ...>"""
# where does each finished picture really come from in the original? (video offset per clip), next to audio offset
import json,subprocess,sys,numpy as np; sys.path.insert(0,__import__('os').getcwd())
from gromedit import render as r
from concurrent.futures import ThreadPoolExecutor
def fr(p,a,n,fps,crop=''):
    b=subprocess.run([r.FF,'-v','error','-ss',f'{max(0,a):.4f}','-i',p,'-an','-vf',f'{crop}fps={fps},scale=64:36,format=gray','-frames:v',str(n),'-f','rawvideo','-'],capture_output=True).stdout
    x=np.frombuffer(b,np.uint8).reshape(-1,36,64).astype(float)[:,6:24]; return x-x.mean((1,2),keepdims=True)
def pcm(p,a,t): return np.frombuffer(subprocess.run([r.FF,'-v','error','-ss',f'{max(0,a):.4f}','-t',f'{t:.3f}','-i',p,'-vn','-af','highpass=f=200','-ac','1','-ar','8000','-f','s16le','-'],capture_output=True).stdout,np.int16).astype(float)
def one(i):
    c=json.load(open(f'out/samples/{i}.json')); t=0; out=[]
    for k,x in enumerate(c['clips']):
        L=r.length(c,x)
        if x.get('subs') and L>1.8 and x.get('zoom',1)==1 and x.get('speed',1)==1 and x['in']>.5: out.append((k,t,L,x))
        t+=L
    pick=out[::max(1,len(out)//9)]; res=[]
    for k,t,L,x in pick:
        f=fr(c['output'],t+.5+.001,20,30); s=fr(x['path'],x['in']+.5-.4,120,60)   # source from -0.4 s, 60 fps
        e=[((s[j:j+40:2][:len(f)]-f)**2).mean() for j in range(0,len(s)-40)]
        v=int(np.argmin(e))/60-.4; amb=np.std(e)
        a=pcm(x['path'],x['in'],L); b=pcm(c['output'],t-.4,L+.8); q=np.correlate(b,a,'valid'); au=int(np.abs(q).argmax())/8000-.4
        res.append((k,round(t),f'picture {-v*1000:+.0f}ms',f'sound {au*1000:+.0f}ms'))
    return i,res
with ThreadPoolExecutor(3) as ex:
    for i,z in ex.map(one,sys.argv[1:]):
        print(i); [print('  ',*q) for q in z]
