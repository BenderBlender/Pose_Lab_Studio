import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {rotateGrabbedProp} from '../src/prop-grab.js';

test('surface pulling rotates a pre-rotated prop around its centre, preserving size and grab direction',()=>{
 const base={pivot:new Vector3(3,2,-4),position:new Vector3(3,1,-4),rotation:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),.7),grab:new Vector3(3,3,-3)};
 for(const target of [new Vector3(4,3,-4),new Vector3(2,1,-5),base.pivot.clone()]){
  const result=rotateGrabbedProp(base,target),delta=result.rotation.clone().multiply(base.rotation.clone().invert());
  const centre=base.pivot.clone().sub(base.position).applyQuaternion(delta).add(result.position);
  assert.ok(centre.distanceTo(base.pivot)<1e-9);assert.ok(Math.abs(result.rotation.length()-1)<1e-9);
  assert.ok(Math.abs(result.position.distanceTo(base.pivot)-base.position.distanceTo(base.pivot))<1e-9);
  if(target.distanceTo(base.pivot)>0){const direction=base.grab.clone().sub(base.pivot).applyQuaternion(delta).normalize();assert.ok(direction.distanceTo(target.clone().sub(base.pivot).normalize())<1e-9);}
 }
 assert.deepEqual(base.position.toArray(),[3,1,-4]);
});
