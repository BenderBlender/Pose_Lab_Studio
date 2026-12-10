import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,PerspectiveCamera,Vector3} from 'three';
import {CameraNavigation} from '../src/camera-navigation.js';
test('horizontal WASD holds elevation; spatial WASD follows pitch, and arrows still lift in world space',()=>{
 const camera=new PerspectiveCamera(),controls={target:new Vector3()},nav=Object.assign(Object.create(CameraNavigation.prototype),{view:{camera,controls,cameraRoll:0},enabled:true,keys:new Set(['KeyW']),speed:2,euler:new Euler(-Math.PI/4,0,0,'YXZ'),changed(){}});
 nav.apply();nav.spatial=false;nav.update(.5);assert.equal(camera.position.y,0);assert.equal(camera.position.z,-1);
 camera.position.set(0,0,0);nav.spatial=true;nav.update(.5);assert.ok(camera.position.y<-.7);assert.ok(Math.abs(camera.position.length()-1)<1e-8);
 camera.position.set(0,0,0);nav.keys=new Set(['ArrowUp']);nav.update(.5);assert.deepEqual(camera.position.toArray(),[0,1,0]);
});
