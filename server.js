const http=require('http'),crypto=require('crypto'),{WebSocketServer}=require('ws');
const SECRET=process.env.SECRET||crypto.randomBytes(32).toString('hex');
let db=null;const mem=new Map();
if(process.env.DATABASE_URL){const{Pool}=require('pg');db=new Pool({connectionString:process.env.DATABASE_URL});db.on('error',e=>console.error(e.message))}
else console.warn('Нет DATABASE_URL: аккаунты пропадут после перезапуска');
const sign=n=>crypto.createHmac('sha256',SECRET).update(n).digest('hex');
const token=n=>Buffer.from(n).toString('base64url')+'.'+sign(n);
function check(t){const[a,b]=String(t).split('.');const n=Buffer.from(a||'','base64url').toString();return n&&b===sign(n)?n:null}
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
const find=async k=>db?(await db.query('select name,salt,hash from users where key=$1',[k])).rows[0]:mem.get(k);
async function auth(name,pass){
 if(!/^[\p{L}\p{N}_]{3,16}$/u.test(name))return{error:'Ник: 3–16 букв или цифр'};
 if(pass.length<6||pass.length>64)return{error:'Пароль: от 6 символов'};
 const k=name.toLowerCase();let u=await find(k);
 if(!u){const salt=crypto.randomBytes(16).toString('hex');u={name,salt,hash:hash(pass,salt)};
  if(db){const r=await db.query('insert into users(key,name,salt,hash) values($1,$2,$3,$4) on conflict do nothing',[k,name,salt,u.hash]);if(!r.rowCount)return{error:'Ник занят'}}else mem.set(k,u)}
 else if(hash(pass,u.salt)!==u.hash)return{error:'Ник занят или неверный пароль'};
 return{name:u.name,token:token(u.name)}}
const players=new Map(),tries=new Map();setInterval(()=>tries.clear(),60000);
const server=http.createServer((req,res)=>{
 res.setHeader('Access-Control-Allow-Origin','*');
 const json=(c,o)=>{res.writeHead(c,{'Content-Type':'application/json'});res.end(JSON.stringify(o))};
 if(req.url==='/online')return json(200,{online:players.size});
 if(req.url==='/auth'&&req.method==='POST'){
  const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').pop().trim();
  tries.set(ip,(tries.get(ip)||0)+1);if(tries.get(ip)>10)return json(429,{error:'Подожди минуту'});
  let body='';req.on('data',d=>{body+=d;if(body.length>1000)req.destroy()});
  req.on('end',async()=>{try{const{name,pass}=JSON.parse(body);const r=await auth(String(name).trim(),String(pass));json(r.error?400:200,r)}catch(e){console.error(e.message);json(500,{error:'Ошибка сервера'})}});return}
 res.end('ok')});
const send=(p,m)=>p.ws.readyState===1&&p.ws.send(JSON.stringify(m));
const all=(m,skip)=>players.forEach(p=>p!==skip&&send(p,m));
let next=1;
new WebSocketServer({server,maxPayload:2048}).on('connection',(ws,req)=>{
 const name=check(new URL(req.url,'http://x').searchParams.get('t'));
 if(!name)return ws.close(4001,'auth');
 players.forEach(o=>{if(o.name===name)o.ws.close(4002,'twice')});
 const me={id:next++,name,hp:100,ws};
 send(me,{type:'hello',id:me.id,name,players:[...players.values()].map(({id,name,hp})=>({id,name,hp}))});
 players.set(me.id,me);all({type:'join',id:me.id,name,hp:100},me);
 ws.on('error',()=>{});
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch{return}if(!m)return;
  if(m.type==='s'&&Array.isArray(m.p))all({type:'s',id:me.id,p:m.p.slice(0,3).map(Number),y:+m.y||0,d:m.d?1:0},me);
  else if(m.type==='shot'&&Array.isArray(m.to))all({type:'shot',id:me.id,to:m.to.slice(0,3).map(Number)},me);
  else if(m.type==='spawn'){me.hp=100;send(me,{type:'hp',hp:100})}
  else if(m.type==='heal'){if(me.hp>0){me.hp=Math.min(100,me.hp+50);send(me,{type:'hp',hp:me.hp})}}
  else if(m.type==='hit'){const v=players.get(m.to);if(!v||v===me||v.hp<=0||me.hp<=0)return;
   v.hp-=Math.min(100,Math.max(0,+m.dmg||0));send(v,{type:'hp',hp:Math.max(0,v.hp)});
   if(v.hp<=0)all({type:'kill',killer:me.id,victim:v.id,k:'AK'})}
  else if(m.type==='chat'&&typeof m.text==='string')all({type:'chat',name,text:m.text.slice(0,80)},me)});
 ws.on('close',()=>{players.delete(me.id);all({type:'leave',id:me.id})})});
(async()=>{if(db)await db.query('create table if not exists users(key text primary key,name text,salt text,hash text)');
 server.listen(process.env.PORT||3000,()=>console.log('server ok'))})();
