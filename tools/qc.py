"""Finished videos: one frame per cut -> /tmp/s<id>_N.jpg, plus silence, black and loudness.
usage: .venv/bin/python tools/qc.py a <id ...>"""
# one frame per cut (middle) as sheets + silence + loudness of finished videos
import sys,subprocess,re,json
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent; sys.path.insert(0,str(ROOT)); from gromedit import render as r
from concurrent.futures import ThreadPoolExecutor
F=r.FF; R=f'{ROOT}/'
def run(a): 
    p=subprocess.run([F,'-hide_banner','-nostdin',*a],capture_output=True,text=True)
    if p.returncode: print(p.stderr[-500:])
    return p.stderr
def one(i,sound='a' in sys.argv):
    v=f'{R}web/data/samples/{i}.mp4'; cut=json.load(open(f'{R}out/samples/{i}.json')); t=0; ns=[]
    for c in cut['clips']:
        L=round(r.length(cut,c)*30); ns.append(t+L*2//3); t+=L
    run(['-y','-i',v,'-vf',"select='"+'+'.join('('+'+'.join(f'eq(n,{n})' for n in ns[k:k+30])+')' for k in range(0,len(ns),30))+"',scale=320:-2,drawtext=fontfile="+R+"out/caption-bold.ttf:text='%{pts}':fontsize=15:fontcolor=lime:x=2:y=26:box=1:boxcolor=black,tile=6x9",'-fps_mode','vfr','-q:v','3',f'/tmp/s{i}_%d.jpg'])
    if not sound: return i,
    e=run(['-i',v,'-af','silencedetect=n=-38dB:d=0.35,ebur128','-vf','blackdetect=d=0.1','-f','null','-'])
    return i,re.findall(r'Duration: \S+',e)[0],t/30,'silences',re.findall(r'silence_end: ([\d.]+) \| silence_duration: ([\d.]+)',e),'black',re.findall(r'black_start:\S+ black_end:\S+',e),re.findall(r'I: +(-[\d.]+) LUFS',e)[-1],re.findall(r'LRA: +([\d.]+)',e)[-1]
with ThreadPoolExecutor(3) as x:
    for q in x.map(one,[a for a in sys.argv[1:] if a!='a']): print(*q)
