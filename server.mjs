import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInitialState, applyGameAction } from './shared/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname,'public');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const rooms = new Map();

const MIME = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.ico':'image/x-icon', '.json':'application/json; charset=utf-8'
};

function json(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 64 * 1024) throw new Error('요청 데이터가 너무 큽니다.');
  }
  if (!body) return {};
  return JSON.parse(body);
}

function makeCode() {
  let code;
  do { code = randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
  return code;
}

function roomFor(code) {
  return rooms.get(String(code || '').toUpperCase());
}

function playerFor(room, token) {
  return room.players.findIndex(p => p && p.token === token);
}

async function handleApi(req,res,url) {
  if (url.pathname === '/api/health' && req.method === 'GET') {
    return json(res,200,{ok:true,name:'IRON FRONT: DOMINION',rooms:rooms.size});
  }

  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    const body = await readBody(req);
    const code = makeCode();
    const token = randomUUID();
    const hostName = String(body.name || 'BLUE COMMAND').trim().slice(0,22) || 'BLUE COMMAND';
    const room = {
      code,
      players:[{name:hostName,token},null],
      state:null,
      createdAt:Date.now(),
      lastActivity:Date.now()
    };
    rooms.set(code,room);
    return json(res,201,{code,token,playerIndex:0,status:'waiting',message:'상대 플레이어를 기다리는 중입니다.'});
  }

  const joinMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/join$/i);
  if (joinMatch && req.method === 'POST') {
    const room = roomFor(joinMatch[1]);
    if (!room) return json(res,404,{error:'방 코드를 찾을 수 없습니다.'});
    if (room.players[1]) return json(res,409,{error:'이미 두 명이 참가한 방입니다.'});
    const body = await readBody(req);
    const name = String(body.name || 'RED COMMAND').trim().slice(0,22) || 'RED COMMAND';
    const token = randomUUID();
    room.players[1] = {name,token};
    room.state = createInitialState([room.players[0].name,name]);
    room.lastActivity = Date.now();
    return json(res,200,{code:room.code,token,playerIndex:1,status:'active',state:room.state});
  }

  const stateMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/state$/i);
  if (stateMatch && req.method === 'GET') {
    const room = roomFor(stateMatch[1]);
    if (!room) return json(res,404,{error:'방이 종료되었거나 코드를 찾을 수 없습니다.'});
    const token = url.searchParams.get('token');
    const playerIndex = playerFor(room,token);
    if (playerIndex < 0) return json(res,403,{error:'이 방에 접근할 권한이 없습니다.'});
    room.lastActivity = Date.now();
    return json(res,200,{
      code:room.code,
      playerIndex,
      players:room.players.map(p => p ? {name:p.name} : null),
      status:room.state ? 'active' : 'waiting',
      state:room.state
    });
  }

  const actionMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]+)\/action$/i);
  if (actionMatch && req.method === 'POST') {
    const room = roomFor(actionMatch[1]);
    if (!room) return json(res,404,{error:'방을 찾을 수 없습니다.'});
    const body = await readBody(req);
    const playerIndex = playerFor(room,body.token);
    if (playerIndex < 0) return json(res,403,{error:'이 방에 접근할 권한이 없습니다.'});
    if (!room.state) return json(res,409,{error:'상대 플레이어가 참가할 때까지 기다려 주세요.'});
    try {
      applyGameAction(room.state,playerIndex,body.action);
      room.lastActivity = Date.now();
      return json(res,200,{state:room.state,playerIndex});
    } catch (error) {
      return json(res,400,{error:error.message || '명령을 처리하지 못했습니다.',state:room.state});
    }
  }

  return json(res,404,{error:'API 경로를 찾을 수 없습니다.'});
}

async function handleStatic(req,res,url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const isShared = pathname.startsWith('/shared/');
  const baseDir = isShared ? path.join(__dirname,'shared') : PUBLIC_DIR;
  const relativePath = isShared ? pathname.slice('/shared'.length) : pathname;
  const resolved = path.resolve(baseDir,`.${relativePath}`);
  if (!resolved.startsWith(baseDir + path.sep)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  try {
    const file = await readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200,{'Content-Type':MIME[ext] || 'application/octet-stream','Cache-Control':'no-cache'});
    res.end(file);
  } catch {
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});
    res.end('Not found');
  }
}

const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req,res,url);
    else if (['GET','HEAD'].includes(req.method)) await handleStatic(req,res,url);
    else json(res,405,{error:'허용되지 않은 요청 방식입니다.'});
  } catch (error) {
    json(res,400,{error:error.message || '요청 처리 중 오류가 발생했습니다.'});
  }
});

server.listen(PORT,HOST,() => {
  console.log('');
  console.log('  IRON FRONT: DOMINION');
  console.log(`  Game server: http://localhost:${PORT}`);
  console.log('  LAN multiplayer: use this computer\'s local IP + port 4173');
  console.log('  Press Ctrl+C to stop.');
  console.log('');
});

// Release abandoned waiting rooms after 12 hours; active games remain until server restart.
setInterval(() => {
  const cutoff = Date.now() - 12 * 60 * 60 * 1000;
  for (const [code,room] of rooms) {
    if (!room.state && room.lastActivity < cutoff) rooms.delete(code);
  }
},60 * 60 * 1000).unref();
