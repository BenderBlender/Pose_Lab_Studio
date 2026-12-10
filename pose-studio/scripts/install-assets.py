"""Install only glTF resources and licence files from user-requested official ZIPs."""
import json, zipfile, pathlib, posixpath, urllib.parse, hashlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
PACKS={
 'base-characters':('Персонажи','character','universalbasecharacters','CC0'),
# Prop packs (fantasy-props, nature, village) were retired on 2026-10-26: props
# are now built-in blocks and Blender imports. Their ZIPs stay in assets/source
# and the extracted copy in ../_archive; add them back here to reinstall.
 'monsters':('Монстры','character','bestiarydungeonmonsterskit','QAL'),
 'animations':('Анимации 1','motion','universalanimationlibrary','CC0'),
 'animations-2':('Анимации 2','motion','universalanimationlibrary2','CC0'),
}
items=[];packs=[]
for pack,(label,kind,page,license) in PACKS.items():
 archive=ROOT/'assets/source'/f'{pack}.zip'
 if not archive.exists():continue
 dest=ROOT/'public/library'/pack;dest.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(archive) as z:
  names=set(z.namelist());models=sorted(n for n in names if n.lower().endswith(('.gltf','.glb')))
  # The hair pack contains a second copy at a different origin; retain the head-rigged copy.
  models=[n for n in models if '/Origin at 0/' not in n]
  required=set(models);aliases={}
  for n in models:
   data=json.loads(z.read(n)) if n.lower().endswith('.gltf') else {}
   for resource in data.get('buffers',[])+data.get('images',[]):
    uri=resource.get('uri','')
    if not uri or uri.startswith('data:'):continue
    if urllib.parse.urlsplit(uri).scheme:raise ValueError('External dependency: '+uri)
    dep=posixpath.normpath(posixpath.join(posixpath.dirname(n),urllib.parse.unquote(uri)))
    if dep not in names:
     actual=dep.replace('_png.png','.png')
     if actual not in names:raise ValueError('Missing dependency: '+dep)
     aliases[dep]=actual;print('Texture alias repaired:',posixpath.basename(dep))
    required.add(dep)
   title=pathlib.PurePosixPath(n).stem
   items.append({'id':pack+'-'+hashlib.sha256(n.encode()).hexdigest()[:12],'pack':pack,'name':title.replace('_',' '),'kind':kind,'url':'/library/'+pack+'/'+urllib.parse.quote(n,safe='/'),'animations':[a.get('name','Animation') for a in data.get('animations',[])]})
  required.update(n for n in names if n.lower().endswith(('.txt','.md')))
  for n in required:
   out=(dest/n).resolve()
   if not out.is_relative_to(dest.resolve()):raise ValueError('Unsafe archive path: '+n)
   out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(z.read(aliases.get(n,n)))
 packs.append({'id':pack,'name':label,'license':license,'source':'https://quaternius.com/packs/'+page+'.html','edition':'Standard','count':len(models)})
 print(pack,len(models),'models')
(ROOT/'public/library/catalog.json').write_text(json.dumps({'packs':packs,'items':items},ensure_ascii=False,indent=2),encoding='utf-8')
