export const GAME_NAME = 'IRON FRONT: DOMINION';
export const MAP_WIDTH = 10;
export const MAP_HEIGHT = 8;

export const UNIT_TYPES = {
  infantry: { name: '보병', code: 'INF', cost: 4, hp: 100, move: 2, range: 1, attack: 42, role: '점령·근거리 전투' },
  tank: { name: '전차', code: 'TNK', cost: 7, hp: 160, move: 3, range: 1, attack: 66, role: '돌파·중장갑' },
  artillery: { name: '자주포', code: 'ART', cost: 6, hp: 90, move: 2, range: 3, attack: 58, role: '장거리 화력' },
  recon: { name: '정찰차', code: 'REC', cost: 5, hp: 80, move: 4, range: 1, attack: 30, role: '기동·거점 점령' },
  hq: { name: '사령부', code: 'HQ', cost: 0, hp: 400, move: 0, range: 1, attack: 35, role: '핵심 기지' }
};

const TERRAIN_ROWS = [
  ['forest','plain','plain','hill','plain','plain','forest','plain','plain','forest'],
  ['forest','plain','water','water','plain','hill','hill','plain','forest','forest'],
  ['plain','road','plain','plain','forest','plain','plain','forest','road','plain'],
  ['plain','plain','hill','road','road','road','road','plain','hill','plain'],
  ['plain','forest','plain','road','urban','road','plain','forest','plain','plain'],
  ['forest','plain','plain','hill','road','hill','plain','plain','forest','forest'],
  ['plain','hill','forest','plain','plain','plain','forest','hill','plain','plain'],
  ['forest','forest','plain','plain','plain','plain','plain','plain','forest','plain']
];

const OBJECTIVES = [
  { x: 4, y: 1, name: 'NORTH RELAY' },
  { x: 5, y: 6, name: 'SOUTH RELAY' },
  { x: 4, y: 4, name: 'CENTRAL DEPOT' }
];

const DIRECTIONS = [[1,0],[-1,0],[0,1],[0,-1]];

export function createInitialState(playerNames = ['BLUE COMMAND', 'RED COMMAND']) {
  const tiles = [];
  for (let y = 0; y < MAP_HEIGHT; y++) {
    for (let x = 0; x < MAP_WIDTH; x++) {
      const objective = OBJECTIVES.find(o => o.x === x && o.y === y);
      tiles.push({
        x, y,
        terrain: TERRAIN_ROWS[y][x],
        objective: objective ? objective.name : null,
        owner: null
      });
    }
  }

  const players = [
    { id: 0, name: playerNames[0] || 'BLUE COMMAND', faction: 'blue', credits: 8, income: 3 },
    { id: 1, name: playerNames[1] || 'RED COMMAND', faction: 'red', credits: 8, income: 3 }
  ];

  const units = [
    makeUnit('u1','hq',0,0,3),
    makeUnit('u2','infantry',0,1,2),
    makeUnit('u3','tank',0,1,4),
    makeUnit('u4','artillery',0,2,3),
    makeUnit('u5','hq',1,9,4),
    makeUnit('u6','infantry',1,8,5),
    makeUnit('u7','tank',1,8,3),
    makeUnit('u8','artillery',1,7,4)
  ];

  return {
    version: 1,
    turn: 1,
    activePlayer: 0,
    phase: 'active',
    winner: null,
    winReason: null,
    players,
    map: { width: MAP_WIDTH, height: MAP_HEIGHT, tiles },
    units,
    nextUnitNumber: 9,
    log: [
      { turn: 1, player: 0, text: '작전 개시. 중앙 중계 거점을 확보하고 적 사령부를 압박하십시오.' },
      { turn: 1, player: 1, text: 'RED COMMAND 전력이 전개되었습니다.' }
    ]
  };
}

function makeUnit(id, type, owner, x, y) {
  const def = UNIT_TYPES[type];
  return { id, type, owner, x, y, hp: def.hp, maxHp: def.hp, moved: false, attacked: false };
}

export function getTile(state, x, y) {
  if (x < 0 || y < 0 || x >= state.map.width || y >= state.map.height) return null;
  return state.map.tiles[y * state.map.width + x];
}

export function getUnitAt(state, x, y) {
  return state.units.find(u => u.x === x && u.y === y) || null;
}

export function getObjectives(state) {
  return state.map.tiles.filter(t => t.objective);
}

export function countObjectives(state, player) {
  return getObjectives(state).filter(t => t.owner === player).length;
}

export function distance(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function terrainCost(terrain) {
  if (terrain === 'water') return Infinity;
  if (terrain === 'forest' || terrain === 'hill' || terrain === 'urban') return 2;
  return 1;
}

export function getReachableMoves(state, unit) {
  if (!unit || unit.type === 'hq' || unit.moved) return [];
  const budget = UNIT_TYPES[unit.type].move;
  const best = new Map();
  const open = [{ x: unit.x, y: unit.y, cost: 0 }];
  best.set(`${unit.x},${unit.y}`, 0);
  while (open.length) {
    open.sort((a,b) => a.cost - b.cost);
    const current = open.shift();
    if (current.cost !== best.get(`${current.x},${current.y}`)) continue;
    for (const [dx,dy] of DIRECTIONS) {
      const x = current.x + dx;
      const y = current.y + dy;
      const tile = getTile(state,x,y);
      if (!tile || tile.terrain === 'water') continue;
      const occupant = getUnitAt(state,x,y);
      if (occupant && occupant.id !== unit.id) continue;
      const cost = current.cost + terrainCost(tile.terrain);
      const key = `${x},${y}`;
      if (cost <= budget && (!best.has(key) || cost < best.get(key))) {
        best.set(key,cost);
        open.push({x,y,cost});
      }
    }
  }
  return [...best.entries()]
    .filter(([key,cost]) => key !== `${unit.x},${unit.y}` && cost <= budget)
    .map(([key,cost]) => {
      const [x,y] = key.split(',').map(Number);
      return {x,y,cost};
    });
}

export function getAttackableTargets(state, unit) {
  if (!unit || unit.attacked) return [];
  const range = UNIT_TYPES[unit.type].range;
  return state.units.filter(target => target.owner !== unit.owner && distance(unit,target) <= range);
}

export function getUnitDefinition(type) {
  return UNIT_TYPES[type];
}

function addLog(state, player, text) {
  state.log.push({ turn: state.turn, player, text });
  if (state.log.length > 32) state.log.shift();
}

function checkVictory(state, player, reason) {
  state.phase = 'finished';
  state.winner = player;
  state.winReason = reason;
  addLog(state, player, reason);
}

function maybeCapture(state, unit) {
  if (!['infantry','recon'].includes(unit.type)) return;
  const tile = getTile(state,unit.x,unit.y);
  if (tile?.objective && tile.owner !== unit.owner) {
    tile.owner = unit.owner;
    addLog(state, unit.owner, `${tile.objective} 점령 완료.`);
    if (countObjectives(state,unit.owner) >= 2) {
      checkVictory(state,unit.owner,'전략 거점 3곳 중 2곳을 확보했습니다. 전역 통제권을 장악했습니다.');
    }
  }
}

function startPlayerTurn(state, player) {
  state.activePlayer = player;
  const p = state.players[player];
  for (const unit of state.units) {
    if (unit.owner === player) {
      unit.moved = false;
      unit.attacked = false;
    }
  }
  const objectiveIncome = countObjectives(state,player) * 2;
  const income = p.income + objectiveIncome;
  p.credits += income;
  addLog(state,player,`${p.name} 차례 — 보급 ${income} 크레딧 수령.`);
}

export function applyGameAction(state, actor, action) {
  if (state.phase !== 'active') throw new Error('이미 종료된 작전입니다.');
  if (actor !== state.activePlayer) throw new Error('현재 플레이어의 차례가 아닙니다.');
  if (!action || typeof action.type !== 'string') throw new Error('잘못된 명령입니다.');

  if (action.type === 'move') {
    const unit = state.units.find(u => u.id === action.unitId && u.owner === actor);
    if (!unit) throw new Error('이동시킬 아군 유닛을 찾을 수 없습니다.');
    const legal = getReachableMoves(state,unit).some(p => p.x === Number(action.x) && p.y === Number(action.y));
    if (!legal) throw new Error('이 위치로 이동할 수 없습니다.');
    unit.x = Number(action.x);
    unit.y = Number(action.y);
    unit.moved = true;
    addLog(state,actor,`${UNIT_TYPES[unit.type].name} 부대 이동.`);
    maybeCapture(state,unit);
    return state;
  }

  if (action.type === 'attack') {
    const unit = state.units.find(u => u.id === action.unitId && u.owner === actor);
    const target = state.units.find(u => u.id === action.targetId && u.owner !== actor);
    if (!unit || !target) throw new Error('공격 대상 또는 아군 유닛을 찾을 수 없습니다.');
    if (unit.attacked) throw new Error('이 유닛은 이번 턴에 이미 공격했습니다.');
    if (distance(unit,target) > UNIT_TYPES[unit.type].range) throw new Error('사거리를 벗어난 대상입니다.');
    const tile = getTile(state,target.x,target.y);
    const terrainDefense = tile.terrain === 'forest' ? 12 : tile.terrain === 'hill' ? 16 : tile.terrain === 'urban' ? 18 : 0;
    let bonus = 0;
    if (unit.type === 'tank' && target.type === 'infantry') bonus = 18;
    if (unit.type === 'artillery' && ['tank','hq'].includes(target.type)) bonus = 12;
    if (unit.type === 'infantry' && target.type === 'hq') bonus = 4;
    const variance = Math.floor(Math.random() * 9);
    const damage = Math.max(14, UNIT_TYPES[unit.type].attack + bonus + variance - terrainDefense);
    target.hp = Math.max(0,target.hp-damage);
    unit.attacked = true;
    addLog(state,actor,`${UNIT_TYPES[unit.type].name} 공격 — ${UNIT_TYPES[target.type].name}에 ${damage} 피해.`);
    if (target.hp <= 0) {
      state.units = state.units.filter(u => u.id !== target.id);
      addLog(state,actor,`${UNIT_TYPES[target.type].name} 격파.`);
      if (target.type === 'hq') checkVictory(state,actor,'적 사령부를 파괴했습니다. 작전 승리!');
    }
    return state;
  }

  if (action.type === 'recruit') {
    const type = action.unitType;
    if (!['infantry','tank','artillery','recon'].includes(type)) throw new Error('지원할 수 없는 유닛입니다.');
    const def = UNIT_TYPES[type];
    const player = state.players[actor];
    if (player.credits < def.cost) throw new Error('보급 크레딧이 부족합니다.');
    const hq = state.units.find(u => u.owner === actor && u.type === 'hq');
    if (!hq) throw new Error('사령부가 없어 지원 병력을 배치할 수 없습니다.');
    const spawn = DIRECTIONS
      .map(([dx,dy]) => ({x:hq.x+dx,y:hq.y+dy}))
      .filter(p => getTile(state,p.x,p.y) && getTile(state,p.x,p.y).terrain !== 'water' && !getUnitAt(state,p.x,p.y))
      .sort((a,b) => distance(a,{x:actor===0?5:4,y:3}) - distance(b,{x:actor===0?5:4,y:3}))[0];
    if (!spawn) throw new Error('사령부 주변에 배치할 공간이 없습니다.');
    player.credits -= def.cost;
    const id = `u${state.nextUnitNumber++}`;
    const unit = makeUnit(id,type,actor,spawn.x,spawn.y);
    state.units.push(unit);
    addLog(state,actor,`${def.name} 지원 병력 배치 완료.`);
    return state;
  }

  if (action.type === 'endTurn') {
    addLog(state,actor,`${state.players[actor].name} 작전 종료.`);
    const next = actor === 0 ? 1 : 0;
    if (next === 0) state.turn += 1;
    startPlayerTurn(state,next);
    return state;
  }

  throw new Error('알 수 없는 명령입니다.');
}

export function runAiTurn(state) {
  const actor = 1;
  if (state.phase !== 'active' || state.activePlayer !== actor) return state;
  const ordered = state.units.filter(u => u.owner === actor && u.type !== 'hq').sort((a,b) => {
    const priority = {artillery:0,tank:1,infantry:2,recon:3};
    return priority[a.type]-priority[b.type];
  });
  for (const original of ordered) {
    const unit = state.units.find(u => u.id === original.id);
    if (!unit || state.phase !== 'active') continue;
    let targets = getAttackableTargets(state,unit);
    if (targets.length) {
      targets.sort((a,b) => (a.hp/UNIT_TYPES[a.type].hp) - (b.hp/UNIT_TYPES[b.type].hp));
      try { applyGameAction(state,actor,{type:'attack',unitId:unit.id,targetId:targets[0].id}); } catch {}
      continue;
    }
    if (unit.moved) continue;
    const moves = getReachableMoves(state,unit);
    if (!moves.length) continue;
    const objectives = getObjectives(state).filter(t => t.owner !== actor);
    const enemyUnits = state.units.filter(u => u.owner !== actor);
    const goals = ['infantry','recon'].includes(unit.type) && objectives.length
      ? objectives.map(t => ({x:t.x,y:t.y}))
      : enemyUnits.map(u => ({x:u.x,y:u.y}));
    const currentDist = goals.length ? Math.min(...goals.map(g => distance(unit,g))) : 99;
    moves.sort((a,b) => {
      const da = goals.length ? Math.min(...goals.map(g => distance(a,g))) : 0;
      const db = goals.length ? Math.min(...goals.map(g => distance(b,g))) : 0;
      const captureBonusA = getTile(state,a.x,a.y)?.objective && getTile(state,a.x,a.y)?.owner !== actor ? -0.75 : 0;
      const captureBonusB = getTile(state,b.x,b.y)?.objective && getTile(state,b.x,b.y)?.owner !== actor ? -0.75 : 0;
      const coverA = ['forest','hill','urban'].includes(getTile(state,a.x,a.y)?.terrain) ? -0.12 : 0;
      const coverB = ['forest','hill','urban'].includes(getTile(state,b.x,b.y)?.terrain) ? -0.12 : 0;
      return (da+captureBonusA+coverA) - (db+captureBonusB+coverB);
    });
    const destination = moves[0];
    if (destination) {
      try { applyGameAction(state,actor,{type:'move',unitId:unit.id,x:destination.x,y:destination.y}); } catch {}
    }
    const movedUnit = state.units.find(u => u.id === unit.id);
    if (movedUnit && state.phase === 'active') {
      targets = getAttackableTargets(state,movedUnit);
      if (targets.length) {
        targets.sort((a,b) => a.hp-b.hp);
        try { applyGameAction(state,actor,{type:'attack',unitId:movedUnit.id,targetId:targets[0].id}); } catch {}
      }
    }
  }
  if (state.phase === 'active' && state.activePlayer === actor) {
    try { applyGameAction(state,actor,{type:'endTurn'}); } catch {}
  }
  return state;
}
