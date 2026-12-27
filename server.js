const http=require('http');
const {WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000;

const server=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});
  const online=[...wss.clients].filter(c=>c.user).length;
  res.end(JSON.stringify(req.url.startsWith('/api/online')?{online}:{ok:true}));
});
const wss=new WebSocketServer({server,path:'/ws',maxPayload:1024});

wss.on('connection',ws=>{
  ws.alive=true;ws.on('pong',()=>ws.alive=true);ws.on('error',()=>{});
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch{return}
    if(!m)return;
    if(m.t==='join'){
      const name=String(m.name||'').trim(),id=String(m.id||'');
      const deny=error=>ws.send(JSON.stringify({t:'denied',error}));
      if(!/^[a-zа-яё0-9_]{3,16}$/i.test(name))return deny('Ник: 3–16 букв, цифр или _');
      for(const c of wss.clients){
        if(c===ws||!c.user||c.user.toLowerCase()!==name.toLowerCase())continue;
        if(c.id!==id)return deny('Этот ник сейчас занят');
        c.user=null;c.terminate();
      }
      ws.user=name;ws.id=id;
      return ws.send(JSON.stringify({t:'joined',name}));
    }
    if(!ws.user||typeof m.from!=='string')return;
    ws.pid??=m.from;m.from=ws.pid;m.name=ws.user;
    const out=JSON.stringify(m);
    for(const c of wss.clients)if(c!==ws&&c.user&&c.readyState===1&&(m.t==='pos'||c.pid===m.to))c.send(out);
  });
});
setInterval(()=>{for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;ws.ping()}},30000);
server.listen(PORT,()=>console.log('Порт '+PORT));
