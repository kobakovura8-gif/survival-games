const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const game = path.join(__dirname, 'index.html');
const players = new Map(); // id -> { ws, name, hp, k, meds }
let nextId = 1;

// всё для APK (PWABuilder): манифест, значки и подтверждение сайта
const icons = {
  '/icon-192.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAYFBMVEX////6+/rv8O7g4t7FycOutKqWnpGUm4+BinthbFtBTjnPQSvNQSszQSrBQCo3OyMuPSUrOiIrOiEqOiEpOiIrOSIqOSEpOCAoNx4mNh0lNRwkNBskMxojMxojMxkiMhn74HvcAAAESUlEQVR42u3aa3OcIBQGYC+oQEur25aLSP3//7KYuMnK6upuklWm75nJl2TI8AwgnANJE3kkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAF8IkDdi2384KWOd61/Cuc4avbXl54xAvRBNo9reGrXS3DgjOKNVMURZUco4r7XrVht+EsDSfCkIKSrGRWeXuyKt4bTI0+Qy0iwnJWXCOKu+HuDK5GakecHE34WOGM2KbLEhqZiQXw+oktXIqejm2na8WGlZtIcAeAJrrwZBdixba0eOAkjSstbh9KdpEg/A90VMBd2G/h8KkBTN5SxqeZZEBkgqd7n9kSQ6QMreu2NZEh8gIfr8WT+ZcAD85lWUPgqSZ3sCCDuH32Cvh8CMrXSwAgj1xwfrz0L+BOEPFhXJ9gIUvR3DOUHDdVqeV0E3nUFl3ZvzAU5KL9Gcvfj3ALz/SfU8GIS8HnvZl9P9VoebnLadYCTdF+D7yabf+oyPPW2Lycyyc/9ZdZoxtS+gscFhZ+yqbC7XcM4XuilN2+wMcMHXkr7+WdaXcysXDx79nwAwPJ3by5TIJxPLHBYQfi5HgKwn20DZy9gAagJIqXbqoFMo+AzRcSNwweImTLSu1fJwAEdnF/HV7/1KLnw231hn9OlAAKnJ7Gf0anGPq5kMCuWs/nUQwOJGNt0IAkXJuHH6AADTh0kvaeRbPnbr2Jr5w501OwHO4Qwvw3lSvfFuDMFoKLjVOwAIPUdJrnLG9GLHWk8ps5Lb5wNuZ8WXs2JDUSVnVh4JEBwZOpavJqG0OxKAurAwR9bT6O5AZZWrjdZIRu4btT0B07LQubpYM5KtVEf/HAKQUaU219c/NARfAyDMLX1PTtrfcAw1jGzbytkBkBLW3M4NVeu6mrNybjoRvSsgzUjF/2z5nPtChFP8+sLj3oTzg4CMvEdRVP5wKZ3ZvBtJ3bXhpUd65yL48FmofQ9f3Lo/STE2GFPW7pjQPBJqmjDHB2j6KgKAvrGug3zzkADDaL1YiAgB5oAAn5D5QsRC3jit/L6loUcDDNfH3M7cxZtpTfvJ+8A9gCFvZMJXUuTpsiYvyIdumZ4KeK0H8dr0rjU+/IlChGkO7Y8NeLkeG7Zs/0hl7l4qffJp9BHAW19nz7FKRgOYzyltEzWgMDJqQM51EzMgf6C0dSTAI/1/EkBxStZe26SFaJunv5nbehpVrvGG/FZxlxm9w6vFcnMNQfr3lsOriLlqxJBIP3JH/BnvRu9LvtpeD49Ghzcqeebj/FazcWavl7v3Nv81PNvtbVMLIbj/qZXzV0wyurfTUo0hJR5/AwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPyHgN+RR/Iz8kh+RB7Jt8gj+R55AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8J/4B04YFuwRBHrEAAAAASUVORK5CYII=', 'base64'),
  '/icon-512.png': Buffer.from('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', 'base64'),
};
const manifest = JSON.stringify({
  id: '/', name: 'Poppy Survival', short_name: 'Poppy', start_url: '/', scope: '/',
  display: 'fullscreen', orientation: 'landscape', background_color: '#000000', theme_color: '#000000',
  icons: [192, 512].map(n => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })),
});
const links = path.join(__dirname, 'assetlinks.json');

const server = http.createServer((req, res) => {
  if (icons[req.url]) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(icons[req.url]);
  }
  if (req.url === '/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
    return res.end(manifest);
  }
  if (req.url === '/.well-known/assetlinks.json' && fs.existsSync(links)) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return fs.createReadStream(links).pipe(res);
  }
  if (req.url === '/online') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify({ online: players.size }));
  }
  if (!fs.existsSync(game)) return res.end('{"ok":true}');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(game).pipe(res);
});

const send = (p, m) => p.ws.readyState === 1 && p.ws.send(JSON.stringify(m));
const all = (m, except) => players.forEach((p, id) => id !== except && send(p, m));
// публичный ключ из firebaseConfig
const API_KEY = 'AIzaSyA_R-m51VWKftypca_opboKXG-vwjv1Kh8';
// Google сам проверяет токен: true, если вход настоящий
async function checkGoogle(idToken) {
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
  return r.ok && Boolean((await r.json()).users?.length);
}
const cleanNick = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
const num = v => Number.isFinite(v) && Math.abs(v) < 500;
const vec = a => Array.isArray(a) && a.length === 3 && a.every(num);

new WebSocketServer({ server, maxPayload: 4096 }).on('connection', ws => {
  const id = nextId++;
  const me = { ws, name: '', hp: 100, k: 0, meds: 5, hit: 0, chat: 0, auth: 0, alive: true };
  // не вошёл за 30 секунд — отключаем
  const timer = setTimeout(() => !players.has(id) && ws.terminate(), 30000);

  const join = () => {
    send(me, { type: 'hello', id, name: me.name,
      players: [...players].map(([i, p]) => ({ id: i, name: p.name, hp: p.hp })) });
    players.set(id, me);
    all({ type: 'join', id, name: me.name, hp: 100 }, id);
  };

  ws.on('pong', () => (me.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => { clearTimeout(timer); if (players.delete(id)) all({ type: 'leave', id }); });

  ws.on('message', data => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m) return;
    const now = Date.now();
    // пока не вошёл через Google и не выбрал ник, сервер ничего другого не принимает
    if (!players.has(id)) {
      const nick = cleanNick(m.nick);
      if (m.type !== 'auth' || typeof m.token !== 'string' || nick.length < 2 || now - me.auth < 3000) return;
      me.auth = now;
      checkGoogle(m.token).then(ok => {
        if (!ok || players.has(id) || ws.readyState !== 1) return;
        me.name = nick;
        join();
      }).catch(e => console.error('Ошибка входа:', e.message));
      return;
    }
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
