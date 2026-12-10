import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import {BLOCKS} from '../src/blocks.js';
import {inspectSceneLayout,placeLayoutObject} from '../src/scene-layout.js';

const project={assetLibrary:{items:new Map()},objects:[]};
const scene=items=>({props:{preset:'empty',items},actors:[]});
const block=(index,type,position)=>({id:'prop-'+index,assetId:'block:'+type,size:BLOCKS[type].size,
 position,rotation:[0,0,0,1],collision:true});
const plan=items=>({scene:scene(items),blocks:items.map(item=>({id:item.id,name:BLOCKS[item.assetId.slice(6)].name}))});
await RAPIER.init();

test('the proposed layout reports a blocked doorway, intersecting furniture and decor without support',()=>{
 const door=block(1,'wallDoor',[0,0,0]),chest=block(2,'chest',[0,0,0]);
 const tallTables=[block(3,'table',[2,0,1]),block(4,'table',[2.3,0,1])];
 const book=block(5,'book',[2,.75,1]),floating=block(6,'decanter',[-2,1,2]);
 const layout=inspectSceneLayout(project,scene([]),plan([door,chest,...tallTables,book,floating]),[
  {name:'Сундук с референса',object:'prop-2',detail:'Сходная форма'},
  {name:'Портрет',object:'',detail:'Отсутствует в библиотеке'}
 ]);
 assert.ok(layout.issues.some(issue=>issue.type==='door'&&issue.ids[0]==='prop-1'));
 assert.ok(layout.issues.some(issue=>issue.type==='intersection'&&issue.ids.join(',')==='prop-3,prop-4'));
 assert.ok(layout.issues.some(issue=>issue.type==='support'&&issue.ids[0]==='prop-6'));
 assert.ok(!layout.issues.some(issue=>issue.type==='support'&&issue.ids[0]==='prop-5'));
 assert.equal(layout.inventory.find(item=>item.name==='Сундук с референса').number,2);
 assert.equal(layout.inventory.find(item=>item.name==='Портрет').number,null);

 const revised=inspectSceneLayout(project,scene([]),plan([door,block(2,'chest',[1.5,0,1])]),[]);
 assert.deepEqual(revised.issues,[]);
});

test('manual position and rotation keep object identity and reference numbers while updating clearance',()=>{
 const door=block(1,'wallDoor',[0,0,0]),chest=block(2,'chest',[1.5,0,1]);
 const draft=plan([door,chest]),base=scene([]),inventory=[
  {name:'Сундук',object:'prop-2',markers:[{reference:1,x:.62,y:.34},{reference:2,x:1.2,y:.7}]}
 ];
 const before=inspectSceneLayout(project,base,draft,inventory);
 assert.equal(placeLayoutObject(draft,before.objects[1],[0,0,0],Math.PI/6),true);
 const after=inspectSceneLayout(project,base,draft,inventory);
 assert.deepEqual(after.inventory[0].markers,[{reference:1,x:.62,y:.34}]);
 assert.equal(after.inventory[0].number,2);
 assert.deepEqual(after.objects[1].position,[0,0,0]);
 assert.ok(Math.abs(after.objects[1].yaw-Math.PI/6)<1e-8);
 assert.ok(after.issues.some(issue=>issue.type==='door'));
 assert.equal(chest.assetId,'block:chest');
});

