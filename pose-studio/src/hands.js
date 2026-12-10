export const FINGER_NAMES=['Большой','Указательный','Средний','Безымянный','Мизинец'];
export function handPreset(name='relaxed'){
 const curls={open:[0,0,0],relaxed:[8,12,10],fist:[65,95,65],point:[65,90,60]};if(!curls[name])throw new Error('Неизвестная форма кисти');
 return {fingers:FINGER_NAMES.map((_,i)=>({curl:name==='point'&&i===1?[0,0,0]:i===0?curls[name].map(x=>x*.65):[...curls[name]],spread:i===0?35:[-5,-1,3,7][i-1]}))};
}
export function validateHand(pose){if(!pose||!Array.isArray(pose.fingers)||pose.fingers.length!==5)throw new Error('Некорректная кисть');for(const f of pose.fingers)if(!Array.isArray(f.curl)||f.curl.length!==3||!f.curl.every(v=>Number.isFinite(v)&&v>=-15&&v<=110)||!Number.isFinite(f.spread)||Math.abs(f.spread)>60)throw new Error('Некорректные углы пальцев');return pose;}

export function blendHands(a,b,t){if(!a&&!b)return undefined;a=a??b;b=b??a;return Object.fromEntries(['handL','handR'].map(id=>[id,{fingers:a[id].fingers.map((f,i)=>({spread:f.spread+(b[id].fingers[i].spread-f.spread)*t,curl:f.curl.map((v,j)=>v+(b[id].fingers[i].curl[j]-v)*t)}))}]));}
