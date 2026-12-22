import test from 'node:test';import assert from 'node:assert/strict';import {estimate,overlaps,dateInZone,localInput} from '../lib/domain.ts';
test('half-open ranges allow adjacent but reject crossing and nested slots',()=>{assert.equal(overlaps(0,60,60,90),false);assert.equal(overlaps(0,60,59,90),true);assert.equal(overlaps(0,60,5,15),true);assert.equal(overlaps(0,60,-10,70),true);assert.equal(overlaps(0,60,-30,0),false);});
test('Colombo date and time cross UTC midnight boundary',()=>{const t=new Date('2026-12-02T20:00:00Z');assert.equal(dateInZone('Asia/Colombo',t),'2026-12-03');assert.equal(localInput('Asia/Colombo',t),'2026-12-03T01:30');});

test('all six advertised package prices',()=>{for(const [n,half,hour] of [[1,350,500],[2,450,700],[4,650,1000]] as const){assert.equal(estimate(30,n),half);assert.equal(estimate(60,n),hour);}});
test('unpriced durations are rejected rather than silently prorated',()=>{for(const m of [0,15,45,361,390])assert.throws(()=>estimate(m,2));});
