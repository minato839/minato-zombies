// Servidor do Minato Zombies 3D: serve o jogo (jogo.html) e gerencia salas por WebSocket.
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const SIZE = { '1v1': 1, '2v2': 2, '4v4': 4, '5v5': 5 };
const CHARS = ['minato', 'nyra', 'naxa', 'volt', 'titan'];
const rooms = {};
let nid = 1;

const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'jogo.html'), (e, d) => {
    if (e) { res.writeHead(404); return res.end('jogo.html nao encontrado'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(d);
  });
});
const wss = new WebSocketServer({ server });

const mkCode = () => { let c; do c = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''); while (rooms[c]); return c; };
const out = (p, o) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(o)); };
const bcast = (r, o, except) => r.players.forEach(p => p !== except && out(p, o));
const view = r => ({ t: 'room', code: r.code, host: r.host, cfg: r.cfg, players: r.players.map(p => ({ id: p.id, name: p.name, char: p.char, team: p.team })) });
const count = (r, t) => r.players.filter(p => p.team === t).length;
const clean = s => String(s || 'Jogador').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 14) || 'Jogador';

wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  const me = { id: nid++, name: 'Jogador', char: 'minato', team: 0, ws };
  let room = null;
  const err = msg => out(me, { t: 'err', msg });
  out(me, { t: 'hello', id: me.id });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create' && !room) {
      me.name = clean(m.name);
      room = { code: mkCode(), host: me.id, cfg: { mode: '1v1', time: 120, wins: 3, map: 'vila', bots: true }, players: [me] };
      rooms[room.code] = room;
      out(me, view(room));
    } else if (m.t === 'join' && !room) {
      const r = rooms[String(m.code || '').toUpperCase()];
      if (!r) return err('Sala não encontrada.');
      const size = SIZE[r.cfg.mode] || 1, c0 = count(r, 0), c1 = count(r, 1);
      if (c0 >= size && c1 >= size) return err('Sala cheia.');
      me.name = clean(m.name);
      me.team = c0 >= size ? 1 : c1 >= size ? 0 : (c0 <= c1 ? 0 : 1);
      room = r; r.players.push(me);
      bcast(r, view(r));
    } else if (!room) return;
    else if (m.t === 'cfg' && me.id === room.host && m.cfg) {
      const c = m.cfg;
      if (SIZE[c.mode]) room.cfg.mode = c.mode;
      if ([75, 120, 180, 300].includes(c.time)) room.cfg.time = c.time;
      if ([3, 5, 7, 10].includes(c.wins)) room.cfg.wins = c.wins;
      if (typeof c.map === 'string' && c.map.length < 20) room.cfg.map = c.map;
      room.cfg.bots = !!c.bots;
      bcast(room, view(room));
    } else if (m.t === 'pick') {
      if (CHARS.includes(m.char)) me.char = m.char;
      if ((m.team === 0 || m.team === 1) && count(room, m.team) < (SIZE[room.cfg.mode] || 1)) me.team = m.team;
      bcast(room, view(room));
    } else if (m.t === 'start' && me.id === room.host) {
      bcast(room, { ...view(room), t: 'start' });
    } else if (m.t === 'g') {
      bcast(room, { t: 'g', from: me.id, d: String(m.d).slice(0, 2000) }, me);
    }
  });

  ws.on('close', () => {
    if (!room) return;
    room.players = room.players.filter(p => p !== me);
    if (!room.players.length) return void delete rooms[room.code];
    if (room.host === me.id) room.host = room.players[0].id;
    bcast(room, { t: 'left', id: me.id });
    bcast(room, view(room));
  });
});

setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 25000);
server.listen(PORT, () => console.log('Servidor rodando na porta ' + PORT));
