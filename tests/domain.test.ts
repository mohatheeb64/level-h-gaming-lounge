import test from 'node:test';import assert from 'node:assert/strict';import {estimate,overlaps,dateInZone,localInput} from '../lib/domain.ts';
test('all business pricing examples',()=>{assert.equal(estimate(30,2),300);assert.equal(estimate(60,2),600);assert.equal(estimate(60,4),800);assert.equal(estimate(90,4),1200);});
test('fractional hours round only to cents',()=>{assert.equal(estimate(17,2),170);assert.equal(estimate(17,4),226.67);assert.equal(estimate(45,2),450);});
test('half-open ranges allow adjacent but reject crossing and nested slots',()=>{assert.equal(overlaps(0,60,60,90),false);assert.equal(overlaps(0,60,59,90),true);assert.equal(overlaps(0,60,5,15),true);assert.equal(overlaps(0,60,-10,70),true);assert.equal(overlaps(0,60,-30,0),false);});
test('Colombo date and time cross UTC midnight boundary',()=>{const t=new Date('2026-12-02T20:00:00Z');assert.equal(dateInZone('Asia/Colombo',t),'2026-12-03');assert.equal(localInput('Asia/Colombo',t),'2026-12-03T01:30');});

test('all four controller counts and minute pricing',()=>{for(const [n,rate] of [[1,500],[2,600],[3,700],[4,800]] as const){assert.equal(estimate(30,n),rate/2);assert.equal(estimate(60,n),rate);assert.equal(estimate(90,n),rate*1.5);assert.equal(estimate(120,n),rate*2);}assert.equal(estimate(17,1),141.67);assert.equal(estimate(17,3),198.33);});
