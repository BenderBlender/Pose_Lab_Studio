import {Quaternion} from 'three';

// A rigid prop keeps its centre while the grabbed surface point follows the pull.
export function rotateGrabbedProp({pivot,position,rotation,grab},target){
 const from=grab.clone().sub(pivot),to=target.clone().sub(pivot);
 if(from.lengthSq()<1e-10||to.lengthSq()<1e-10)return {position:position.clone(),rotation:rotation.clone()};
 const delta=new Quaternion().setFromUnitVectors(from.normalize(),to.normalize());
 return {position:position.clone().sub(pivot).applyQuaternion(delta).add(pivot),rotation:delta.multiply(rotation).normalize()};
}
