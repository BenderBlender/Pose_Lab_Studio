import fs from 'node:fs/promises';
import {Box3,Vector3} from 'three';
import {localGltf} from '../tests/local-gltf.js';

// Preserve pack units and modular connections. Only deliberate stylisation
// corrections override the native metre scale; never normalise by height.
const catalog=JSON.parse(await fs.readFile('public/library/catalog.json','utf8'));
const rows=[];
for(const asset of catalog.items){
 const root=(await localGltf('public'+decodeURI(asset.url))).scene;
 const native=new Box3().setFromObject(root).getSize(new Vector3());
 let scale=1,reason='Исходные размеры набора в метрах';
 if(asset.pack==='nature'&&/Grass/.test(asset.name)){scale=.25;reason='Трава: уменьшение стилизованного размера';}
 if(asset.pack==='fantasy-props'&&asset.name==='Carrot'){scale=.45;reason='Морковь: длина около 25 см';}
 if(asset.pack==='fantasy-props'&&/^Coin/.test(asset.name)){scale=.5;reason='Монеты: диаметр около 3 см';}
 const dimensions=native.multiplyScalar(scale).toArray().map(n=>+n.toFixed(6));
 if(dimensions.some(n=>!Number.isFinite(n)||n<=0))throw new Error('Invalid geometry: '+asset.id);
 asset.dimensions=dimensions;asset.defaultHeight=dimensions[1];asset.sizeNote=reason;
 rows.push({id:asset.id,name:asset.name,pack:asset.pack,dimensions,scale,reason});
 root.traverse(o=>o.geometry?.dispose());
}
await fs.writeFile('public/library/catalog.json',JSON.stringify(catalog,null,2)+'\n');
await fs.writeFile('artifacts/asset-size-audit.json',JSON.stringify({units:'metres',humanReference:1.78,items:rows},null,2)+'\n');
console.log('Measured',rows.length,'assets; defaults',Math.min(...rows.map(a=>a.dimensions[1])),Math.max(...rows.map(a=>a.dimensions[1])),'m');
