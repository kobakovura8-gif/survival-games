const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000, DB=process.env.DATABASE_URL;
const SECRET=process.env.SECRET||crypto.randomBytes(32).toString('hex');
const FILE=path.join(__dirname,'users.json');
let pool, users={};

async function init(){
  if(DB){
    const {Pool}=require('pg');
    pool=new Pool({connectionString:DB,...(DB.includes('render.com')&&{ssl:true})});
    pool.on('error',e=>console.error(e.message));
    await pool.query('CREATE TABLE IF NOT EXISTS users(login text PRIMARY KEY,name text NOT NULL,pass text NOT NULL)');
  }else{
    console.warn('Нет DATABASE_URL: аккаунты в users.json (на Render пропадут)');
    if(fs.existsSync(FILE))users=JSON.parse(fs.readFileSync(FILE));
  }
}
async function find(login){
  if(pool)return (await pool.query('SELECT * FROM users WHERE login=$1',[login])).rows[0];
  return Object.hasOwn(users,login)?users[login]:undefined;
}
async function add(u){
  if(pool)return (await pool.query('INSERT INTO users VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[u.login,u.name,u.pass])).rowCount>0;
  if(Object.hasOwn(users,u.login))return false;
  users[u.login]=u;fs.writeFileSync(FILE,JSON.stringify(users));return true;
}

const scrypt=(p,salt)=>new Promise((ok,no)=>crypto.scrypt(p,salt,64,(e,k)=>e?no(e):ok(k)));
const hmac=s=>crypto.createHmac('sha256',SECRET).update(s).digest('base64url');
function sign(name){
  const body=Buffer.from(JSON.stringify({name,exp:Date.now()+7*864e5})).toString('base64url');
  return body+'.'+hmac(body);
}
// Используй verify() и в онлайне, чтобы узнавать игрока по токену
function verify(token=''){
  const [body,sig]=String(token).split('.');
  if(!body||!sig)return null;
  const a=Buffer.from(sig),b=Buffer.from(hmac(body));
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;
  const d=JSON.parse(Buffer.from(body,'base64url'));
  return d.exp>Date.now()?d:null;
}

let hits=new Map();setInterval(()=>hits.clear(),60000);
function send(res,code,data){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data));}

const server=http.createServer(async(req,res)=>{
  try{
    const url=req.url.split('?')[0];
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    if(req.method==='GET'&&url==='/')return send(res,200,{ok:true});
    if(req.method==='GET'&&url==='/api/me'){
      const u=verify((req.headers.authorization||'').slice(7));
      return u?send(res,200,{name:u.name}):send(res,401,{error:'Войди заново'});
    }
    if(req.method==='POST'&&(url==='/api/register'||url==='/api/login')){
      const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').pop().trim();
      const n=(hits.get(ip)||0)+1;hits.set(ip,n);
      if(n>20)return send(res,429,{error:'Слишком много попыток, подожди минуту'});
      let raw='';
      for await(const c of req){raw+=c;if(raw.length>2000)return send(res,413,{error:'Слишком большой запрос'});}
      let d;try{d=JSON.parse(raw)||{};}catch{return send(res,400,{error:'Неверный запрос'});}
      const name=String(d.name||'').trim(),pass=String(d.pass||''),login=name.toLowerCase();
      if(!/^[a-zа-яё0-9_]{3,16}$/i.test(name))return send(res,400,{error:'Ник: 3–16 букв, цифр или _'});
      if(pass.length<6||pass.length>72)return send(res,400,{error:'Пароль: от 6 до 72 символов'});
      if(url==='/api/register'){
        const salt=crypto.randomBytes(16).toString('hex');
        const ok=await add({login,name,pass:salt+':'+(await scrypt(pass,salt)).toString('hex')});
        return ok?send(res,200,{name,token:sign(name)}):send(res,409,{error:'Такой ник уже занят'});
      }
      const u=await find(login);
      if(u){
        const [salt,hash]=u.pass.split(':');
        if(crypto.timingSafeEqual(await scrypt(pass,salt),Buffer.from(hash,'hex')))
          return send(res,200,{name:u.name,token:sign(u.name)});
      }
      return send(res,401,{error:'Неверный ник или пароль'});
    }
    send(res,404,{error:'Не найдено'});
  }catch(e){console.error(e);if(!res.headersSent)send(res,500,{error:'Ошибка сервера'});}
});
// ОНЛАЙН
const {WebSocketServer}=require('ws');
const wss=new WebSocketServer({server,path:'/ws',maxPayload:1024});
wss.on('connection',ws=>{
  ws.alive=true;ws.on('pong',()=>ws.alive=true);ws.on('error',()=>{});
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(!m||typeof m.from!=='string')return;
    ws.pid??=m.from;m.from=ws.pid;m.name=String(m.name||'Игрок').slice(0,16);
    const out=JSON.stringify(m);
    for(const c of wss.clients)if(c!==ws&&c.readyState===1&&(m.t==='pos'||c.pid===m.to))c.send(out);
  });
});
setInterval(()=>{for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;ws.ping()}},30000);

init().then(()=>server.listen(PORT,()=>console.log('Порт '+PORT))).catch(e=>{console.error(e);process.exit(1);});
