const express = require('express');
const { MongoClient, ObjectId, GridFSBucket } = require('mongodb');
const multer = require('multer');
const AdmZip = require('adm-zip');
const crypto = require('crypto');
const { Bot, InlineKeyboard, Keyboard, webhookCallback } = require('grammy');

const app = express();
app.use(express.json({ limit: '2mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 45 * 1024 * 1024 } });
const PORT = process.env.PORT || 3000;
const adminIdValues = [process.env.ADMIN_IDS || '', process.env.ADMIN_ID || ''].join(',');
// Accept one or many numeric Telegram user IDs, separated by commas, spaces or semicolons.
const admins = new Set(adminIdValues.split(/[\s,;]+/).map(x => x.trim()).filter(x => /^\d+$/.test(x)));
let db, bucket, bot;

function verifyTelegram(initData) {
  if (process.env.DEV_AUTH === 'true' && !initData) return { id: '100000001', first_name: 'Demo', username: 'demo_user' };
  if (!initData || !process.env.BOT_TOKEN) throw new Error('Telegram authorization required');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash'); params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.BOT_TOKEN).digest();
  const calculated = crypto.createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (!hash || !crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(calculated, 'hex'))) throw new Error('Invalid Telegram signature');
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now()/1000 - authDate > 86400) throw new Error('Telegram session expired');
  return JSON.parse(params.get('user') || '{}');
}
function auth(req,res,next) {
  try {
    const raw = req.get('x-telegram-init-data') || req.body?.initData || '';
    req.user = verifyTelegram(raw);
    if (!req.user.id) throw new Error('User identity missing');
    next();
  } catch(e) { res.status(401).json({error:e.message}); }
}
function admin(req,res,next) {
  if (!admins.has(String(req.user.id))) return res.status(403).json({error:'Admin access required'});
  next();
}
function publicGame(g) {
  return { id:String(g._id), title:g.title, genre:g.genre, description:g.description, cover:g.cover || null,
    plays:g.plays || 0, createdAt:g.createdAt, updatedAt:g.updatedAt };
}
async function putFile(buffer, filename, contentType) {
  return new Promise((resolve,reject) => {
    const stream = bucket.openUploadStream(filename, { metadata:{ contentType } });
    stream.on('error',reject); stream.on('finish',()=>resolve(stream.id)); stream.end(buffer);
  });
}
async function removeGameFiles(gameId) {
  const files = await db.collection('game_files').find({'metadata.gameId':gameId}).toArray();
  for (const f of files) { try { await bucket.delete(f._id); } catch(_) {} }
}
async function savePackage(gameId, file) {
  const entries = [];
  if (file.originalname.toLowerCase().endsWith('.zip')) {
    const zip = new AdmZip(file.buffer);
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      const name = e.entryName.replace(/\\/g,'/');
      if (name.startsWith('/') || name.split('/').includes('..')) continue;
      entries.push({name, data:e.getData()});
    }
  } else {
    entries.push({name:'index.html',data:file.buffer});
  }
  if (!entries.some(e=>e.name === 'index.html')) throw new Error('ZIP ichida root/index.html topilmadi');
  for (const e of entries) {
    const type = e.name.endsWith('.html') ? 'text/html; charset=utf-8' :
      e.name.endsWith('.css') ? 'text/css' : e.name.endsWith('.js') ? 'text/javascript' :
      e.name.match(/\.(png|jpg|jpeg|webp|gif|svg)$/i) ? 'image/*' : 'application/octet-stream';
    await new Promise((resolve,reject) => {
      const s=bucket.openUploadStream(`${gameId}/${e.name}`,{metadata:{gameId,path:e.name,contentType:type}});
      s.on('error',reject); s.on('finish',resolve); s.end(e.data);
    });
  }
}
app.get('/health',(_,res)=>res.json({ok:true,service:'indecwo'}));
// Public game covers are intentionally served before API authentication so <img> can load them.
app.get('/covers/:fileId',async(req,res)=>{
  if(!ObjectId.isValid(req.params.fileId))return res.status(404).end();
  try {const f=await db.collection('uploads.files').findOne({_id:new ObjectId(req.params.fileId)});
    if(!f)return res.status(404).end();res.set('Content-Type',f.metadata?.contentType||'image/jpeg');bucket.openDownloadStream(f._id).pipe(res);
  }catch(_){res.status(404).end();}
});
app.use('/api', auth);

app.get('/api/me', async(req,res)=>{
  const id=String(req.user.id), users=db.collection('users');
  const old=await users.findOne({_id:id});
  const user={_id:id,firstName:req.user.first_name||'Player',username:req.user.username||'',language:old?.language||'uz',createdAt:old?.createdAt||new Date(),lastSeen:new Date()};
  await users.updateOne({_id:id},{$set:user}, {upsert:true});
  const sessions=await db.collection('sessions').find({userId:id}).sort({updatedAt:-1}).limit(100).toArray();
  res.json({user,admin:admins.has(id),sessions:sessions.map(s=>({gameId:s.gameId,state:s.state,updatedAt:s.updatedAt}))});
});
app.patch('/api/me',async(req,res)=>{
  const language=['uz','en','ru','zh'].includes(req.body.language)?req.body.language:'uz';
  await db.collection('users').updateOne({_id:String(req.user.id)},{$set:{language}});
  res.json({ok:true,language});
});
app.get('/api/games',async(req,res)=>{
  const q=String(req.query.q||'').slice(0,80), filter=q?{$or:[{title:{$regex:q,$options:'i'}},{genre:{$regex:q,$options:'i'}},{description:{$regex:q,$options:'i'}}]}:{};
  const games=await db.collection('games').find(filter).sort({plays:-1,createdAt:-1}).limit(100).toArray();
  res.json({games:games.map(publicGame)});
});
app.get('/api/games/:id',async(req,res)=>{
  if(!ObjectId.isValid(req.params.id)) return res.status(404).end();
  const g=await db.collection('games').findOne({_id:new ObjectId(req.params.id)});
  if(!g)return res.status(404).json({error:'Game not found'});
  res.json({game:publicGame(g)});
});
app.post('/api/games/:id/play',async(req,res)=>{
  if(!ObjectId.isValid(req.params.id))return res.status(404).end();
  const gameId=req.params.id, userId=String(req.user.id), now=new Date();
  const g=await db.collection('games').findOneAndUpdate({_id:new ObjectId(gameId)},{$inc:{plays:1},$set:{updatedAt:now}},{returnDocument:'after'});
  if(!g)return res.status(404).json({error:'Game not found'});
  await db.collection('play_events').insertOne({gameId,userId,playedAt:now});
  await db.collection('sessions').updateOne({userId,gameId},{$setOnInsert:{userId,gameId,state:{},createdAt:now},$set:{updatedAt:now}},{upsert:true});
  res.json({ok:true,plays:g.plays||1});
});
app.get('/api/games/:id/session',async(req,res)=>{
  const s=await db.collection('sessions').findOne({userId:String(req.user.id),gameId:req.params.id});
  res.json({state:s?.state||{}});
});
app.put('/api/games/:id/session',async(req,res)=>{
  const state=JSON.stringify(req.body.state||{});
  if(state.length>50000)return res.status(413).json({error:'Session data too large (50 KB max)'});
  await db.collection('sessions').updateOne({userId:String(req.user.id),gameId:req.params.id},{$set:{state:JSON.parse(state),updatedAt:new Date()}},{upsert:true});
  res.json({ok:true});
});
app.get('/games/:id/*',async(req,res)=>{
  const gameId=req.params.id, path=req.params[0]||'index.html';
  if(path.split('/').includes('..'))return res.status(400).end();
  const file=await db.collection('game_files').findOne({'metadata.gameId':gameId,'metadata.path':path});
  if(!file)return res.status(404).send('Game file not found');
  res.set('Content-Type',file.metadata.contentType||'application/octet-stream');
  res.set('Cache-Control','public, max-age=31536000, immutable');
  bucket.openDownloadStream(file._id).pipe(res);
});
app.get('/games/:id', (req,res)=>res.redirect(`/games/${req.params.id}/index.html`));

app.post('/api/admin/games',upload.fields([{name:'game',maxCount:1},{name:'cover',maxCount:1}]),auth,admin,async(req,res)=>{
  try {
    const file=req.files?.game?.[0]; if(!file) return res.status(400).json({error:'HTML yoki ZIP fayl tanlang'});
    const {title,genre,description}=req.body;
    if(!title?.trim()||!genre?.trim())return res.status(400).json({error:'Title va genre majburiy'});
    const game={title:title.trim().slice(0,80),genre:genre.trim().slice(0,40),description:(description||'').slice(0,500),
      plays:0,createdAt:new Date(),updatedAt:new Date(),cover:null};
    if(req.files.cover?.[0]) {
      const c=req.files.cover[0]; game.cover=`/covers/${await putFile(c.buffer,c.originalname,c.mimetype)}`;
    }
    const result=await db.collection('games').insertOne(game);
    try { await savePackage(String(result.insertedId),file); }
    catch(e){await db.collection('games').deleteOne({_id:result.insertedId});throw e;}
    res.json({ok:true,game:publicGame({...game,_id:result.insertedId})});
  } catch(e){res.status(400).json({error:e.message});}
});
app.delete('/api/admin/games/:id',admin,async(req,res)=>{
  if(!ObjectId.isValid(req.params.id))return res.status(404).end();
  const id=req.params.id;await db.collection('games').deleteOne({_id:new ObjectId(id)});
  await removeGameFiles(id);await db.collection('sessions').deleteMany({gameId:id});
  res.json({ok:true});
});

async function start(){
  const client=new MongoClient(process.env.MONGODB_URI);await client.connect();
  db=client.db();bucket=new GridFSBucket(db,{bucketName:'uploads'});
  await Promise.all([
    db.collection('games').createIndex({plays:-1}),
    db.collection('play_events').createIndex({playedAt:-1}),
    db.collection('sessions').createIndex({userId:1,gameId:1},{unique:true}),
    db.collection('uploads.files').createIndex({'metadata.gameId':1,'metadata.path':1},{unique:true})
  ]);
  if(process.env.BOT_TOKEN){
    bot=new Bot(process.env.BOT_TOKEN);
    bot.command('start',ctx=>ctx.reply('Indecwo — Telegram o‘yinlar platformasi', {reply_markup:new InlineKeyboard().webApp('Platformani ochish',process.env.WEBAPP_URL)}));
    bot.command('help',ctx=>ctx.reply('Indecwo platformasini ochish uchun /start buyrug‘ini yuboring.'));
    bot.catch(err=>console.error('Bot error',err));
    bot.start();
  }
  app.listen(PORT,()=>console.log(`API listening on ${PORT}`));
}
start().catch(e=>{console.error(e);process.exit(1)});
