import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// One selectable chair, with separate solid colliders and open space below it.
// Origin is on the floor under the seat; +Z faces away from the backrest.
export const CHAIR={position:[.85,0,-.15],color:'#b5a17e',seat:[0,.46,0],forward:[0,0,1],parts:[
 {position:[0,.4325,0],size:[.50,.055,.48]},
 ...[-1,1].flatMap(s=>[
  {position:[s*.215,.2025,.205],size:[.045,.405,.045]},
  {position:[s*.215,.455,-.205],size:[.045,.91,.045]},
 ]),
 {position:[0,.775,-.205],size:[.43,.27,.045]},
 {position:[0,.365,.205],size:[.43,.07,.035]},
 {position:[0,.365,-.205],size:[.43,.07,.035]},
 ...[-1,1].map(s=>({position:[s*.215,.365,0],size:[.035,.07,.41]})),
]};

export function propGeometry(definition){
 if(!definition.parts)return new THREE.BoxGeometry(...definition.size);
 const pieces=definition.parts.map(p=>new RoundedBoxGeometry(...p.size,2,.006).translate(...p.position));
 const geometry=mergeGeometries(pieces);pieces.forEach(g=>g.dispose());return geometry;
}
