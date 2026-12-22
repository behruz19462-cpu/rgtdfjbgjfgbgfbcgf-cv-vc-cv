const router = require('express').Router();
const multer = require('multer');
const crypto = require('crypto');
const cfg = require('./config');
const { User, Admin, Game, dropGamesCache } = require('./db');
const { auth, adminOnly, wrap, dropAdminCache } = require('./auth');
const { putObj, delObj, EXT } = require('./r2');
const bot = require('./bot');
const { Markup } = require('telegraf');

router.use(auth, adminOnly);

const CATS = ['action', 'puzzle', 'arcade', 'race', 'strategy', 'other'];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 2 } });
const files = upload.fields([{ name: 'html', maxCount: 1 }, { name: 'image', maxCount: 1 }]);

function fields(req) {
  const title = String(req.body.title || '').trim().slice(0, 80);
  if (!title) throw new Error('Nom kerak');
  return {
    title,
    description: String(req.body.description || '').trim().slice(0, 500),
    category: CATS.includes(req.body.category) ? req.body.category : 'other'
  };
}

// Fayllarni R2 ga yuklaydi va kalitlarni data ichiga yozadi
async function storeFiles(req, data, required) {
  const h = req.files && req.files.html && req.files.html[0];
  const im = req.files && req.files.image && req.files.image[0];
  const base = `${crypto.randomBytes(6).toString('hex')}-${Date.now()}`;
  if (h) {
    if (!/\.html?$/i.test(h.originalname)) throw new Error('Faqat .html fayl');
    data.htmlKey = `games/${base}.html`;
    await putObj(data.htmlKey, h.buffer, 'text/html; charset=utf-8');
  } else if (required) throw new Error('HTML fayl kerak');
  if (im) {
    if (!/^image\//.test(im.mimetype)) throw new Error('Rasm fayl kerak');
    if (im.size > 2 * 1024 * 1024) throw new Error("Rasm 2MB dan kichik bo'lsin");
    data.imageKey = `img/${base}.${EXT[im.mimetype] || 'img'}`;
    await putObj(data.imageKey, im.buffer, im.mimetype);
  }
}

/* ----- O'yinlar ----- */
router.post('/games', files, wrap(async (req, res) => {
  const data = fields(req);
  await storeFiles(req, data, true);
  const g = await Game.create(data);
  dropGamesCache();
  res.json({ ok: true, id: g._id });
}));

router.put('/games/:id', files, wrap(async (req, res) => {
  const old = await Game.findById(req.params.id).select('htmlKey imageKey');
  if (!old) return res.status(404).json({ error: 'Not found' });
  const data = fields(req);
  await storeFiles(req, data, false);
  await Game.updateOne({ _id: old._id }, { $set: data });
  if (data.htmlKey) await delObj(old.htmlKey);
  if (data.imageKey) await delObj(old.imageKey);
  dropGamesCache();
  res.json({ ok: true });
}));

router.delete('/games/:id', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('htmlKey imageKey');
  if (g) { await delObj(g.htmlKey); await delObj(g.imageKey); await Game.deleteOne({ _id: g._id }); }
  dropGamesCache();
  res.json({ ok: true });
}));

/* ----- Adminlar ----- */
router.get('/admins', wrap(async (req, res) => {
  const list = await Admin.find().sort({ createdAt: 1 });
  const ids = [cfg.SUPER, ...list.map(a => a.tid)];
  const users = await User.find({ tid: { $in: ids } }).select('tid name username');
  const byId = Object.fromEntries(users.map(u => [u.tid, u]));
  res.json({
    admins: ids.map(tid => ({
      tid, super: tid === cfg.SUPER,
      name: (byId[tid] && byId[tid].name) || '', username: (byId[tid] && byId[tid].username) || ''
    }))
  });
}));

router.post('/admins', wrap(async (req, res) => {
  const tid = Number(String(req.body.tid || '').trim());
  if (!Number.isInteger(tid) || tid <= 0) return res.status(400).json({ error: "Noto'g'ri Telegram ID" });
  if (tid !== cfg.SUPER) await Admin.updateOne({ tid }, { $setOnInsert: { tid, addedBy: req.tid } }, { upsert: true });
  dropAdminCache();
  bot.telegram.sendMessage(tid, '🛠 Siz Indecwo Hop admini etib tayinlandingiz / You are now an admin of Indecwo Hop.').catch(() => {});
  res.json({ ok: true });
}));

router.delete('/admins/:tid', wrap(async (req, res) => {
  if (!req.isSuper) return res.status(403).json({ error: 'Faqat asosiy admin' });
  const tid = Number(req.params.tid);
  if (tid === cfg.SUPER) return res.status(400).json({ error: "Asosiy adminni o'chirib bo'lmaydi" });
  await Admin.deleteOne({ tid });
  dropAdminCache();
  res.json({ ok: true });
}));

/* ----- Statistika va xabar yuborish ----- */
router.get('/stats', wrap(async (req, res) => {
  const [users, games, agg, active] = await Promise.all([
    User.countDocuments(), Game.countDocuments(),
    Game.aggregate([{ $group: { _id: null, plays: { $sum: '$plays' } } }]),
    User.countDocuments({ lastSeen: { $gte: new Date(Date.now() - 86400000) } })
  ]);
  res.json({ users, games, plays: (agg[0] && agg[0].plays) || 0, active24h: active });
}));

router.post('/broadcast', wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 3500);
  if (!text) return res.status(400).json({ error: 'Matn kerak' });
  const users = await User.find().select('tid');
  res.json({ started: true, total: users.length });
  const kb = Markup.inlineKeyboard([Markup.button.webApp('🎮 Indecwo Hop', cfg.FRONTEND_URL)]);
  for (const u of users) {
    await bot.telegram.sendMessage(u.tid, text, kb).catch(() => {});
    await new Promise(r => setTimeout(r, 60));
  }
}));

module.exports = router;
