// Полка игр: маленький сервер без зависимостей. Запуск: node server.js
const http=require('http'),fs=require('fs'),path=require('path');
const PORT=process.env.PORT||3000,PASS=process.env.ADMIN_PASSWORD||'changeme';
const ROOT=__dirname,GD=path.join(ROOT,'games'),DB=path.join(ROOT,'games.json');
fs.mkdirSync(GD,{recursive:true});if(!fs.existsSync(DB))fs.writeFileSync(DB,'[]');
const load=()=>JSON.parse(fs.readFileSync(DB,'utf8')),save=l=>fs.writeFileSync(DB,JSON.stringify(l,null,1));
const send=(res,code,b,type='application/json; charset=utf-8')=>{res.writeHead(code,{'Content-Type':type,'X-Content-Type-Options':'nosniff'});res.end(typeof b==='string'||Buffer.isBuffer(b)?b:JSON.stringify(b))};
const readBody=req=>new Promise((ok,no)=>{let s='',n=0;req.on('data',c=>{n+=c.length;if(n>3e6){no(new Error('big'));req.destroy()}else s+=c});req.on('end',()=>{try{ok(JSON.parse(s))}catch(e){no(e)}})});
const BACK='<a href="/" style="position:fixed;right:8px;bottom:8px;z-index:99999;background:#26323f;color:#e9e4d6;font:13px sans-serif;padding:6px 10px;border:1px solid #4a5a6a;border-radius:4px;text-decoration:none;opacity:.9">← Все игры</a>';
http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://x'),p=u.pathname;
  if(req.method==='GET'&&p==='/')return send(res,200,fs.readFileSync(path.join(ROOT,'index.html')),'text/html; charset=utf-8');
  if(req.method==='GET'&&p==='/api/games')return send(res,200,load());
  const m=p.match(/^\/play\/([a-z0-9]+)$/);
  if(req.method==='GET'&&m){const f=path.join(GD,m[1]+'.html');if(!fs.existsSync(f))return send(res,404,'Нет такой игры','text/plain; charset=utf-8');
   let h=fs.readFileSync(f,'utf8');h=/<body[^>]*>/i.test(h)?h.replace(/<body[^>]*>/i,x=>x+BACK):BACK+h;return send(res,200,h,'text/html; charset=utf-8')}
  if(req.method==='POST'&&p==='/api/games'){const b=await readBody(req);
   if(b.password!==PASS)return send(res,403,{error:'Неверный пароль'});
   const title=String(b.title||'').trim().slice(0,60),html=String(b.html||'');
   if(!title||!/<html|<canvas|<script|<body/i.test(html))return send(res,400,{error:'Нужны название и HTML-файл игры'});
   const slug=Date.now().toString(36)+Math.random().toString(36).slice(2,5);
   fs.writeFileSync(path.join(GD,slug+'.html'),html);
   const l=load();l.push({slug,title,kind:String(b.kind||'').slice(0,40),desc:String(b.desc||'').slice(0,300),how:String(b.how||'').slice(0,200)});save(l);
   return send(res,200,{ok:1,slug})}
  if(req.method==='POST'&&p==='/api/delete'){const b=await readBody(req);
   if(b.password!==PASS)return send(res,403,{error:'Неверный пароль'});
   const slug=String(b.slug||'');if(!/^[a-z0-9]+$/.test(slug))return send(res,400,{error:'Плохой id'});
   save(load().filter(g=>g.slug!==slug));try{fs.unlinkSync(path.join(GD,slug+'.html'))}catch(e){}
   return send(res,200,{ok:1})}
  send(res,404,'Не найдено','text/plain; charset=utf-8')
 }catch(e){send(res,400,{error:'Ошибка запроса'})}
}).listen(PORT,()=>{console.log('Полка игр: http://localhost:'+PORT);if(PASS==='changeme')console.log('ВНИМАНИЕ: поменяй пароль, задай переменную ADMIN_PASSWORD')});
