require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { mongoose, User, Admin, Game, connectDB } = require('./db');
const multer = require('multer');
const crypto = require('crypto');
const { Telegraf, Markup } = require('telegraf');

const { BOT_TOKEN, MONGO_URI, SUPER_ADMIN_ID } = process.env;
const FRONTEND_URLS = (process.env.FRONTEND_URL || '').split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean);
const FRONTEND_URL = FRONTEND_URLS[0] || ''; 
const PORT = process.env.PORT || 3000;
if (!BOT_TOKEN || !MONGO_URI || !FRONTEND_URL || !SUPER_ADMIN_ID) {
  console.error('ENV yetishmayapti: BOT_TOKEN, MONGO_URI, FRONTEND_URL, SUPER_ADMIN_ID');
  process.exit(1);
}
const SUPER = Number(SUPER_ADMIN_ID);

/* ---------- Telegram auth ---------- */
function verifyInitData(initData) {
  if (!initData) return null;
  try {
    const p = new URLSearchParams(initData);
    const hash = p.get('hash');
    if (!hash || hash.length !== 64) return null;
    p.delete('hash');
    const str = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const calc = crypto.createHmac('sha256', secret).update(str).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
    if (Date.now() / 1000 - Number(p.get('auth_date')) > 7 * 86400) return null;
    return JSON.parse(p.get('user'));
  } catch { return null; }
}
const guessLang = c => (c === 'ru' ? 'ru' : c === 'uz' ? 'uz' : 'en');

async function auth(req, res, next) {
  const u = verifyInitData(req.headers['x-init-data']);
  if (!u) return res.status(401).json({ error: 'Unauthorized' });
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
  req.user = await User.findOneAndUpdate(
    { tid: u.id },
    { $set: { name, username: u.username || '', lastSeen: new Date() }, $setOnInsert: { lang: guessLang(u.language_code) } },
    { upsert: true, new: true }
  );
  req.tid = u.id;
  req.isSuper = u.id === SUPER;
  req.isAdmin = req.isSuper || !!(await Admin.exists({ tid: u.id }));
  next();
}
const adminOnly = (req, res, next) => (req.isAdmin ? next() : res.status(403).json({ error: 'Forbidden' }));
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

/* ---------- Bot ---------- */
const bot = new Telegraf(BOT_TOKEN);
const WELCOME = {
  en: '🎮 Welcome to Indecwo Hop! Tap the button and play games instantly.',
  uz: "🎮 Indecwo Hop'ga xush kelibsiz! Tugmani bosing va o'yinlarni darhol o'ynang.",
  ru: '🎮 Добро пожаловать в Indecwo Hop! Нажмите кнопку и играйте сразу.'
};
const BTN = { en: '🎮 Play', uz: "🎮 O'ynash", ru: '🎮 Играть' };
bot.start(ctx => {
  const l = guessLang(ctx.from?.language_code);
  return ctx.reply(WELCOME[l], Markup.inlineKeyboard([Markup.button.webApp(BTN[l], FRONTEND_URL)]));
});
bot.catch(err => console.error('Bot error', err.message));

/* ---------- App ---------- */
const app = express();
app.use(cors({ origin(origin, cb) { if (!origin || FRONTEND_URLS.includes(origin)) return cb(null, true); return cb(new Error('Origin not allowed')); }, methods: ['GET','POST','PUT','DELETE','OPTIONS'], allowedHeaders: ['Content-Type','x-init-data'], maxAge: 86400 }));
app.use(express.json({ limit: '1mb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 2 } });
const files = upload.fields([{ name: 'html', maxCount: 1 }, { name: 'image', maxCount: 1 }]);
const CATS = ['action', 'puzzle', 'arcade', 'race', 'strategy', 'other'];

const ser = (g, tid) => ({
  _id: g._id, title: g.title, description: g.description, category: g.category,
  plays: g.plays, likes: g.likes.length, liked: g.likes.includes(tid),
  hasImage: !!g.imageType, v: +g.updatedAt
});

app.get('/api/health', (_, res) => res.json({ ok: true }));

// Public: image + game html (iframe/img can't send headers)
app.get('/api/games/:id/image', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('image imageType');
  if (!g || !g.image) return res.sendStatus(404);
  res.set('Content-Type', g.imageType).set('Cache-Control', 'public, max-age=31536000, immutable').set('Vary', 'Accept-Encoding').send(g.image);
}));
app.get('/api/games/:id/play', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('html updatedAt');
  if (!g || !g.html) return res.sendStatus(404);
  const version = String(g.updatedAt ? +g.updatedAt : 0);
  const versioned = req.query.v === version;
  res.set('Content-Type', 'text/html; charset=utf-8').set('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'no-cache').set('ETag', `W/\"${version}\"`).send(g.html);
}));

// Authenticated
app.get('/api/me', auth, (req, res) => res.json({
  user: { tid: req.user.tid, name: req.user.name, username: req.user.username, lang: req.user.lang },
  isAdmin: req.isAdmin, isSuper: req.isSuper
}));
app.post('/api/me/lang', auth, wrap(async (req, res) => {
  const lang = ['en', 'uz', 'ru'].includes(req.body.lang) ? req.body.lang : 'en';
  await User.updateOne({ tid: req.tid }, { lang });
  res.json({ lang });
}));
app.get('/api/games', auth, wrap(async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const games = await Game.find().select('-html -image').sort({ createdAt: -1 });
  res.json({ games: games.map(g => ser(g, req.tid)) });
}));
app.post('/api/games/:id/count', auth, wrap(async (req, res) => {
  await Game.updateOne({ _id: req.params.id }, { $inc: { plays: 1 } });
  res.json({ ok: true });
}));
app.post('/api/games/:id/like', auth, wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('likes');
  if (!g) return res.status(404).json({ error: 'Not found' });
  const i = g.likes.indexOf(req.tid);
  if (i >= 0) g.likes.splice(i, 1); else g.likes.push(req.tid);
  await g.save();
  res.json({ liked: i < 0, likes: g.likes.length });
}));

/* ---------- Admin ---------- */
function readFiles(req, data, required) {
  const h = req.files?.html?.[0], im = req.files?.image?.[0];
  if (h) {
    if (!/\.html?$/i.test(h.originalname)) throw new Error('Faqat .html fayl');
    data.html = h.buffer;
  } else if (required) throw new Error('HTML fayl kerak');
  if (im) {
    if (!/^image\//.test(im.mimetype)) throw new Error('Rasm fayl kerak');
    if (im.size > 2 * 1024 * 1024) throw new Error('Rasm 2MB dan kichik bo\'lsin');
    data.image = im.buffer; data.imageType = im.mimetype;
  }
}
function fields(req) {
  const title = String(req.body.title || '').trim().slice(0, 80);
  if (!title) throw new Error('Nom kerak');
  return {
    title,
    description: String(req.body.description || '').trim().slice(0, 500),
    category: CATS.includes(req.body.category) ? req.body.category : 'other'
  };
}
app.post('/api/admin/games', auth, adminOnly, files, wrap(async (req, res) => {
  const data = fields(req); readFiles(req, data, true);
  const g = await Game.create(data);
  res.json({ ok: true, id: g._id });
}));
app.put('/api/admin/games/:id', auth, adminOnly, files, wrap(async (req, res) => {
  const data = fields(req); readFiles(req, data, false);
  await Game.updateOne({ _id: req.params.id }, { $set: data });
  res.json({ ok: true });
}));
app.delete('/api/admin/games/:id', auth, adminOnly, wrap(async (req, res) => {
  await Game.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

app.get('/api/admin/admins', auth, adminOnly, wrap(async (req, res) => {
  const list = await Admin.find().sort({ createdAt: 1 });
  const ids = [SUPER, ...list.map(a => a.tid)];
  const users = await User.find({ tid: { $in: ids } }).select('tid name username');
  const byId = Object.fromEntries(users.map(u => [u.tid, u]));
  res.json({
    admins: ids.map(tid => ({ tid, super: tid === SUPER, name: byId[tid]?.name || '', username: byId[tid]?.username || '' }))
  });
}));
app.post('/api/admin/admins', auth, adminOnly, wrap(async (req, res) => {
  const tid = Number(String(req.body.tid || '').trim());
  if (!Number.isInteger(tid) || tid <= 0) return res.status(400).json({ error: 'Noto\'g\'ri Telegram ID' });
  if (tid !== SUPER) await Admin.updateOne({ tid }, { $setOnInsert: { tid, addedBy: req.tid } }, { upsert: true });
  bot.telegram.sendMessage(tid, '🛠 Siz Indecwo Hop admini etib tayinlandingiz / You are now an admin of Indecwo Hop.').catch(() => {});
  res.json({ ok: true });
}));
app.delete('/api/admin/admins/:tid', auth, adminOnly, wrap(async (req, res) => {
  if (!req.isSuper) return res.status(403).json({ error: 'Faqat asosiy admin' });
  const tid = Number(req.params.tid);
  if (tid === SUPER) return res.status(400).json({ error: 'Asosiy adminni o\'chirib bo\'lmaydi' });
  await Admin.deleteOne({ tid });
  res.json({ ok: true });
}));

app.get('/api/admin/stats', auth, adminOnly, wrap(async (req, res) => {
  const [users, games, agg, active] = await Promise.all([
    User.countDocuments(), Game.countDocuments(),
    Game.aggregate([{ $group: { _id: null, plays: { $sum: '$plays' } } }]),
    User.countDocuments({ lastSeen: { $gte: new Date(Date.now() - 86400000) } })
  ]);
  res.json({ users, games, plays: agg[0]?.plays || 0, active24h: active });
}));

app.post('/api/admin/broadcast', auth, adminOnly, wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 3500);
  if (!text) return res.status(400).json({ error: 'Matn kerak' });
  const users = await User.find().select('tid');
  res.json({ started: true, total: users.length });
  const kb = Markup.inlineKeyboard([Markup.button.webApp('🎮 Indecwo Hop', FRONTEND_URL)]);
  for (const u of users) {
    await bot.telegram.sendMessage(u.tid, text, kb).catch(() => {});
    await new Promise(r => setTimeout(r, 60));
  }
}));

/* ---------- Errors ---------- */
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.message === 'Unauthorized' ? 401 : 400).json({ error: err.message || 'Error' });
});

/* ---------- Start ---------- */
(async () => {
  await connectDB(MONGO_URI);
  const secret = crypto.createHash('sha256').update(BOT_TOKEN).digest('hex').slice(0, 32);
  const hookPath = `/webhook/${secret}`;
  app.post(hookPath, bot.webhookCallback(hookPath));
  app.listen(PORT, async () => {
    console.log('Server on', PORT);
    const base = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL;
    if (base) {
      try {
        await bot.telegram.setWebhook(base + hookPath);
        await bot.telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: '🎮 Play', web_app: { url: FRONTEND_URL } } });
        console.log('Webhook set');
      } catch (e) { console.error('Webhook error', e.message); }
    } else {
      console.log('RENDER_EXTERNAL_URL yo\'q — long polling');
      bot.launch();
    }
  });
})();
