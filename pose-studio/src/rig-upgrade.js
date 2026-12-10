import {PARTS,RIG_SCHEMA,LEGACY_HUMAN_RIG_IDS,isLegacyHumanPose,migratePoseToCurrent,upgradeFrame,upgradeClip} from './rig.js';
import {upgradeGraph} from './pose-graph.js';
export {upgradeGraph};

// Older human scenes (skeleton v1–v3) become v4 in place: new joints start at
// rest, so every stored pose, key and generated transition looks the same.
export function upgradeSceneData(data,definitionFor){
 if(!Array.isArray(data?.actors))return data;
 for(const a of data.actors){
  let def;try{def=definitionFor(a);}catch{continue;}
  if(def.creature||def.id!==RIG_SCHEMA.id)continue;
  if(a.pose&&isLegacyHumanPose(a.pose,def.parts))a.pose=migratePoseToCurrent(a.pose,def.parts,def.id);
  if(LEGACY_HUMAN_RIG_IDS.includes(a.rig))a.rig=def.id;
  if(a.pose&&LEGACY_HUMAN_RIG_IDS.includes(a.pose.rig))a.pose.rig=def.id;
  upgradeClip(a.motion,def.parts);for(const f of a.keyframes??[])upgradeFrame(f,def.parts);upgradeGraph(a.poseGraph,def.parts);
 }
 if(Array.isArray(data.keyframes))for(const f of data.keyframes)upgradeFrame(f,PARTS);
 return data;
}
