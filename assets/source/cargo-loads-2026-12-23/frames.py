"""The frames folder for tools/pack-atlas.mjs: the rendered loads, made crisp and trimmed, and every other frame as the atlas has it.

  python3 -I frames.py <frames folder> <folder of loads3d.py's pictures> public/assets/wagons
"""
import json,glob,os,shutil,sys
import numpy as np
from PIL import Image
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))   # -I leaves it out
from crisp import crisp
out,rend,atlas=sys.argv[1:4]; shutil.rmtree(out,ignore_errors=True); os.makedirs(out); meta={'partial':True,'resolution':2,'frames':{}}
done=set()
for p in glob.glob(rend+'/load_*.png'):
    n=os.path.basename(p)[:-4]; im=Image.fromarray(crisp(np.asarray(Image.open(p).convert('RGBA')))); bb=im.getbbox(); c=im.crop(bb); c.save(f'{out}/{n}.png'); meta['frames']['rolling/'+n]={'ax':im.width/2-bb[0],'ay':im.height/2-bb[1]}; done.add(n)
j=json.load(open(atlas+'.json')); sheet=Image.open(atlas+('.png' if os.path.exists(atlas+'.png') else '.webp')).convert('RGBA')
for k,r in j['frames'].items():
    n=k.split('/')[1]
    if n in done: continue
    sheet.crop((r['x'],r['y'],r['x']+r['w'],r['y']+r['h'])).save(f'{out}/{n}.png'); meta['frames']['rolling/'+n]={'ax':r['ax'],'ay':r['ay']}
json.dump(meta,open(out+'/atlas.json','w')); print(len(meta['frames']))
