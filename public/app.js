import {
  createInitialState,
  applyGameAction,
  runAiTurn,
  getTile,
  getUnitAt,
  getReachableMoves,
  getAttackableTargets,
  countObjectives,
  getUnitDefinition,
  UNIT_TYPES
} from '/shared/rules.js';

const $ = (selector) => document.querySelector(selector);
const mainMenu = $('#mainMenu');
const gameScreen = $('#gameScreen');
const battleMap = $('#battleMap');
const lobbyModal = $('#lobbyModal');
const helpModal = $('#helpModal');
const resultModal = $('#resultModal');

let state = null;
let mode = 'single';
let room = null;
let selectedUnitId = null;
let pollTimer = null;
let aiRunning = false;
let toastTimer = null;
let resultShown = false;
let lastSnapshot = '';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve,ms)); }
function showToast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'),2300);
}
function showModal(node) { node.classList.remove('hidden'); }
function hideModal(node) { node.classList.add('hidden'); }
function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }
function localPlayer() { return mode === 'single' ? 0 : (room?.playerIndex ?? 0); }
function isMyTurn() { return !!state && state.phase === 'active' && state.activePlayer === localPlayer() && !aiRunning; }

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type':'application/json', ...(options.headers || {}) }
  });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || `서버 오류 (${response.status})`);
  return data;
}

function openGame(nextMode, nextState) {
  mode = nextMode;
  state = nextState;
  selectedUnitId = null;
  resultShown = false;
  lastSnapshot = state ? JSON.stringify(state) : '';
  hideModal(lobbyModal);
  mainMenu.classList.add('hidden');
  gameScreen.classList.remove('hidden');
  $('#footerMode').textContent = mode === 'single' ? 'SINGLE PLAYER / AI COMMAND' : 'MULTIPLAYER / LIVE COMMAND LINK';
  $('#connectionLabel').textContent = mode === 'single' ? 'LOCAL SIMULATION' : `ROOM ${room?.code || ''} / CONNECTED`;
  render();
}

function returnToMenu() {
  stopPolling();
  state = null;
  room = null;
  selectedUnitId = null;
  aiRunning = false;
  resultShown = false;
  gameScreen.classList.add('hidden');
  mainMenu.classList.remove('hidden');
  hideModal(resultModal);
  hideModal(lobbyModal);
}

function maybeShowResult() {
  if (!state || state.phase !== 'finished' || resultShown) return;
  resultShown = true;
  const won = state.winner === localPlayer();
  $('#resultSeal').textContent = won ? 'VICTORY' : 'DEFEAT';
  $('#resultSeal').classList.toggle('defeat',!won);
  $('#resultTitle').textContent = won ? '작전 승리' : '작전 패배';
  $('#resultText').textContent = `${state.players[state.winner]?.name || '지휘부'} — ${state.winReason || '전역 통제권을 확보했습니다.'}`;
  showModal(resultModal);
}

function render() {
  if (!state) return;
  const active = state.players[state.activePlayer];
  $('#turnLabel').textContent = `TURN ${String(state.turn).padStart(2,'0')}`;
  $('#phaseLabel').textContent = active?.name || 'COMMAND';
  $('#blueName').textContent = state.players[0].name;
  $('#redName').textContent = state.players[1].name;
  $('#blueCredits').textContent = state.players[0].credits;
  $('#redCredits').textContent = state.players[1].credits;
  $('#blueObjectives').textContent = countObjectives(state,0);
  $('#redObjectives').textContent = countObjectives(state,1);
  renderBoard();
  renderSelection();
  renderLog();
  renderControls();
  if (state.phase === 'active') {
    if (!isMyTurn()) {
      $('#mapHint').textContent = mode === 'single' ? 'AI 지휘관이 작전을 수행하고 있습니다.' : `${active?.name || '상대'} 지휘관의 차례입니다.`;
    } else if (selectedUnitId) {
      const unit = state.units.find(u => u.id === selectedUnitId);
      if (unit) {
        const canMove = getReachableMoves(state,unit).length > 0;
        const canAttack = getAttackableTargets(state,unit).length > 0;
        $('#mapHint').textContent = canAttack ? '사거리 안의 적 유닛을 클릭해 공격하십시오.' : canMove ? '파란색으로 표시된 칸을 클릭해 이동하십시오.' : '다른 유닛을 선택하거나 작전을 종료하십시오.';
      }
    } else {
      $('#mapHint').textContent = '아군 유닛을 선택해 이동 또는 공격하십시오.';
    }
  }
  maybeShowResult();
}

function renderBoard() {
  const selected = state.units.find(u => u.id === selectedUnitId) || null;
  const reachable = new Set(selected && selected.owner === state.activePlayer ? getReachableMoves(state,selected).map(p => `${p.x},${p.y}`) : []);
  const targets = new Set(selected && selected.owner === state.activePlayer ? getAttackableTargets(state,selected).map(u => `${u.x},${u.y}`) : []);
  let html = '';
  for (let y=0;y<state.map.height;y++) {
    for (let x=0;x<state.map.width;x++) {
      const tile = getTile(state,x,y);
      const unit = getUnitAt(state,x,y);
      const isSelected = unit && unit.id === selectedUnitId;
      const key = `${x},${y}`;
      const classes = ['tile',`terrain-${tile.terrain}`];
      if (tile.objective) classes.push('objective');
      if (tile.owner === 0) classes.push('owner-blue');
      if (tile.owner === 1) classes.push('owner-red');
      if (isSelected) classes.push('selected');
      if (reachable.has(key)) classes.push('reachable');
      if (targets.has(key)) classes.push('enemy-target');
      const coord = `${String.fromCharCode(65+x)}${y+1}`;
      const label = tile.objective ? tile.objective.replace(' RELAY','').replace(' DEPOT','') : '';
      let unitMarkup = '';
      if (unit) {
        const def = getUnitDefinition(unit.type);
        const tokenClass = unit.owner === 0 ? 'blue-unit' : 'red-unit';
        const hpPercent = Math.max(0,Math.round(unit.hp / unit.maxHp * 100));
        unitMarkup = `<div class="tile-unit"><span class="unit-token ${tokenClass} ${unit.type==='hq'?'hq-token':''}">${def.code}</span><span class="unit-health ${unit.owner===1?'red-unit-health':''}"><span style="width:${hpPercent}%"></span></span><span class="unit-hp-label">${unit.hp}</span></div>`;
      }
      html += `<button class="${classes.join(' ')}" data-x="${x}" data-y="${y}" title="${coord} · ${tile.terrain}${tile.objective?` · ${tile.objective}`:''}${unit?` · ${UNIT_TYPES[unit.type].name} ${unit.hp}HP`:''}"><span class="tile-coord">${coord}</span>${label?`<span class="tile-objective-label">${escapeHtml(label)}</span>`:''}${unitMarkup}${tile.objective?'<span class="tile-objective-mark"></span>':''}</button>`;
    }
  }
  battleMap.innerHTML = html;
}

function renderSelection() {
  const unit = state.units.find(u => u.id === selectedUnitId) || null;
  const info = $('#selectedInfo');
  const actions = $('#unitActions');
  const badge = $('#selectedBadge');
  if (!unit) {
    info.className = 'selected-info empty-selection';
    info.innerHTML = '<div class="empty-crosshair">⌖</div><b>유닛이 선택되지 않았습니다</b><p>지도에서 아군 부대를 선택하십시오.</p>';
    actions.classList.add('hidden');
    badge.textContent = 'STANDBY';
    return;
  }
  const def = getUnitDefinition(unit.type);
  const percent = Math.max(0,Math.round(unit.hp/unit.maxHp*100));
  info.className = 'selected-info';
  info.innerHTML = `<div class="unit-detail"><div class="unit-detail-icon ${unit.owner===1?'red-detail':''}">${def.code}</div><div class="unit-detail-main"><div class="unit-detail-name">${def.name}</div><span class="unit-detail-code">${unit.owner===0?'BLUE':'RED'} FORCE / ${unit.id.toUpperCase()}</span><div class="unit-hp-row"><span>STRUCTURAL INTEGRITY</span><b>${unit.hp} / ${unit.maxHp}</b></div><div class="hp-track"><span style="width:${percent}%"></span></div></div></div><div class="unit-role">${def.role} · 이동 ${def.move} · 사거리 ${def.range}</div>`;
  if (unit.owner === state.activePlayer) {
    actions.classList.remove('hidden');
    const moves = getReachableMoves(state,unit).length;
    const targets = getAttackableTargets(state,unit).length;
    $('#unitActionHint').textContent = unit.type === 'hq' ? '사령부를 방어하십시오. 적이 인접하면 직접 공격할 수 있습니다.' : '이동 가능 칸 또는 사거리 내 적을 지도에서 선택하십시오.';
    $('#moveState').textContent = `MOVE — ${unit.moved ? 'USED' : (moves ? 'READY' : 'BLOCKED')}`;
    $('#attackState').textContent = `ATTACK — ${unit.attacked ? 'USED' : (targets ? 'TARGET IN RANGE' : 'READY')}`;
    $('#moveState').classList.toggle('used',unit.moved);
    $('#attackState').classList.toggle('used',unit.attacked);
    badge.textContent = unit.moved && unit.attacked ? 'ACTIONS USED' : 'SELECTED';
  } else {
    actions.classList.add('hidden');
    badge.textContent = 'HOSTILE';
  }
}

function renderLog() {
  const log = $('#missionLog');
  log.innerHTML = state.log.slice(-9).reverse().map(entry => {
    const cls = entry.player === 0 ? 'blue-log' : entry.player === 1 ? 'red-log' : 'system-log';
    const side = entry.player === 0 ? 'BLU' : entry.player === 1 ? 'RED' : 'SYS';
    return `<div class="log-entry ${cls}"><span class="log-turn">T${String(entry.turn).padStart(2,'0')} ${side}</span><span>${escapeHtml(entry.text)}</span></div>`;
  }).join('');
}

function renderControls() {
  const turn = isMyTurn();
  const endDisabled = !turn || state.phase !== 'active';
  $('#endTurnBtn').disabled = endDisabled;
  $('#endTurnTop').disabled = endDisabled;
  $('#endTurnBtn').style.opacity = endDisabled ? '.42' : '1';
  $('#endTurnTop').style.opacity = endDisabled ? '.42' : '1';
  document.querySelectorAll('[data-recruit]').forEach(button => {
    const def = UNIT_TYPES[button.dataset.recruit];
    const noHQ = !state.units.some(u => u.owner === localPlayer() && u.type === 'hq');
    button.disabled = !turn || noHQ || state.players[localPlayer()].credits < def.cost;
  });
}

async function localAction(action) {
  if (!state || !isMyTurn()) return showToast('현재 지휘관의 차례가 아닙니다.');
  try {
    applyGameAction(state,0,action);
    if (action.type === 'move' || action.type === 'attack') selectedUnitId = action.unitId;
    if (action.type === 'recruit') selectedUnitId = null;
    render();
  } catch (error) {
    showToast(error.message);
  }
}

async function multiplayerAction(action) {
  if (!room || !state || !isMyTurn()) return showToast('현재 지휘관의 차례가 아닙니다.');
  try {
    const data = await api(`/api/rooms/${room.code}/action`,{method:'POST',body:JSON.stringify({token:room.token,action})});
    state = data.state;
    lastSnapshot = JSON.stringify(state);
    if (action.type === 'move' || action.type === 'attack') selectedUnitId = action.unitId;
    if (action.type === 'recruit') selectedUnitId = null;
    render();
  } catch (error) {
    showToast(error.message);
    await syncRoom();
  }
}

function sendAction(action) {
  if (mode === 'single') return localAction(action);
  return multiplayerAction(action);
}

async function endTurn() {
  if (!isMyTurn()) return;
  selectedUnitId = null;
  if (mode === 'multiplayer') {
    await multiplayerAction({type:'endTurn'});
    return;
  }
  try {
    applyGameAction(state,0,{type:'endTurn'});
    aiRunning = true;
    render();
    await delay(650);
    if (state.phase === 'active' && state.activePlayer === 1) runAiTurn(state);
    aiRunning = false;
    render();
    if (state.phase === 'active') showToast('아군 차례입니다. 다음 전술을 지휘하십시오.');
  } catch (error) {
    aiRunning = false;
    render();
    showToast(error.message);
  }
}

function handleMapClick(event) {
  const tileElement = event.target.closest('.tile');
  if (!tileElement || !state) return;
  const x = Number(tileElement.dataset.x);
  const y = Number(tileElement.dataset.y);
  const unit = getUnitAt(state,x,y);
  if (!isMyTurn()) return showToast(mode === 'single' ? 'AI 지휘관의 작전이 끝날 때까지 기다리십시오.' : '상대 지휘관의 차례입니다.');

  const selected = state.units.find(u => u.id === selectedUnitId) || null;
  if (unit && unit.owner === state.activePlayer) {
    selectedUnitId = unit.id;
    render();
    return;
  }
  if (unit && unit.owner !== state.activePlayer) {
    if (selected && getAttackableTargets(state,selected).some(t => t.id === unit.id)) {
      sendAction({type:'attack',unitId:selected.id,targetId:unit.id});
      return;
    }
    selectedUnitId = unit.id;
    render();
    showToast('적 유닛 정보입니다. 사거리 내 아군 유닛을 선택하십시오.');
    return;
  }
  if (selected && getReachableMoves(state,selected).some(p => p.x === x && p.y === y)) {
    sendAction({type:'move',unitId:selected.id,x,y});
    return;
  }
  if (selected) {
    showToast('이 위치는 이동 범위 밖이거나 이동할 수 없습니다.');
  } else {
    const tile = getTile(state,x,y);
    if (tile.objective) showToast(`${tile.objective} · ${tile.owner === null ? '중립 거점' : tile.owner===0?'아군 통제':'적군 통제'}`);
  }
}

function startSinglePlayer() {
  stopPolling();
  room = null;
  const next = createInitialState(['BLUE COMMAND','RED AI']);
  openGame('single',next);
}

async function createRoom() {
  const name = ($('#playerName').value || 'BLUE COMMAND').trim().slice(0,22) || 'BLUE COMMAND';
  $('#createRoomBtn').disabled = true;
  $('#lobbyMessage').textContent = '작전 방을 준비하고 있습니다...';
  $('#lobbyMessage').className = 'lobby-message';
  try {
    const data = await api('/api/rooms',{method:'POST',body:JSON.stringify({name})});
    room = {code:data.code,token:data.token,playerIndex:0};
    $('#waitingCode').textContent = data.code;
    $('#waitingRoom').classList.remove('hidden');
    $('#lobbyMessage').textContent = '방이 생성되었습니다. 상대 플레이어가 참가하면 전투가 시작됩니다.';
    $('#lobbyMessage').classList.add('success');
    stopPolling();
    pollTimer = setInterval(syncRoom,1400);
    await syncRoom();
  } catch (error) {
    $('#lobbyMessage').textContent = error.message;
  } finally {
    $('#createRoomBtn').disabled = false;
  }
}

async function joinRoom() {
  const code = ($('#roomCode').value || '').trim().toUpperCase();
  const rawName = ($('#playerName').value || '').trim();
  const name = (!rawName || rawName.toUpperCase() === 'BLUE COMMAND' ? 'RED COMMAND' : rawName).slice(0,22);
  if (!/^[A-F0-9]{6}$/.test(code)) {
    $('#lobbyMessage').textContent = '6자리 영문 A–F 또는 숫자로 된 코드를 입력하십시오.';
    return;
  }
  $('#joinRoomBtn').disabled = true;
  $('#lobbyMessage').textContent = '작전 방에 접속하고 있습니다...';
  try {
    const data = await api(`/api/rooms/${code}/join`,{method:'POST',body:JSON.stringify({name})});
    room = {code:data.code,token:data.token,playerIndex:data.playerIndex};
    stopPolling();
    openGame('multiplayer',data.state);
    pollTimer = setInterval(syncRoom,1300);
    showToast('온라인 작전에 참가했습니다.');
  } catch (error) {
    $('#lobbyMessage').textContent = error.message;
  } finally {
    $('#joinRoomBtn').disabled = false;
  }
}

async function syncRoom() {
  if (!room) return;
  try {
    const data = await api(`/api/rooms/${room.code}/state?token=${encodeURIComponent(room.token)}`);
    if (!gameScreen.classList.contains('hidden')) $('#connectionLabel').textContent = `ROOM ${room.code} / CONNECTED`;
    if (data.status === 'waiting') {
      $('#lobbyMessage').textContent = '상대 플레이어 참가를 기다리는 중입니다. 코드를 공유하십시오.';
      $('#lobbyMessage').classList.add('success');
      return;
    }
    if (data.state) {
      const snapshot = JSON.stringify(data.state);
      if (!state || gameScreen.classList.contains('hidden')) {
        openGame('multiplayer',data.state);
        pollTimer = pollTimer || setInterval(syncRoom,1300);
        showToast('상대 플레이어가 참가했습니다. 작전 개시!');
      } else if (snapshot !== lastSnapshot) {
        state = data.state;
        lastSnapshot = snapshot;
        if (selectedUnitId && !state.units.some(u => u.id === selectedUnitId)) selectedUnitId = null;
        render();
      }
    }
  } catch (error) {
    if (gameScreen.classList.contains('hidden')) {
      $('#lobbyMessage').textContent = error.message;
    } else {
      $('#connectionLabel').textContent = 'RECONNECTING...';
    }
  }
}

$('#singleBtn').addEventListener('click',startSinglePlayer);
$('#multiBtn').addEventListener('click',() => {
  $('#lobbyMessage').textContent = '';
  $('#waitingRoom').classList.add('hidden');
  showModal(lobbyModal);
});
$('#createRoomBtn').addEventListener('click',createRoom);
$('#joinRoomBtn').addEventListener('click',joinRoom);
$('#copyCodeBtn').addEventListener('click',async () => {
  try { await navigator.clipboard.writeText($('#waitingCode').textContent); showToast('방 코드를 복사했습니다.'); }
  catch { showToast(`방 코드: ${$('#waitingCode').textContent}`); }
});
$('#backToMenu').addEventListener('click',returnToMenu);
$('#resultBackBtn').addEventListener('click',returnToMenu);
$('#endTurnBtn').addEventListener('click',endTurn);
$('#endTurnTop').addEventListener('click',endTurn);
$('#helpBtn').addEventListener('click',() => showModal(helpModal));
battleMap.addEventListener('click',handleMapClick);
document.querySelectorAll('[data-recruit]').forEach(button => button.addEventListener('click',() => sendAction({type:'recruit',unitType:button.dataset.recruit})));
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click',() => hideModal(document.getElementById(button.dataset.close))));
[lobbyModal,helpModal,resultModal].forEach(modal => modal.addEventListener('click',event => { if (event.target === modal && modal !== resultModal) hideModal(modal); }));
$('#roomCode').addEventListener('input',event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,6); });
window.addEventListener('beforeunload',stopPolling);
