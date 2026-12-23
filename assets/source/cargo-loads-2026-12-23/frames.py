"""The frames folder for tools/pack-atlas.mjs: the rendered loads, trimmed, with the painted narrow ones of the atlas so far.

  python3 -I frames.py <frames folder> <folder of loads3d.py's pictures> public/assets/wagons
"""
import json,glob,os,re,shutil,sys
from PIL import Image
out,rend,atlas=sys.argv[1:4]; shutil.rmtree(out,ignore_errors=True); os.makedirs(out); meta={'partial':True,'resolution':2,'frames':{}}
done=set()
for p in glob.glob(rend+'/load_*.png'):
    n=os.path.basename(p)[:-4]; im=Image.open(p).convert('RGBA'); bb=im.getbbox(); c=im.crop(bb); c.save(f'{out}/{n}.png'); meta['frames']['rolling/'+n]={'ax':im.width/2-bb[0],'ay':im.height/2-bb[1]}; done.add(n)
j=json.load(open(atlas+'.json')); sheet=Image.open(atlas+'.png').convert('RGBA')
for k,r in j['frames'].items():
    n=k.split('/')[1]
    if n in done or not re.search(r'load_(logs|bales|crates)_n_',n): continue
    sheet.crop((r['x'],r['y'],r['x']+r['w'],r['y']+r['h'])).save(f'{out}/{n}.png'); meta['frames']['rolling/'+n]={'ax':r['ax'],'ay':r['ay']}
json.dump(meta,open(out+'/atlas.json','w')); print(len(meta['frames']))
