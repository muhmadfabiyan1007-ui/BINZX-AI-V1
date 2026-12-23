
import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { initStore, getDb, save, id } from './store.js';
import { ensureAdmin, createSession, findSession, deleteSession, verifyPassword } from './auth.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);
const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
initStore();
await ensureAdmin();
fs.mkdirSync(path.resolve('uploads'), { recursive:true });

app.use(helmet({ crossOriginResourcePolicy:{ policy:'cross-origin' } }));
app.use(cors({ origin, credentials:true }));
app.use(express.json({ limit:'2mb' }));
app.use(rateLimit({ windowMs:60_000, limit:120, standardHeaders:true, legacyHeaders:false }));

const cookieName = 'binzx_session';
function cookieOptions() { return { httpOnly:true, sameSite:'lax', secure:process.env.NODE_ENV==='production', path:'/', maxAge:14*24*60*60*1000 }; }
function auth(req,res,next) {
  const token = req.cookies?.[cookieName] || req.headers.authorization?.replace(/^Bearer /,'');
  req.user = findSession(token);
  req.token = token;
  next();
}
app.use((req,res,next)=>{ const raw=req.headers.cookie||''; const match=raw.match(/(?:^|;\s*)binzx_session=([^;]+)/); req.cookies={...(req.cookies||{}),[cookieName]:match?decodeURIComponent(match[1]):undefined}; next(); });
function requireUser(req,res,next){ if(!req.user)return res.status(401).json({error:'Silakan login terlebih dahulu.'}); next(); }
function requireAdmin(req,res,next){ if(!req.user || req.user.role!=='admin')return res.status(403).json({error:'Akses admin diperlukan.'}); next(); }
function safeUser(u){ return {id:u.id,username:u.username,role:u.role,active:u.active,expiresAt:u.expiresAt||null}; }

app.get('/api/health',(req,res)=>res.json({ok:true,service:'BINZX AI API'}));
app.get('/api/me',auth,(req,res)=>res.json({user:req.user?safeUser(req.user):null}));

app.post('/api/auth/login',auth,async(req,res)=>{
  const {username,password}=req.body||{};
  if(typeof username!=='string'||typeof password!=='string'||username.length>80||password.length>200)return res.status(400).json({error:'Username dan password wajib diisi.'});
  const db=getDb(); const u=db.users.find(x=>x.username.toLowerCase()===username.trim().toLowerCase()&&x.active);
  if(!u || !(await verifyPassword(u,password)))return res.status(401).json({error:'Username atau password salah.'});
  if(u.expiresAt && u.expiresAt<Date.now())return res.status(403).json({error:'Masa akses akun sudah berakhir.'});
  const token=await createSession(u); res.cookie(cookieName,token,cookieOptions()); res.json({user:safeUser(u)});
});
app.post('/api/auth/logout',auth,(req,res)=>{if(req.token)deleteSession(req.token);res.clearCookie(cookieName,{path:'/'});res.json({ok:true});});

app.post('/api/auth/admin-command',auth,async(req,res)=>{
  const {username,password}=req.body||{};
  const db=getDb(); const u=db.users.find(x=>x.role==='admin'&&x.username.toLowerCase()===String(username||'').toLowerCase()&&x.active);
  if(!u || !(await verifyPassword(u,String(password||''))))return res.status(401).json({error:'Perintah admin tidak valid.'});
  const token=await createSession(u);res.cookie(cookieName,token,cookieOptions());res.json({user:safeUser(u)});
});

app.post('/api/chat',auth,async(req,res)=>{
  const {message,modelId,chatId}=req.body||{};
  if(typeof message!=='string'||!message.trim())return res.status(400).json({error:'Pesan tidak boleh kosong.'});
  const db=getDb(); const model=db.models.find(m=>m.id===modelId&&m.active);
  if(!model)return res.status(400).json({error:'Model tidak tersedia. Minta admin mengaktifkan model.'});
  if(model.access==='full' && (!req.user || !['user','admin'].includes(req.user.role)))return res.status(403).json({error:'Model ini hanya untuk Full Access.'});
  const windowMs=(Number(db.settings.resetHours)||5)*60*60*1000;
  if(!req.user || req.user.role==='guest'){
    const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'guest').toString().split(',')[0];
    let record=db.usage.find(x=>x.ip===ip && Date.now()-x.startedAt<windowMs);
    if(!record){record={ip,startedAt:Date.now(),count:0};db.usage=db.usage.filter(x=>x.ip!==ip);db.usage.push(record);}
    if(record.count >= Number(db.settings.freeQuota||8))return res.status(429).json({error:'Limit gratis habis. Coba lagi setelah reset 5 jam.',resetAt:record.startedAt+windowMs});
    record.count++;
  }
  const base=(process.env.NEXA_BASE_URL||'https://api.nexadev.my.id').replace(/\/$/,'');
  const endpoint=String(model.endpoint||'').startsWith('/')?model.endpoint:`/${model.endpoint}`;
  const key=process.env.NEXA_API_KEY;
  if(!key)return res.status(503).json({error:'NEXA_API_KEY belum diatur di file .env.'});
  const url=new URL(base+endpoint);
  url.searchParams.set('key',key);url.searchParams.set('text',message.trim());
  try{
    const response=await fetch(url,{method:'GET',signal:AbortSignal.timeout(60_000)});
    const data=await response.json();
    if(!response.ok || data.status===false)throw new Error(data.result||data.message||`Nexa API HTTP ${response.status}`);
    const answer=String(data.content??data.result??data.response??data.answer??'');
    if(!answer)throw new Error('Respons Nexa tidak memiliki field content/result yang dikenali.');
    let chat=db.chats.find(c=>c.id===chatId && c.userId===(req.user?.id||'guest'));
    if(!chat){chat={id:id(),userId:req.user?.id||'guest',title:message.trim().slice(0,64),createdAt:Date.now(),updatedAt:Date.now()};db.chats.unshift(chat);}
    db.messages.push({id:id(),chatId:chat.id,role:'user',content:message.trim(),createdAt:Date.now()});
    db.messages.push({id:id(),chatId:chat.id,role:'assistant',content:answer,createdAt:Date.now()});
    chat.updatedAt=Date.now();save();
    res.json({answer,chatId:chat.id,model:model.name});
  }catch(e){res.status(502).json({error:`Gagal menghubungi Nexa: ${e.message}`});}
});

app.get('/api/chats',auth,requireUser,(req,res)=>{
  const db=getDb();const chats=db.chats.filter(c=>c.userId===req.user.id).sort((a,b)=>b.updatedAt-a.updatedAt);
  res.json(chats.map(c=>({...c,messages:db.messages.filter(m=>m.chatId===c.id)})));
});
app.patch('/api/chats/:id',auth,requireUser,(req,res)=>{
  const db=getDb();const c=db.chats.find(x=>x.id===req.params.id&&x.userId===req.user.id);
  if(!c)return res.status(404).json({error:'Chat tidak ditemukan.'});
  c.title=String(req.body.title||'Percakapan').slice(0,100);save();res.json(c);
});
app.delete('/api/chats/:id',auth,requireUser,(req,res)=>{
  const db=getDb();db.chats=db.chats.filter(x=>!(x.id===req.params.id&&x.userId===req.user.id));db.messages=db.messages.filter(m=>m.chatId!==req.params.id);save();res.json({ok:true});
});

const upload=multer({dest:path.resolve('uploads'),limits:{fileSize:10*1024*1024,files:5}});
app.post('/api/upload',auth,upload.array('files',5),(req,res)=>res.json({files:(req.files||[]).map(f=>({name:f.originalname,size:f.size,mime:f.mimetype}))}));

app.get('/api/models',(req,res)=>{const db=getDb();const full=!!req.user;res.json(db.models.filter(m=>m.active&&(m.access==='free'||full)).map(({id,name,description,provider,access})=>({id,name,description,provider,access})));});
app.get('/api/tools',(req,res)=>res.json(getDb().tools.filter(t=>t.active)));

app.get('/api/admin/overview',auth,requireAdmin,(req,res)=>{
 const db=getDb();res.json({users:db.users.filter(u=>u.role==='user').length,models:db.models.length,tools:db.tools.length,chats:db.chats.length,usage:db.usage.reduce((n,x)=>n+x.count,0)});
});
app.get('/api/admin/users',auth,requireAdmin,(req,res)=>res.json(getDb().users.map(safeUser)));
app.post('/api/admin/users',auth,requireAdmin,async(req,res)=>{
 const {username,password,expiresAt}=req.body||{};const db=getDb();
 if(!username||!password||String(username).length<3||String(password).length<8)return res.status(400).json({error:'Username minimal 3 karakter dan password minimal 8 karakter.'});
 if(db.users.some(u=>u.username.toLowerCase()===String(username).toLowerCase()))return res.status(409).json({error:'Username sudah digunakan.'});
 const user={id:id(),username:String(username).trim(),passwordHash:await bcrypt.hash(String(password),12),role:'user',active:true,createdAt:Date.now(),expiresAt:expiresAt?Date.parse(expiresAt):null};db.users.push(user);save();res.json(safeUser(user));
});
app.patch('/api/admin/users/:id',auth,requireAdmin,async(req,res)=>{
 const db=getDb(),u=db.users.find(x=>x.id===req.params.id);if(!u||u.role==='admin')return res.status(404).json({error:'Akun tidak ditemukan.'});
 if(typeof req.body.active==='boolean')u.active=req.body.active;
 if(req.body.password){if(String(req.body.password).length<8)return res.status(400).json({error:'Password minimal 8 karakter.'});u.passwordHash=await bcrypt.hash(String(req.body.password),12);}
 save();res.json(safeUser(u));
});
app.delete('/api/admin/users/:id',auth,requireAdmin,(req,res)=>{const db=getDb(),u=db.users.find(x=>x.id===req.params.id);if(!u||u.role==='admin')return res.status(404).json({error:'Akun tidak ditemukan.'});db.users=db.users.filter(x=>x.id!==u.id);db.sessions=db.sessions.filter(s=>s.userId!==u.id);save();res.json({ok:true});});

app.get('/api/admin/models',auth,requireAdmin,(req,res)=>res.json(getDb().models));
app.post('/api/admin/models',auth,requireAdmin,(req,res)=>{
 const {name,endpoint,description='',provider='Nexa',access='free'}=req.body||{};if(!name||!endpoint||!String(endpoint).startsWith('/'))return res.status(400).json({error:'Nama dan endpoint path (diawali /) wajib diisi.'});
 const db=getDb();const m={id:id(),name:String(name),endpoint:String(endpoint),description:String(description),provider:String(provider),access:access==='full'?'full':'free',active:true,createdAt:Date.now()};db.models.push(m);save();res.json(m);
});
app.patch('/api/admin/models/:id',auth,requireAdmin,(req,res)=>{
 const db=getDb(),m=db.models.find(x=>x.id===req.params.id);if(!m)return res.status(404).json({error:'Model tidak ditemukan.'});
 for(const k of ['name','endpoint','description','provider'])if(typeof req.body[k]==='string')m[k]=req.body[k];
 if(req.body.access)m.access=req.body.access==='full'?'full':'free';if(typeof req.body.active==='boolean')m.active=req.body.active;save();res.json(m);
});
app.delete('/api/admin/models/:id',auth,requireAdmin,(req,res)=>{const db=getDb();db.models=db.models.filter(m=>m.id!==req.params.id);save();res.json({ok:true});});

app.get('/api/admin/tools',auth,requireAdmin,(req,res)=>res.json(getDb().tools));
app.post('/api/admin/tools',auth,requireAdmin,(req,res)=>{const {name,description='',route='',access='free'}=req.body||{};if(!name)return res.status(400).json({error:'Nama tools wajib diisi.'});const db=getDb();const t={id:id(),name,description,route,access,active:true};db.tools.push(t);save();res.json(t);});
app.patch('/api/admin/tools/:id',auth,requireAdmin,(req,res)=>{const db=getDb(),t=db.tools.find(x=>x.id===req.params.id);if(!t)return res.status(404).json({error:'Tools tidak ditemukan.'});for(const k of ['name','description','route','access'])if(req.body[k]!==undefined)t[k]=req.body[k];if(typeof req.body.active==='boolean')t.active=req.body.active;save();res.json(t);});
app.delete('/api/admin/tools/:id',auth,requireAdmin,(req,res)=>{const db=getDb();db.tools=db.tools.filter(t=>t.id!==req.params.id);save();res.json({ok:true});});

app.get('/api/admin/settings',auth,requireAdmin,(req,res)=>res.json(getDb().settings));
app.patch('/api/admin/settings',auth,requireAdmin,(req,res)=>{const db=getDb();if(Number.isInteger(req.body.freeQuota)&&req.body.freeQuota>0)db.settings.freeQuota=req.body.freeQuota;if(Number.isInteger(req.body.resetHours)&&req.body.resetHours>0)db.settings.resetHours=req.body.resetHours;if(typeof req.body.whatsapp==='string')db.settings.whatsapp=req.body.whatsapp;save();res.json(db.settings);});

if(process.env.NODE_ENV==='production'){app.use(express.static(path.resolve('dist')));app.get('*',(req,res)=>res.sendFile(path.resolve('dist/index.html')));}
app.listen(PORT,()=>console.log(`BINZX AI API berjalan di http://localhost:${PORT}`));
