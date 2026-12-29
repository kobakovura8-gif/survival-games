const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const game = path.join(__dirname, 'index.html');
const players = new Map(); // id -> { ws, name, hp, k, meds }
let nextId = 1;

const server = http.createServer((req, res) => {
  if (req.url === '/online') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ online: players.size }));
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(game).pipe(res);
});

const send = (p, m) => p.ws.readyState === 1 && p.ws.send(JSON.stringify(m));
const all = (m, except) => players.forEach((p, id) => id !== except && send(p, m));
const num = v => Number.isFinite(v) && Math.abs(v) < 500;
const vec = a => Array.isArray(a) && a.length === 3 && a.every(num);

new WebSocketServer({ server, maxPayload: 1024 }).on('connection', ws => {
  const id = nextId++;
  const me = { ws, name: 'Игрок' + id, hp: 100, k: 0, meds: 5, hit: 0, chat: 0, alive: true };
  send(me, { type: 'hello', id, name: me.name,
    players: [...players].map(([i, p]) => ({ id: i, name: p.name, hp: p.hp })) });
  players.set(id, me);
  all({ type: 'join', id, name: me.name, hp: 100 }, id);

  ws.on('pong', () => (me.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => { players.delete(id); all({ type: 'leave', id }); });

  ws.on('message', data => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m) return;
    const now = Date.now();
    if (m.type === 's' && me.hp > 0 && vec(m.p) && num(m.y)) {
      all({ type: 's', id, p: m.p, y: m.y, d: m.d ? 1 : 0 }, id);
    } else if (m.type === 'shot' && me.hp > 0 && vec(m.to)) {
      all({ type: 'shot', id, to: m.to }, id);
    } else if (m.type === 'hit') {
      const v = players.get(m.to);
      if (!v || v === me || me.hp <= 0 || v.hp <= 0) return;
      if (![100, 28, 20].includes(m.dmg) || now - me.hit < 100) return;
      me.hit = now;
      v.hp -= m.dmg * 0.75; // хазмат
      send(v, { type: 'hp', hp: Math.max(0, v.hp) });
      if (v.hp > 0) return;
      me.k++;
      all({ type: 'kill', killer: id, victim: m.to, k: me.k });
      if (me.k >= 20) {
        all({ type: 'win', name: me.name });
        players.forEach(p => (p.k = 0));
      }
    } else if (m.type === 'spawn') {
      me.hp = 100; me.meds = 5;
      send(me, { type: 'hp', hp: 100 });
    } else if (m.type === 'heal' && me.hp > 0 && me.meds > 0) {
      me.meds--;
      me.hp = Math.min(100, me.hp + 40);
      send(me, { type: 'hp', hp: me.hp });
    } else if (m.type === 'chat' && typeof m.text === 'string' && now - me.chat > 700) {
      me.chat = now;
      all({ type: 'chat', name: me.name, text: m.text.slice(0, 80) }, id);
    }
  });
});

// убираем тех, кто отвалился без закрытия соединения
setInterval(() => players.forEach(p => {
  if (!p.alive) return p.ws.terminate();
  p.alive = false;
  p.ws.ping();
}), 15000);

server.listen(process.env.PORT || 8080, () => console.log('Сервер запущен'));
