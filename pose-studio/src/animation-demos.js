import {Euler,Quaternion,Vector3} from 'three';
import {PARTS,RIG_SCHEMA,presetFrame,forwardKinematics} from './rig.js';
import {handPreset} from './hands.js';
import {emptyGraph,addPose,graphKeys,buildGraphClip} from './pose-graph.js';
import {characterConfig} from './characters.js';

function pose(angles={},root=[0,1.02,0],{air=false,hands='relaxed',support=['footL','footR']}={}){
 const f={time:0,...presetFrame('neutral'),root:[...root],hands:{handL:handPreset(hands),handR:handPreset(hands)}};
 for(const [id,xyz]of Object.entries(angles))f.rotations[id]=new Quaternion().setFromEuler(new Euler(...xyz.map(v=>v*Math.PI/180),PARTS.find(d=>d.id===id).rotationOrder??'XYZ')).toArray();
 if(!air){const fk=forwardKinematics(f);let bottom=Infinity;for(const id of support){const d=PARTS.find(p=>p.id===id),t=fk.get(id);for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])bottom=Math.min(bottom,new Vector3(x*d.size[0],y*d.size[1],z*d.size[2]).applyQuaternion(t.quaternion).add(t.position).y);}f.root[1]+=.015-bottom;}
 return f;
}
export function createDemoScene(kind='simple'){
 const g=emptyGraph(),complex=kind==='stunt';
 const guard={upperArmL:[-45,0,-25],forearmL:[-105,0,0],upperArmR:[-50,0,28],forearmR:[-100,0,0],thighL:[-12,0,-10],shinL:[20,0,0],thighR:[-8,0,12],shinR:[15,0,0]};
 const entries=complex?[
  ['Готовность','Стойка перед трюком. Руки у груди, колени чуть согнуты.',pose(guard)],
  ['Уклон','Низкий уклон влево. Обе стопы на полу, корпус наклонён.',pose({...guard,spine:[18,0,-20],chest:[12,-15,0],thighL:[-55,0,-15],shinL:[95,0,0],thighR:[-45,0,18],shinR:[80,0,0]},[-.18,.75,0])],
  ['Колено вверх','Опора на левую ногу. Правое колено поднято для удара.',pose({...guard,thighR:[-100,0,8],shinR:[125,0,0],footR:[-15,0,0]},[0,1.02,.12],{support:['footL']})],
  ['Фронтальный удар','Правая нога вытянута вперёд. Руки удерживают баланс.',pose({...guard,spine:[-12,0,0],thighR:[-105,0,6],shinR:[8,0,0],footR:[12,0,0],upperArmR:[-45,0,65]},[0,1.02,.15],{support:['footL']})],
  ['Замах','Нога возвращается. Низкая стойка и замах руками перед прыжком.',pose({...guard,pelvis:[0,40,0],thighL:[-45,0,-12],shinL:[75,0,0],thighR:[-45,0,12],shinR:[75,0,0],upperArmL:[35,0,-25],upperArmR:[35,0,25],forearmL:[-25,0,0],forearmR:[-25,0,0]},[.08,.8,.18])],
  ['Прыжок с разворотом','В воздухе: разворот на 110 градусов, ноги подобраны, руки разведены.',pose({...guard,pelvis:[0,110,0],thighL:[-65,0,-15],shinL:[105,0,0],thighR:[-50,0,20],shinR:[95,0,0],upperArmL:[-35,0,-95],upperArmR:[-35,0,95],forearmL:[-35,0,0],forearmR:[-35,0,0]},[.18,1.55,.3],{air:true})],
  ['Приземление','Разворот завершён. Приземление на две ноги с глубоким сгибанием коленей.',pose({...guard,pelvis:[0,180,0],spine:[15,0,0],thighL:[-55,0,-15],shinL:[90,0,0],thighR:[-55,0,15],shinR:[90,0,0]},[.25,.75,.4])],
  ['Финальная стойка','Выпрямляется и удерживает боевую стойку после трюка.',pose({...guard,pelvis:[0,180,0]},[.25,1.02,.4])]
 ]:[
  ['Спокойная стойка','Стоит прямо, руки свободно опущены.',pose()],
  ['Приветствие','Правая рука поднята. Ладонь раскрыта и обращена к зрителю.',pose({upperArmR:[-15,0,145],forearmR:[-20,0,0],handR:[0,0,0] },[0,1.02,0],{hands:'open'})],
  ['Рука опущена','Возвращается в спокойную стойку. Пальцы расслаблены.',pose()]
 ];
 const motions=complex?[
  ['gesture',1,'Быстро уйти корпусом вниз и влево.','An object ducks down to dodge a punch.'],
  ['gesture',.8,'Поднять правое колено, перенести вес на левую ногу.','An object stands on its left leg and raises its right knee.'],
  ['gesture',.55,'Резко выпрямить правую ногу для фронтального удара.','An object performs a forward kick with its right leg.'],
  ['turn',1.1,'Убрать ногу и подготовить прыжок с замахом рук.','An object retracts its kicking leg and crouches to jump.'],
  ['custom',.7,'Оттолкнуться и развернуться в прыжке.','An object jumps up and turns around in the air.'],
  ['custom',.65,'Довернуться и мягко приземлиться.','An object lands from a spinning jump and bends its knees.'],
  ['stand',1.2,'Подняться из приземления в устойчивую стойку.','An object rises from a crouch into a martial arts stance.']
 ]:[['gesture',2,'Плавно поднять правую руку для приветствия.','An object raises its right hand to greet someone.'],['gesture',2,'Спокойно опустить руку.','An object lowers its right arm and relaxes.']];
 for(const [i,[name,description,frame]]of entries.entries()){const previous=g.nodes.at(-1);const n=addPose(g,frame,previous?.id);n.id=`${kind}-pose-${i+1}`;if(i===0)g.start=n.id;else{const e=g.edges.at(-1);e.to=n.id;e.id=`${kind}-transition-${i}`;[e.kind,e.duration,e.description,e.prompt]=motions[i-1];e.easing='smooth';}n.name=name;n.description=description;}
 const clip=buildGraphClip(g,RIG_SCHEMA.id,PARTS),fk=forwardKinematics(g.nodes[0].frame);
 return {format:'pose-lab-scene',version:1,units:'metres',upAxis:'Y',activeActor:'actor-1',actors:[{id:'actor-1',name:complex?'Демо · акробатическая связка':'Демо · приветствие',character:characterConfig(),rig:RIG_SCHEMA.id,appearance:{variant:'anatomical',material:'regions',hands:structuredClone(g.nodes[0].frame.hands)},pose:{version:1,rig:RIG_SCHEMA.id,parts:[...fk].map(([id,t])=>({id,p:t.position.toArray(),q:t.quaternion.toArray(),pinned:false}))},motion:clip,playhead:0,keyframes:graphKeys(g),poseGraph:g}],props:{preset:'empty',items:[]},camera:{position:complex?[3.4,2.2,5.2]:[2.8,1.8,4.4],target:[0,1,0],fov:38,aspect:'16:9'},shot:{prompt:complex?'Пробная хореография в духе комедийного боевика: уклон, фронтальный удар, прыжок с разворотом, приземление. Проверяем границы UniMate; физическая достоверность не гарантирована.':'Простая демонстрация: персонаж поднимает руку и опускает её. Сравни плавный просмотр и результат UniMate.'},keyframes:graphKeys(g)};
}
