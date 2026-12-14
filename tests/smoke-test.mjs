import assert from 'node:assert/strict';
import {
  createInitialState,
  applyGameAction,
  runAiTurn,
  getReachableMoves,
  countObjectives
} from '../shared/rules.js';

const state = createInitialState(['TEST BLUE','TEST RED']);
assert.equal(state.map.width,10);
assert.equal(state.map.height,8);
assert.equal(state.units.length,8);

// A legal move must update the position and consume the move action.
const infantry = state.units.find(unit => unit.id === 'u2');
assert.ok(getReachableMoves(state,infantry).some(point => point.x === 2 && point.y === 2));
applyGameAction(state,0,{type:'move',unitId:'u2',x:2,y:2});
assert.equal(state.units.find(unit => unit.id === 'u2').x,2);
assert.equal(state.units.find(unit => unit.id === 'u2').moved,true);

// The active player cannot issue commands during the opponent's turn.
applyGameAction(state,0,{type:'endTurn'});
assert.equal(state.activePlayer,1);
assert.throws(() => applyGameAction(state,0,{type:'endTurn'}),/차례가 아닙니다/);

// AI completes its turn and passes control back to player one.
runAiTurn(state);
assert.equal(state.activePlayer,0);
assert.equal(state.turn,2);
assert.equal(state.phase,'active');

// Recruitment consumes credits and adds a new friendly unit.
const before = state.units.length;
const creditsBefore = state.players[0].credits;
applyGameAction(state,0,{type:'recruit',unitType:'infantry'});
assert.equal(state.units.length,before+1);
assert.equal(state.players[0].credits,creditsBefore-4);

// Objective ownership and the two-sector victory rule.
const captureState = createInitialState(['BLUE','RED']);
const captureUnit = captureState.units.find(unit => unit.id === 'u2');
captureUnit.x = 4;
captureUnit.y = 2;
applyGameAction(captureState,0,{type:'move',unitId:captureUnit.id,x:4,y:1});
assert.equal(countObjectives(captureState,0),1);
assert.equal(captureState.phase,'active');

const attackState = createInitialState(['BLUE','RED']);
const tank = attackState.units.find(unit => unit.id === 'u3');
const enemyInfantry = attackState.units.find(unit => unit.id === 'u6');
tank.x = 7; tank.y = 5;
enemyInfantry.x = 8; enemyInfantry.y = 5;
const enemyHp = enemyInfantry.hp;
applyGameAction(attackState,0,{type:'attack',unitId:tank.id,targetId:enemyInfantry.id});
assert.ok(attackState.units.find(unit => unit.id === enemyInfantry.id).hp < enemyHp);

console.log('IRON FRONT smoke test: PASS');
