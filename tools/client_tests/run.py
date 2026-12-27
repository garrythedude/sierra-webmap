"""Builds a mini project, shows it in dreamseeker and saves the map picture.
usage: python run.py <test folder> [seconds to wait]
The project needs mini.dme and mini.dm with `view = 23x23` and a magenta turf in the south-west and north-east corners."""
import os, shutil, subprocess, sys, time
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.join(HERE,'..','client_compare'))
import capture, numpy as np
BYOND=os.environ.get('BYOND_BIN','C:/Program Files (x86)/BYOND/bin/')
def main(folder,wait=6):
    shutil.copy(os.path.join(HERE,'..','client_compare','skin.dmf'),folder)
    if not os.path.exists(os.path.join(folder,'a.dmi')): shutil.copy(os.path.join(HERE,'overlay_rules','a.dmi'),folder)
    r=subprocess.run([BYOND+'dm.exe','mini.dme'],cwd=folder,capture_output=True,text=True)
    if ' 0 errors' not in r.stdout: sys.exit(r.stdout)
    p=subprocess.Popen([BYOND+'dreamseeker.exe',os.path.abspath(os.path.join(folder,'mini.dmb'))])
    try:
        time.sleep(wait); im=capture.shot(p.pid)
    finally: p.kill(); p.wait()
    a=np.asarray(im).astype(int); hit=(a[...,0]>240)&(a[...,1]<16)&(a[...,2]>240); print('window',im.size)
    if hit.any():
        ys,xs=np.where(hit.any(1))[0],np.where(hit.any(0))[0]; im=im.crop((int(xs[0]),int(ys[0]),int(xs[-1])+1,int(ys[-1])+1)); print('map',im.size)
    im.save(os.path.join(folder,'shot.png'))
    for f in('mini.dmb','mini.rsc','mini.rsc.lk','skin.dmf'):
        try: os.remove(os.path.join(folder,f))
        except OSError: pass
main(sys.argv[1],*map(float,sys.argv[2:]))
