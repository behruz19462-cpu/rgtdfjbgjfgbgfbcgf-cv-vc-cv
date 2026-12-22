const crypto = require('crypto');
const cfg = require('./config');
const { User, Admin } = require('./db');

const guessLang = c => (c === 'ru' ? 'ru' : c === 'uz' ? 'uz' : 'en');
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

// Telegram initData imzosini tekshiradi
function verifyInitData(initData) {
  if (!initData) return null;
  try {
    const p = new URLSearchParams(initData);
    const hash = p.get('hash');
    if (!hash || hash.length !== 64) return null;
    p.delete('hash');
    const str = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = crypto.createHmac('sha256', 'WebAppData').update(cfg.BOT_TOKEN).digest();
    const calc = crypto.createHmac('sha256', secret).update(str).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
    if (Date.now() / 1000 - Number(p.get('auth_date')) > 7 * 86400) return null;
    return JSON.parse(p.get('user'));
  } catch { return null; }
}

// Adminlar ro'yxati 60 soniya xotirada
let adminSet = null, adminAt = 0;
async function isAdminTid(tid) {
  if (tid === cfg.SUPER) return true;
  if (!adminSet || Date.now() - adminAt > 60000) {
    adminSet = new Set((await Admin.find().select('tid').lean()).map(a => a.tid));
    adminAt = Date.now();
  }
  return adminSet.has(tid);
}
const dropAdminCache = () => { adminSet = null; };

async function auth(req, res, next) {
  try {
    const u = verifyInitData(req.headers['x-init-data']);
    if (!u) return res.status(401).json({ error: 'Unauthorized' });
    const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
    let user = await User.findOne({ tid: u.id });
    if (!user) {
      user = await User.findOneAndUpdate(
        { tid: u.id },
        { $set: { name, username: u.username || '', lastSeen: new Date() }, $setOnInsert: { lang: guessLang(u.language_code) } },
        { upsert: true, new: true }
      );
    } else if (!user.lastSeen || Date.now() - user.lastSeen > 10 * 60 * 1000) {
      user.name = name; user.username = u.username || ''; user.lastSeen = new Date();
      await user.save();
    }
    req.user = user;
    req.tid = u.id;
    req.isSuper = u.id === cfg.SUPER;
    req.isAdmin = await isAdminTid(u.id);
    next();
  } catch (e) { next(e); }
}

const adminOnly = (req, res, next) => (req.isAdmin ? next() : res.status(403).json({ error: 'Forbidden' }));

module.exports = { auth, adminOnly, wrap, guessLang, dropAdminCache };
