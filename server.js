require('dotenv').config();
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { Telegraf, Markup } = require('telegraf');
const db = require('./db');

const D = db.data;
const save = db.save;
const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) { console.error('BOT_TOKEN topilmadi'); process.exit(1); }
const APP_URL = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const ADMIN_IDS = (process.env.ADMIN_IDS || '').split(',').map(s => s.trim()).filter(Boolean);

const CFG = {
  name: process.env.CAFE_NAME || 'Focus Pizza',
  lat: parseFloat(process.env.CAFE_LAT || '40.4965'),
  lng: parseFloat(process.env.CAFE_LNG || '72.3125'),
  address: process.env.CAFE_ADDRESS || '',
  phone: process.env.CAFE_PHONE || '',
  hours: process.env.CAFE_HOURS || '09:00 - 23:00',
  about: process.env.CAFE_ABOUT || '',
  deliveryFee: parseInt(process.env.DELIVERY_FEE || '10000', 10)
};
// admin panelda o'zgartirilgan sozlamalar .env qiymatlaridan ustun turadi
// Yetkazib berish hududlari (taxminiy doira). Admin paneldagi Kafe bo'limida xaritada to'g'rilanadi.
const DEFAULT_ZONES = [
  { name: 'Marhamat shahri', lat: 40.4965, lng: 72.3125, r: 3500 },
  { name: 'Alitepa MFY', lat: 40.5075, lng: 72.3290, r: 1500 }
];
function C() {
  const st = D.settings || {};
  return { ...CFG, ...st, zones: (st.zones && st.zones.length) ? st.zones : DEFAULT_ZONES, locSet: st.lat != null };
}
function inZone(lat, lng) { return C().zones.some(z => haversine(lat, lng, z.lat, z.lng) * 1000 <= z.r); }
const normPhone = x => { const d = String(x || '').replace(/\D/g, ''); if (d.length === 9) return '+998' + d; if (d.length === 12 && d.startsWith('998')) return '+' + d; return null; };
const needsPhone2 = u => !!u && u.role === 'courier' && !u.phone2;
const isVerified = u => ADMIN_IDS.includes(String(u.id)) || /^\+998\d{9}$/.test(u.phone || '');

// Adminlar MongoDB ulanganidan keyin seedAdmins() orqali bazaga yoziladi.
function seedAdmins() {
  ADMIN_IDS.forEach(id => {
    if (!D.users[id]) D.users[id] = { id: Number(id), name: 'Admin ' + id, role: 'admin', createdAt: Date.now() };
    D.users[id].role = 'admin';
  });
}
function isBotAdmin(id) { return ADMIN_IDS.includes(String(id)) || (D.users[String(id)] && D.users[String(id)].role === 'admin'); }

/* ------------------------------ BOT ------------------------------ */
const bot = new Telegraf(BOT_TOKEN);
const openBtn = (text = 'Menyuni ochish') => Markup.inlineKeyboard([[Markup.button.webApp(text, APP_URL || 'https://example.com')]]);

const contactKb = Markup.keyboard([[Markup.button.contactRequest('Raqamni yuborish')]]).resize().oneTime();
async function askPhone(ctx) {
  await ctx.reply(
    `Assalomu alaykum, ${ctx.from.first_name || 'mehmon'}! \n${C().name} botiga xush kelibsiz.\n\nDavom etish uchun pastdagi tugma orqali telefon raqamingizni yuboring.\nFaqat O'zbekiston (+998) raqamlari qabul qilinadi.`,
    contactKb
  );
}
async function askPhone2(ctx) {
  const u = D.users[ctx.from.id] || {};
  await ctx.reply(`Telegram raqamingiz olindi: ${u.phone || ''}\nKuryer sifatida ishlash uchun qo'shimcha telefon raqamingizni yozib yuboring (masalan: +998901234567). Bu majburiy, mijozga ikkala raqam ko'rinadi.`, Markup.removeKeyboard());
}
async function sendMenu(ctx) {
  try {
    await ctx.telegram.setChatMenuButton({ chatId: ctx.chat.id, menuButton: { type: 'web_app', text: 'Menyu', web_app: { url: APP_URL } } });
  } catch (e) {}
  await ctx.reply('Raqamingiz tasdiqlandi.', Markup.removeKeyboard());
  await ctx.reply(`${C().name} menyusi \nTaomlar, aksiyalar va tez yetkazib berish.`, openBtn());
}
bot.start(async ctx => {
  const u = D.users[ctx.from.id];
  if (u && isVerified(u)) return needsPhone2(u) ? askPhone2(ctx) : sendMenu(ctx);
  return askPhone(ctx);
});
bot.on('contact', async ctx => {
  const c = ctx.message.contact;
  if (c.user_id !== ctx.from.id) return ctx.reply('Iltimos, faqat o\'zingizning raqamingizni tugma orqali yuboring ', contactKb);
  const phone = '+' + String(c.phone_number || '').replace(/\D/g, '');
  if (!/^\+998\d{9}$/.test(phone)) return ctx.reply('Kechirasiz, xizmat faqat O\'zbekiston (+998) raqamlari uchun. ', contactKb);
  let u = D.users[ctx.from.id];
  if (!u) u = D.users[ctx.from.id] = { id: ctx.from.id, role: 'customer', createdAt: Date.now() };
  u.name = u.name || [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ') || String(ctx.from.id);
  u.username = ctx.from.username || '';
  u.phone = phone;
  await save();
  return needsPhone2(u) ? askPhone2(ctx) : sendMenu(ctx);
});
bot.command('menu', async ctx => {
  const u = D.users[ctx.from.id];
  if (u && isVerified(u) && needsPhone2(u)) return askPhone2(ctx);
  if (u && isVerified(u)) return ctx.reply('Menyuni ochish uchun bosing ', openBtn());
  return askPhone(ctx);
});
bot.on('message', async ctx => {
  const u = D.users[ctx.from.id];
  if (u && isVerified(u) && needsPhone2(u)) {
    const p = normPhone(ctx.message.text);
    if (!p) return ctx.reply("Raqam noto'g'ri. Format: +998901234567");
    if (p === u.phone) return ctx.reply("Qo'shimcha raqam Telegram raqamingizdan boshqacha bo'lishi kerak.");
    u.phone2 = p; await save();
    await ctx.reply("Qo'shimcha raqam saqlandi: " + p);
    return sendMenu(ctx);
  }
  if (u && isVerified(u)) return ctx.reply('Buyurtma berish uchun tugmani bosing ', openBtn());
  return askPhone(ctx);
});
bot.catch(err => console.error('Bot xatosi:', err.message));

// Admin uchun MongoDB boshqaruvi. Tozalash ikki bosqichli tasdiq bilan ishlaydi.
bot.command('dbinfo', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.reply('Bu buyruq faqat admin uchun.');
  await ctx.reply(`Focus Pizza MongoDB holati: ${db.connected ? 'Ulangan' : 'Ulanmagan'}\nBuyurtmalar: ${D.orders.length}\nMahsulotlar: ${D.products.length}\nRasmlar bilan mahsulotlar: ${D.products.filter(p => p.image).length}\nAksiyalar: ${D.promos.length}\nFoydalanuvchilar: ${Object.keys(D.users).length}\nBaza: ${process.env.MONGODB_DB || 'MONGODB_URI ichidagi database'}`);
});
bot.command('cleardb', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.reply('Bu buyruq faqat admin uchun.');
  await ctx.reply('DIQQAT! MongoDB ichidagi barcha buyurtmalar, mahsulotlar, rasmlar, aksiyalar, foydalanuvchilar va kafe sozlamalari butunlay o‘chiriladi. Asosiy admin huquqi saqlanadi. Davom etasizmi?', Markup.inlineKeyboard([
    [Markup.button.callback('Ha, bazani tozalash', 'fp_dbclear_yes')],
    [Markup.button.callback('Bekor qilish', 'fp_dbclear_no')]
  ]));
});
bot.action('fp_dbclear_no', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.answerCbQuery('Ruxsat yo‘q', { show_alert: true });
  await ctx.answerCbQuery('Bekor qilindi');
  await ctx.editMessageText('MongoDB tozalanmadi.');
});
bot.action('fp_dbclear_yes', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.answerCbQuery('Ruxsat yo‘q', { show_alert: true });
  await ctx.answerCbQuery('Tozalanmoqda…');
  try {
    const counts = await db.clearAll();
    seedAdmins(); await save();
    await ctx.editMessageText(`MongoDB tozalandi.\nO‘chirilgan buyurtmalar: ${counts.orders}\nMahsulotlar: ${counts.products}\nO‘chirilgan rasmlar: ${counts.images}\nAksiyalar: ${counts.promos}\nFoydalanuvchilar: ${Math.max(0, counts.users - ADMIN_IDS.length)}\nAsosiy admin(lar) saqlandi.`);
  } catch (e) {
    console.error('MongoDB tozalash xatosi:', e);
    await ctx.editMessageText('Bazani tozalashda xato: ' + e.message.slice(0, 250));
  }
});
bot.command('delorder', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.reply('Bu buyruq faqat admin uchun.');
  const id = Number((ctx.message.text || '').split(/\s+/)[1]);
  const i = D.orders.findIndex(o => o.id === id);
  if (!Number.isInteger(id) || i < 0) return ctx.reply('Buyurtma topilmadi. Masalan: /delorder 25');
  D.orders.splice(i, 1); await save();
  await ctx.reply(`Buyurtma #${id} MongoDB'dan o‘chirildi.`);
});
bot.command('delproduct', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.reply('Bu buyruq faqat admin uchun.');
  const id = Number((ctx.message.text || '').split(/\s+/)[1]);
  const i = D.products.findIndex(p => p.id === id);
  if (!Number.isInteger(id) || i < 0) return ctx.reply('Mahsulot topilmadi. Masalan: /delproduct 12');
  const [product] = D.products.splice(i, 1);
  D.promos = D.promos.filter(p => p.productId !== id);
  await db.deleteImage(product.image); await save();
  await ctx.reply(`“${product.name}” mahsuloti, rasmi va unga tegishli aksiyalar o‘chirildi.`);
});
bot.command('delimage', async ctx => {
  if (!isBotAdmin(ctx.from.id)) return ctx.reply('Bu buyruq faqat admin uchun.');
  const id = Number((ctx.message.text || '').split(/\s+/)[1]);
  const product = D.products.find(p => p.id === id);
  if (!product) return ctx.reply('Mahsulot topilmadi. Masalan: /delimage 12');
  if (!product.image) return ctx.reply('Bu mahsulotda rasm yo‘q.');
  await db.deleteImage(product.image); product.image = ''; await save();
  await ctx.reply(`“${product.name}” mahsulotining rasmi o‘chirildi.`);
});

async function notify(id, text, button = true) {
  try { await bot.telegram.sendMessage(id, text, button && APP_URL ? openBtn('Ochish') : undefined); }
  catch (e) { /* foydalanuvchi botni bloklagan bo'lishi mumkin */ }
}
function staffIds(role) {
  const s = new Set(Object.values(D.users).filter(u => u.role === role).map(u => String(u.id)));
  if (role === 'admin') ADMIN_IDS.forEach(i => s.add(i));
  return [...s];
}

/* ------------------------------ HELPERS ------------------------------ */
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

function checkInit(initData) {
  if (!initData) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const str = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const h = crypto.createHmac('sha256', secret).update(str).digest('hex');
  if (h !== hash) return null;
  try { return JSON.parse(p.get('user')); } catch (e) { return null; }
}

async function auth(req, res, next) {
  const u = checkInit(req.get('x-init-data'));
  if (!u) return bad(res, 'Avtorizatsiya xatosi. Botni Telegram orqali oching.', 401);
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || String(u.id);
  let rec = D.users[u.id];
  let changed = false;
  if (!rec) { rec = D.users[u.id] = { id: u.id, role: 'customer', createdAt: Date.now() }; changed = true; }
  if (rec.name !== name) { rec.name = name; changed = true; }
  if ((rec.username || '') !== (u.username || '')) { rec.username = u.username || ''; changed = true; }
  if (ADMIN_IDS.includes(String(u.id)) && rec.role !== 'admin') { rec.role = 'admin'; changed = true; }
  if (changed) await save();
  if (!isVerified(rec)) return res.status(403).json({ error: 'Avval botda /start bosib, telefon raqamingizni yuboring (+998).', code: 'phone' });
  req.user = rec;
  next();
}
const p2gate = (req, res, next) => needsPhone2(req.user) ? res.status(403).json({ error: "Avval qo'shimcha telefon raqamingizni kiriting", code: 'phone2' }) : next();
const need = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : bad(res, 'Ruxsat yo\'q', 403);

function effDisc(p) {
  let d = p.discount || 0;
  D.promos.forEach(pr => { if (pr.active && pr.productId === p.id) d = Math.max(d, pr.percent); });
  return d;
}
const finalPrice = p => Math.round((p.price * (1 - effDisc(p) / 100)) / 100) * 100;
const pubProduct = p => ({ ...p, discount: effDisc(p), final: finalPrice(p) });

function haversine(a, b, c, d) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(c - a), dLng = rad(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function orderView(o, viewer) {
  const v = { ...o, now: Date.now() };
  const staff = viewer && viewer.role !== 'customer';
  if (o.courierId) {
    const c = D.users[o.courierId];
    v.courierName = c ? c.name : '';
    if (c && (o.status === 'accepted' || staff)) { if (c.phone) v.courierPhone = c.phone; if (c.phone2) v.courierPhone2 = c.phone2; }
    if (o.status === 'accepted' && c && c.loc) v.courier = { name: c.name, loc: c.loc };
  }
  return v;
}
const fmtOrderLine = o => o.items.map(i => `${i.name} ×${i.qty}`).join(', ');
const money = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";


// Chek matni: 58 mm printer uchun har bir qator 32 belgidan oshmaydi.
function receiptWrap(value, width = 32) {
  const words = String(value == null ? '' : value).split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const word of words) {
    const chars = Array.from(word);
    if (chars.length > width) {
      if (line) { out.push(line); line = ''; }
      for (let i = 0; i < chars.length; i += width) out.push(chars.slice(i, i + width).join(''));
      continue;
    }
    if (!line) line = word;
    else if (Array.from(line + ' ' + word).length <= width) line += ' ' + word;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}
function createReceipt(o) {
  const date = new Intl.DateTimeFormat('uz-UZ', {
    timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date(o.createdAt));
  const lines = [
    ...receiptWrap(C().name.toUpperCase()),
    '--------------------------------',
    ...receiptWrap('CHEK ID: #' + o.id),
    ...receiptWrap('Vaqt: ' + date),
    '--------------------------------',
    ...receiptWrap('Mijoz: ' + o.userName),
    ...receiptWrap('Telefon: ' + o.phone),
    ...receiptWrap('Manzil: ' + (o.address || 'Xarita nuqtasi')),
    '--------------------------------',
    'MAHSULOTLAR'
  ];
  for (const item of o.items) {
    lines.push(...receiptWrap(item.name + ' x' + item.qty));
    lines.push(...receiptWrap(money(item.price * item.qty)));
  }
  lines.push(
    '--------------------------------',
    ...receiptWrap('Taomlar: ' + money(o.subtotal)),
    ...receiptWrap('Yetkazish: ' + money(o.delivery)),
    ...receiptWrap('JAMI: ' + money(o.total)),
    '--------------------------------',
    ...receiptWrap('Xaridingiz uchun rahmat!')
  );
  return lines.map(line => Array.from(line).slice(0, 32).join('')).join('\n');
}

/* ------------------------------ API ------------------------------ */
const app = express();
app.use(express.json({ limit: '8mb' }));
app.get('/health', (q, r) => r.send('ok'));

app.get('/print-receipt', (req, res) => {
  const text = String(req.query.text || '').slice(0, 12000) + '\n\n\n';
  const base64 = Buffer.from(text, 'utf8').toString('base64');
  res.type('html').send(`<!doctype html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chek chiqarish</title><body><p>Chek printerga yuborilmoqda...</p><script>
    window.location.href = "rawbt:base64,${base64}";
    setTimeout(function(){ window.close(); }, 1500);
  </script></body></html>`);
});

app.get('/uploads/:id([a-fA-F0-9]{24})', (req, res) => {
  try {
    const stream = db.imageStream(req.params.id);
    stream.on('file', f => { res.set('Content-Type', f.contentType || 'image/jpeg'); res.set('Cache-Control', 'public, max-age=2592000, immutable'); });
    stream.on('error', () => { if (!res.headersSent) res.status(404).send('Rasm topilmadi'); else res.end(); });
    stream.pipe(res);
  } catch (e) { res.status(404).send('Rasm topilmadi'); }
});
app.use('/uploads', express.static(path.join(db.DIR, 'uploads'), { maxAge: '30d' }));
// Mini App bosh sahifasini loyiha ildizidagi index.html dan beramiz.
// HTML keshlanmaydi: Telegram eski sahifani qayta ishlatib qolmasin.
app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, 'index.html'));
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

app.get('/api/me', auth, (req, res) => {
  res.json({ user: { id: req.user.id, name: req.user.name, role: req.user.role, phone: req.user.phone || '', phone2: req.user.phone2 || '' }, cfg: C() });
});

app.post('/api/me/phone2', auth, async (req, res) => {
  const p = normPhone((req.body || {}).phone2);
  if (!p) return bad(res, "Raqam noto'g'ri. Format: +998901234567");
  if (p === req.user.phone) return bad(res, "Qo'shimcha raqam Telegram raqamingizdan boshqacha bo'lishi kerak");
  req.user.phone2 = p; await save();
  res.json({ phone2: p });
});

app.get('/api/menu', auth, (req, res) => {
  const products = D.products.map(pubProduct);
  const promos = D.promos.filter(p => p.active).map(p => {
    const prod = D.products.find(x => x.id === p.productId);
    return prod ? { id: p.id, title: p.title, percent: p.percent, product: pubProduct(prod) } : null;
  }).filter(Boolean);
  res.json({ products, promos });
});

/* ---- Mijoz ---- */
app.post('/api/orders', auth, async (req, res) => {
  const { items, lat, lng, address, phone, note } = req.body || {};
  if (!Array.isArray(items) || !items.length) return bad(res, "Savat bo'sh");
  if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return bad(res, 'Manzilni xaritada belgilang');
  if (!inZone(lat, lng)) return bad(res, 'Bu hududga yetkazib berilmaydi. Faqat ' + C().zones.map(z => z.name).join(' va ') + ' hududlariga.');
  const lines = []; let sub = 0;
  for (const it of items) {
    const p = D.products.find(x => x.id === Number(it.id));
    const q = Math.min(50, Math.max(0, parseInt(it.qty, 10) || 0));
    if (!p || !q) continue;
    const price = finalPrice(p);
    lines.push({ id: p.id, name: p.name, qty: q, price });
    sub += price * q;
  }
  if (!lines.length) return bad(res, 'Mahsulotlar topilmadi');
  const o = {
    id: ++D.seq.order, userId: req.user.id, userName: req.user.name,
    phone: String(req.user.phone || phone || '').slice(0, 30), items: lines, subtotal: sub,
    delivery: C().deliveryFee, total: sub + C().deliveryFee, lat, lng,
    address: String(address || '').slice(0, 300), note: String(note || '').slice(0, 300),
    status: 'new', courierId: null, createdAt: Date.now(),
    acceptedAt: null, handedAt: null, deliveredAt: null, cancelledAt: null
  };
  o.receiptText = createReceipt(o);
  D.orders.push(o);
  await save();
  notify(o.userId, `Buyurtmangiz #${o.id} qabul qilindi va tayyorlanmoqda.`);
  const nm = `Yangi buyurtma #${o.id}\n${fmtOrderLine(o)}\nJami: ${money(o.total)}\nKuryerga topshirish uchun ilovani oching.`;
  staffIds('admin').filter(i => String(i) !== String(o.userId)).forEach(i => notify(i, nm));
  res.json(orderView(o, req.user));
});

app.get('/api/orders/mine', auth, (req, res) => {
  res.json(D.orders.filter(o => o.userId === req.user.id).sort((a, b) => b.id - a.id).map(x => orderView(x, req.user)));
});

app.get('/api/orders/:id', auth, (req, res) => {
  const o = D.orders.find(x => x.id === Number(req.params.id));
  if (!o) return bad(res, 'Buyurtma topilmadi', 404);
  const r = req.user.role;
  const ok = r === 'admin' || o.userId === req.user.id ||
    (r === 'courier' && ((o.status === 'new' && o.handedAt) || o.courierId === req.user.id));
  if (!ok) return bad(res, 'Ruxsat yo\'q', 403);
  res.json(orderView(o, req.user));
});

app.post('/api/orders/:id/cancel', auth, async (req, res) => {
  const o = D.orders.find(x => x.id === Number(req.params.id));
  if (!o) return bad(res, 'Buyurtma topilmadi', 404);
  if (o.userId !== req.user.id && req.user.role !== 'admin') return bad(res, 'Ruxsat yo\'q', 403);
  if (!['new', 'accepted'].includes(o.status)) return bad(res, 'Bu buyurtmani bekor qilib bo\'lmaydi');
  o.status = 'cancelled'; o.cancelledAt = Date.now(); await save();
  if (o.courierId) notify(o.courierId, `Buyurtma #${o.id} bekor qilindi.`);
  if (req.user.id !== o.userId) notify(o.userId, `Buyurtmangiz #${o.id} bekor qilindi.`);
  res.json(orderView(o, req.user));
});

/* ---- Kuryer ---- */
app.get('/api/courier/orders', auth, need('courier', 'admin'), p2gate, (req, res) => {
  const t = req.query.type;
  let list;
  if (t === 'new') list = D.orders.filter(o => o.status === 'new' && o.handedAt);
  else if (t === 'mine') list = D.orders.filter(o => o.status === 'accepted' && o.courierId === req.user.id);
  else list = D.orders.filter(o => o.status === 'delivered' && o.courierId === req.user.id);
  res.json(list.sort((a, b) => b.id - a.id).map(x => orderView(x, req.user)));
});

app.post('/api/courier/orders/:id/accept', auth, need('courier', 'admin'), p2gate, async (req, res) => {
  const o = D.orders.find(x => x.id === Number(req.params.id));
  if (!o) return bad(res, 'Buyurtma topilmadi', 404);
  if (o.status !== 'new') return bad(res, 'Bu buyurtma allaqachon olingan yoki bekor qilingan');
  if (!o.handedAt) return bad(res, 'Kafe buyurtmani hali topshirmadi');
  o.status = 'accepted'; o.courierId = req.user.id; o.acceptedAt = Date.now();
  await save();
  const ph = [req.user.phone, req.user.phone2].filter(Boolean);
  notify(o.userId, `Buyurtmangiz #${o.id} yetkazilmoqda.\nKuryer: ${req.user.name}${ph.length ? '\nTelefon: ' + ph.join(', ') : ''}`);
  staffIds('admin').forEach(i => notify(i, `Kuryer ${req.user.name} #${o.id} buyurtmani qabul qildi.`));
  res.json(orderView(o, req.user));
});

app.post('/api/courier/orders/:id/delivered', auth, need('courier', 'admin'), p2gate, async (req, res) => {
  const o = D.orders.find(x => x.id === Number(req.params.id));
  if (!o) return bad(res, 'Buyurtma topilmadi', 404);
  if (o.status !== 'accepted') return bad(res, 'Buyurtma holati mos emas');
  if (o.courierId !== req.user.id && req.user.role !== 'admin') return bad(res, 'Bu sizning buyurtmangiz emas', 403);
  o.status = 'delivered'; o.deliveredAt = Date.now();
  if (!o.handedAt) o.handedAt = o.deliveredAt;
  await save();
  notify(o.userId, `Buyurtmangiz #${o.id} yetkazildi. Yoqimli ishtaha! `);
  res.json(orderView(o, req.user));
});

app.post('/api/courier/location', auth, need('courier', 'admin'), p2gate, (req, res) => {
  const { lat, lng } = req.body || {};
  if (typeof lat !== 'number' || typeof lng !== 'number') return bad(res, 'Noto\'g\'ri koordinata');
  req.user.loc = { lat, lng, t: Date.now() };
  res.json({ ok: 1 }); // GPS har 5 soniyada yangilanadi; vaqtinchalik xotirada saqlanadi
});

/* ---- Admin ---- */
app.put('/api/admin/settings', auth, need('admin'), async (req, res) => {
  const b = req.body || {};
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) return bad(res, 'Kafe joylashuvini xaritada belgilang');
  const zones = Array.isArray(b.zones) ? b.zones.slice(0, 12).map(z => ({
    name: String(z.name || 'Hudud').trim().slice(0, 40), lat: Number(z.lat), lng: Number(z.lng), r: Math.round(Number(z.r))
  })).filter(z => Math.abs(z.lat) <= 90 && Math.abs(z.lng) <= 180 && z.r >= 100 && z.r <= 30000) : [];
  if (!zones.length) return bad(res, 'Kamida bitta yetkazib berish hududi bo\'lishi kerak');
  const fee = Math.round(Number(b.deliveryFee));
  D.settings = {
    lat, lng, zones,
    name: String(b.name || '').trim().slice(0, 50) || CFG.name,
    address: String(b.address || '').trim().slice(0, 200),
    phone: String(b.phone || '').trim().slice(0, 30),
    hours: String(b.hours || '').trim().slice(0, 40),
    about: String(b.about || '').trim().slice(0, 500),
    deliveryFee: fee >= 0 && fee <= 1000000 ? fee : CFG.deliveryFee
  };
  await save();
  res.json(C());
});

app.post('/api/admin/orders/:id/handoff', auth, need('admin'), async (req, res) => {
  const o = D.orders.find(x => x.id === Number(req.params.id));
  if (!o) return bad(res, 'Buyurtma topilmadi', 404);
  if (o.status !== 'new') return bad(res, 'Buyurtma holati mos emas');
  if (o.handedAt) return bad(res, 'Buyurtma allaqachon kuryerlarga topshirilgan');
  o.handedAt = Date.now(); await save();
  const nm = `Yangi buyurtma #${o.id}\n${fmtOrderLine(o)}\nManzil: ${o.address || 'xaritada'}\nJami: ${money(o.total)}`;
  staffIds('courier').filter(i => D.users[i] && D.users[i].phone2).forEach(i => notify(i, nm));
  res.json(orderView(o, req.user));
});

app.delete('/api/admin/orders/:id', auth, need('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const index = D.orders.findIndex(o => o.id === id);
  if (index < 0) return bad(res, 'Buyurtma topilmadi', 404);
  D.orders.splice(index, 1);
  await save();
  res.json({ ok: 1, id });
});

app.get('/api/admin/orders', auth, need('admin'), (req, res) => {
  res.json(D.orders.slice(-300).sort((a, b) => b.id - a.id).map(x => orderView(x, req.user)));
});

app.get('/api/admin/users', auth, need('admin'), (req, res) => {
  const order = { admin: 0, courier: 1, customer: 2 };
  res.json(Object.values(D.users)
    .map(u => ({ id: u.id, name: u.name || ('ID ' + u.id), username: u.username || '', role: u.role, fixed: ADMIN_IDS.includes(String(u.id)) }))
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name)));
});

app.post('/api/admin/users', auth, need('admin'), async (req, res) => {
  const id = String((req.body || {}).id || '').trim();
  const role = (req.body || {}).role;
  if (!/^\d{3,15}$/.test(id)) return bad(res, 'Telegram ID faqat raqamlardan iborat bo\'lishi kerak');
  if (!['admin', 'courier', 'customer'].includes(role)) return bad(res, 'Unvon noto\'g\'ri');
  if (ADMIN_IDS.includes(id)) return bad(res, 'Asosiy adminni o\'zgartirib bo\'lmaydi');
  let u = D.users[id];
  if (!u) u = D.users[id] = { id: Number(id), name: 'ID ' + id, role: 'customer', createdAt: Date.now() };
  u.role = role;
  await save();
  const label = { admin: 'Admin', courier: 'Kuryer', customer: 'Mijoz' }[role];
  notify(id, role === 'courier' ? `Sizga "${label}" unvoni berildi. Botga /start bosing va qo'shimcha telefon raqamingizni kiriting (majburiy).` : `Sizga "${label}" unvoni berildi. Botni qayta oching: /start`);
  res.json({ ok: 1 });
});

function readProduct(b) {
  const name = String(b.name || '').trim().slice(0, 80);
  const category = String(b.category || '').trim().slice(0, 40);
  const price = Math.round(Number(b.price));
  const discount = Math.min(90, Math.max(0, Math.round(Number(b.discount) || 0)));
  if (!name || !category || !(price > 0)) return null;
  const image = String(b.image || '').slice(0, 500);
  return { name, category, price, discount, description: String(b.description || '').slice(0, 160), image };
}
app.post('/api/admin/products', auth, need('admin'), async (req, res) => {
  const p = readProduct(req.body || {});
  if (!p) return bad(res, 'Nomi, turi va narxini to\'ldiring');
  const rec = { id: ++D.seq.product, ...p };
  D.products.push(rec); await save();
  res.json(pubProduct(rec));
});
app.put('/api/admin/products/:id', auth, need('admin'), async (req, res) => {
  const rec = D.products.find(x => x.id === Number(req.params.id));
  if (!rec) return bad(res, 'Topilmadi', 404);
  const p = readProduct(req.body || {});
  if (!p) return bad(res, 'Nomi, turi va narxini to\'ldiring');
  const oldImage = rec.image;
  Object.assign(rec, p);
  if (oldImage && oldImage !== rec.image) await db.deleteImage(oldImage);
  await save();
  res.json(pubProduct(rec));
});
app.delete('/api/admin/products/:id', auth, need('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const product = D.products.find(x => x.id === id);
  if (!product) return bad(res, 'Mahsulot topilmadi', 404);
  D.products = D.products.filter(x => x.id !== id);
  D.promos = D.promos.filter(x => x.productId !== id);
  await db.deleteImage(product.image); await save(); res.json({ ok: 1 });
});
app.delete('/api/admin/products/:id/image', auth, need('admin'), async (req, res) => {
  const product = D.products.find(x => x.id === Number(req.params.id));
  if (!product) return bad(res, 'Mahsulot topilmadi', 404);
  await db.deleteImage(product.image); product.image = ''; await save(); res.json({ ok: 1 });
});

app.post('/api/admin/promos', auth, need('admin'), async (req, res) => {
  const b = req.body || {};
  const prod = D.products.find(x => x.id === Number(b.productId));
  const percent = Math.round(Number(b.percent));
  if (!prod) return bad(res, 'Mahsulotni tanlang');
  if (!(percent >= 1 && percent <= 90)) return bad(res, 'Chegirma 1 dan 90 gacha bo\'lishi kerak');
  const rec = { id: ++D.seq.promo, productId: prod.id, title: String(b.title || '').trim().slice(0, 60) || `${prod.name} aksiyasi`, percent, active: true };
  D.promos.push(rec); await save();
  res.json(rec);
});
app.post('/api/admin/promos/:id/toggle', auth, need('admin'), async (req, res) => {
  const r = D.promos.find(x => x.id === Number(req.params.id));
  if (!r) return bad(res, 'Topilmadi', 404);
  r.active = !r.active; await save(); res.json(r);
});
app.delete('/api/admin/promos/:id', auth, need('admin'), async (req, res) => {
  D.promos = D.promos.filter(x => x.id !== Number(req.params.id));
  await save(); res.json({ ok: 1 });
});
app.get('/api/admin/promos', auth, need('admin'), (req, res) => {
  res.json(D.promos.map(r => ({ ...r, productName: (D.products.find(p => p.id === r.productId) || {}).name || '?' })));
});

app.post('/api/admin/upload', auth, need('admin'), async (req, res) => {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec((req.body || {}).data || '');
  if (!m) return bad(res, 'Rasm formati noto\'g\'ri');
  try {
    const buffer = Buffer.from(m[2], 'base64');
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) return bad(res, 'Rasm hajmi 5 MB dan kichik bo\'lishi kerak');
    const mime = m[1] === 'png' ? 'image/png' : m[1] === 'webp' ? 'image/webp' : 'image/jpeg';
    const url = await db.storeImage(buffer, mime);
    res.json({ url });
  } catch (e) { console.error('Rasmni MongoDB ga yuklash:', e); bad(res, 'Rasm MongoDB ga saqlanmadi: ' + e.message, 500); }
});

/* ------------------------------ START ------------------------------ */
const PORT = process.env.PORT || 3000;
(async () => {
  // Database is mandatory: do not accept orders if MongoDB is unavailable.
  try {
    const mongo = await db.connect();
    console.log('MongoDB ulandi:', mongo.database);
    seedAdmins();
    // Avvalgi lokal rasm fayllarini imkon bo‘lsa GridFS ga ko‘chirish.
    for (const product of D.products) {
      if (!product.image || !product.image.startsWith('/uploads/') || /^\/uploads\/[a-f\d]{24}$/i.test(product.image)) continue;
      const localName = path.basename(product.image);
      const localPath = path.join(db.UPLOAD_DIR, localName);
      if (fs.existsSync(localPath)) {
        const ext = path.extname(localName).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        product.image = await db.storeImage(fs.readFileSync(localPath), mime);
      }
    }
    await save();
  } catch (e) {
    console.error('MongoDB ulanmadi. Render Environment dagi MONGODB_URI ni tekshiring:', e.message);
    process.exit(1);
    return;
  }

  try {
    if (APP_URL.startsWith('https://')) {
      app.use(await bot.createWebhook({ domain: new URL(APP_URL).host, path: '/tg-hook' }));
      await bot.telegram.setChatMenuButton({ menuButton: { type: 'default' } });
      console.log('Webhook:', APP_URL + '/tg-hook');
    } else {
      bot.launch();
      console.log('Bot polling rejimida ishlamoqda (APP_URL yo‘q)');
    }
  } catch (e) { console.error('Bot ishga tushmadi:', e.message); }

  app.listen(PORT, () => console.log('Server port', PORT));
  if (APP_URL) setInterval(() => fetch(APP_URL + '/health').catch(() => {}), 10 * 60 * 1000);
})();
process.once('SIGINT', async () => { bot.stop('SIGINT'); await db.close(); process.exit(0); });
process.once('SIGTERM', async () => { bot.stop('SIGTERM'); await db.close(); process.exit(0); });
