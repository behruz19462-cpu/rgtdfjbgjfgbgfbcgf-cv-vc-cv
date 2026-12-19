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
// Mini App (frontend) Netlify'da turadi: WEBAPP_URL = Netlify manzili. Bo'sh bo'lsa Render'ning o'zi ishlatiladi.
const WEBAPP_URL = (process.env.WEBAPP_URL || APP_URL).replace(/\/$/, '');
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
const openBtn = (text = 'Menyuni ochish') => Markup.inlineKeyboard([[Markup.button.webApp(text, WEBAPP_URL || 'https://example.com')]]);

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
    await ctx.telegram.setChatMenuButton({ chatId: ctx.chat.id, menuButton: { type: 'web_app', text: 'Menyu', web_app: { url: WEBAPP_URL } } });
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
async function notify(id, text, button = true) {
  try { await bot.telegram.sendMessage(id, text, button && WEBAPP_URL ? openBtn('Ochish') : undefined); }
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
  const wc = welcomeGive(rec);
  if (wc) { req._wel = wc; await save(); }
  req.user = rec;
  next();
}
const p2gate = (req, res, next) => needsPhone2(req.user) ? res.status(403).json({ error: "Avval qo'shimcha telefon raqamingizni kiriting", code: 'phone2' }) : next();
const need = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : bad(res, 'Ruxsat yo\'q', 403);

function auAct() {
  const a = fx('auction');
  if (!a.on || !a.startedAt) return null;
  const dur = Math.max(1, a.mins) * 60000, el = Date.now() - a.startedAt;
  return el >= 0 && el < dur ? { a, dur, el } : null;
}
function auDisc(p) {
  const r = auAct();
  if (!r || !(r.a.prods || []).includes(p.id)) return 0;
  return r.a.from + (r.a.to - r.a.from) * r.el / r.dur;
}
// Sirli chegirma: menyuda ko'rinmaydi, faqat savatda va buyurtmada narx tushadi
function secretDisc(p) {
  const c = fx('mdisc');
  return c.on && (c.prods || []).includes(p.id) ? Math.min(90, Math.max(0, Number(c.percent) || 0)) : 0;
}

function effDisc(p) {
  let d = p.discount || 0;
  D.promos.forEach(pr => { if (pr.active && pr.productId === p.id) d = Math.max(d, pr.percent); });
  return Math.max(d, auDisc(p));
}
const finalPrice = p => Math.round((p.price * (1 - effDisc(p) / 100)) / 100) * 100;
function pubProduct(p) {
  const o = { ...p, discount: Math.round(effDisc(p)), final: finalPrice(p) };
  const sd = secretDisc(p);
  if (sd > 0) o.sf = Math.round((p.price * (1 - sd / 100)) / 100) * 100;
  const r = auAct();
  if (r && (r.a.prods || []).includes(p.id)) o.au = { s: r.a.startedAt, e: r.a.startedAt + r.dur, f: r.a.from, t: r.a.to };
  return o;
}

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
    ...(o.discount ? receiptWrap('Chegirma: -' + money(o.discount)) : []),
    ...receiptWrap('Yetkazish: ' + money(o.delivery)),
    ...receiptWrap('JAMI: ' + money(o.total)),
    '--------------------------------',
    ...receiptWrap('Xaridingiz uchun rahmat!')
  );
  return lines.map(line => Array.from(line).slice(0, 32).join('')).join('\n');
}


/* ------------------------------ MAXSUS AKSIYALAR ------------------------------ */
const DEF_PRIZES = "10 tanga | coins | 10 | 30\n30 tanga | coins | 30 | 20\n5% chegirma | percent | 5 | 20\n10% chegirma | percent | 10 | 10\nOmad keyingi safar | none | 0 | 20";
const DEF_CHEST = "100 tanga | coins | 100 | 40\n250 tanga | coins | 250 | 20\n20% chegirma | percent | 20 | 25\nLavash tekin | free | Lavash | 15";
// maydon: [kalit, tur, sarlavha, standart, (sel uchun variantlar)]
const FXS = {
  wheel: { t: 'Omad barabani', gift: 'wheel', f: [['title', 'text', 'Nomi', 'Omad barabani'], ['cool', 'num', 'Necha soatda bir marta aylantiriladi', 24]] },
  box: { t: 'Sirli quti', gift: 'box', f: [['min', 'num', 'Buyurtma chegarasi (so‘m): shundan ortiq buyurtmada quti ochiladi', 0], ['hours', 'num', 'Quti sovrini amal qilish muddati (soat)', 72]] },
  shop: { t: 'Tangangizni almashtiring', gift: 'shop', f: [['title', 'text', 'Nomi', 'Tangangizni almashtiring']] },
  collector: { t: 'Kolleksioner', f: [['title', 'text', 'Nomi', 'Kolleksioner'], ['cards', 'area', 'Kartochkalar (har qatorda bittadan). Har yetkazilgan buyurtma uchun tasodifiy bittasi beriladi', 'Burger\nLavash\nKola\nSalat\nCheesecake'],
    ['rtype', 'sel', 'Hammasi yig‘ilganda mukofot turi: coins=tanga, percent=chegirma %, free=tekin mahsulot', 'coins', ['coins', 'percent', 'free']], ['rval', 'text', 'Mukofot qiymati (tanga soni, foiz yoki mahsulot nomi)', '200']] },
  chest: { t: 'Sirli sandiq', f: [['title', 'text', 'Nomi', 'Sirli sandiq'], ['cost', 'num', 'Narxi (tanga)', 150],
    ['prizes', 'area', 'Sovrinlar. Har qator: Nomi | tur | qiymat | ehtimol (tur: coins, percent, free, none)', DEF_CHEST]] },
  mdisc: { t: 'Sirli chegirma', f: [['title', 'text', 'Nomi', 'Sirli chegirma'], ['prods', 'prods', 'Chegirma beriladigan mahsulotlar (mijozlarga menyuda ko‘rinmaydi, savatda narx tushadi)', []], ['percent', 'num', 'Chegirma %', 50]] },
  friends: { t: 'Dostlar davrasida', f: [['title', 'text', 'Set nomi', 'Dostlar davrasida'], ['items', 'area', 'Set tarkibi. Har qator: Mahsulot nomi x soni', 'Klassik burger x2\nLavash x2\nKola 0.5L x4'], ['price', 'num', 'Set narxi (so‘m)', 150000]] },
  family: { t: 'Oila davrasida seti', f: [['title', 'text', 'Set nomi', 'Oila davrasida'], ['items', 'area', 'Set tarkibi. Har qator: Mahsulot nomi x soni', 'Klassik burger x3\nLavash x2\nKola 0.5L x5\nCheesecake x2'], ['price', 'num', 'Set narxi (so‘m)', 250000]] },
  welcome: { t: 'Yangi mijozga tanga', f: [['coins', 'num', 'Har yangi kirgan mijozga tanga', 101]] },
  cashback: { t: 'Keshbek', f: [['pct', 'num', 'Keshbek foizi (%)', 3], ['cv', 'num', '1 tanga necha so‘m turadi', 20], ['maxp', 'num', 'Tanga bilan buyurtmaning necha foizigacha to‘lash mumkin', 50]] },
  loyal: { t: 'Sobiq mijoz (sodiqlik)', f: [['need', 'num', 'Nechta buyurtmadan keyin sovg‘a', 5], ['prod', 'prod', 'Tekin beriladigan mahsulot', 0]] },
  builder: { t: 'Konstruktor', f: [['title', 'text', 'Nomi', 'O‘zingiz yig‘ing'], ['base', 'text', 'Taom nomi', 'Burger'], ['basePrice', 'num', 'Asosiy narx (so‘m)', 20000],
    ['opts', 'area', 'Qo‘shimchalar. Har qator: Guruh | Nomi | narx. Mijoz har guruhdan bittasini tanlaydi', "Non | Oddiy | 0\nNon | Sezam | 2000\nGo'sht | Tovuq | 12000\nGo'sht | Mol go'shti | 16000\nSous | Achchiq | 1000\nSous | Pishloqli | 1500\nQo'shimcha | Pishloq | 3000\nQo'shimcha | Kartoshka fri | 8000"]] },
  auction: { t: 'Teskari narx', f: [['title', 'text', 'Nomi', 'Teskari narx'], ['prods', 'prods', 'Teskari narxdagi mahsulotlar', []], ['mins', 'num', 'Davomiyligi (daqiqa)', 10], ['from', 'num', 'Boshlanishdagi chegirma %', 0], ['to', 'num', 'Oxiridagi chegirma %', 50]] }
};
const FX_KEYS = Object.keys(FXS);
function fx(k) {
  D.fx ||= {};
  if (k === 'welcome' && !D.fx.welcome) D.fx.welcome = { on: true, coins: 101, since: Date.now() };
  const def = { on: false }; FXS[k].f.forEach(([key, , , d]) => { def[key] = d; });
  const saved = D.fx[k];
  if (!saved) {
    // eski "Sovg'a" bo'limidagi sozlamalar bor bo'lsa, ular yangi joyda ham yoqilgan bo'ladi
    if ((k === 'wheel' || k === 'shop') && gp(k).length) def.on = true;
    if (k === 'box' && Number(G().cfg.boxMin) > 0) { def.on = true; def.min = Number(G().cfg.boxMin); def.hours = Number(G().cfg.boxHours) || 72; }
  }
  if (k === 'cashback' && !(saved && saved.cv) && Number(G().cfg.coinSom) > 0) def.cv = Number(G().cfg.coinSom);
  const out = { ...def, ...(saved || {}) };
  if (k === 'auction' && out.title === 'Teskari auksion') out.title = 'Teskari narx';
  return out;
}
function cleanFx(key, b, old) {
  const out = { on: !!b.on };
  for (const [k, kind, , def, opts] of FXS[key].f) {
    let v = b[k];
    if (kind === 'num') { v = Number(v); if (!isFinite(v) || v < 0) v = def; v = Math.min(v, 1e8); }
    else if (kind === 'text') v = String(v == null ? def : v).trim().slice(0, 80);
    else if (kind === 'area') v = String(v == null ? def : v).slice(0, 3000);
    else if (kind === 'sel') v = opts.includes(v) ? v : def;
    else if (kind === 'prods') v = (Array.isArray(v) ? v : []).map(Number).filter(id => D.products.some(p => p.id === id));
    else if (kind === 'prod') v = D.products.some(p => p.id === Number(v)) ? Number(v) : 0;
    out[k] = v;
  }
  if (key === 'mdisc') out.percent = Math.min(90, Math.max(0, out.percent));
  if (key === 'box') { out.min = Math.round(out.min); out.hours = Math.max(1, Math.round(out.hours)); }
  if (key === 'auction') { out.to = Math.min(90, out.to); out.from = Math.min(out.from, out.to); out.mins = Math.max(1, Math.min(out.mins, 1440)); }
  if (key === 'cashback') { out.pct = Math.min(100, out.pct); out.cv = Math.max(1, out.cv); out.maxp = Math.min(100, out.maxp); }
  if (key === 'loyal') out.need = Math.max(1, Math.round(out.need));
  if (key === 'welcome') { out.coins = Math.round(out.coins); out.since = (old && old.since) || (out.on ? Date.now() : 0); if (out.on && !out.since) out.since = Date.now(); }
  if (key === 'auction') out.startedAt = (old && old.startedAt) || 0;
  return out;
}
const findProdName = n => { n = String(n || '').trim().toLowerCase(); return D.products.find(p => p.name.toLowerCase() === n) || D.products.find(p => p.name.toLowerCase().includes(n) && n); };
function parsePrizes(text) {
  return String(text || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(a => a.length >= 3 && a[0] && ['coins', 'percent', 'free', 'none'].includes(a[1]))
    .map(a => ({ label: a[0], type: a[1], value: a[2], w: Math.max(0.01, Number(a[3]) || 1) }))
    .filter(p => p.type !== 'free' || findProdName(p.value));
}
function pickW(arr) { let t = arr.reduce((s, x) => s + x.w, 0), r = Math.random() * t; for (let i = 0; i < arr.length; i++) { r -= arr[i].w; if (r <= 0) return i; } return arr.length - 1; }
function parseSet(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = /^(.+?)\s*[x×*]\s*(\d{1,2})$/i.exec(l); const p = findProdName(m ? m[1] : l); return p ? { p, q: m ? Number(m[2]) : 1 } : null;
  }).filter(Boolean);
}
function parseOpts(text) {
  const g = []; String(text || '').split('\n').forEach(l => {
    const a = l.split('|').map(x => x.trim()); if (a.length < 2 || !a[0] || !a[1]) return;
    let gr = g.find(x => x.g === a[0]); if (!gr) g.push(gr = { g: a[0], opts: [] });
    gr.opts.push({ n: a[1], p: Math.max(0, Math.round(Number(a[2]) || 0)) });
  }); return g;
}
function setProducts() {
  const out = [];
  [['friends', 9001], ['family', 9002]].forEach(([k, id]) => {
    const c = fx(k); if (!c.on || !(c.price > 0)) return;
    const comps = parseSet(c.items); if (!comps.length) return;
    const sum = comps.reduce((s, x) => s + x.p.price * x.q, 0);
    out.push({ id, name: c.title, category: 'Setlar', price: Math.max(sum, c.price), discount: Math.max(0, Math.round(100 * (1 - c.price / sum))), final: c.price,
      description: comps.map(x => `${x.p.name} ×${x.q}`).join(', '), image: '', set: true });
  });
  return out;
}
const allProducts = () => [...D.products.map(pubProduct), ...setProducts()];
const pubById = id => allProducts().find(p => p.id === Number(id));
function builderPrice(opts) {
  const b = fx('builder'); if (!b.on) return null;
  const groups = parseOpts(b.opts); let price = b.basePrice, names = [];
  for (const o of (Array.isArray(opts) ? opts : []).slice(0, 20)) {
    const [gn, on] = String(o).split('|'); const g = groups.find(x => x.g === gn); const op = g && g.opts.find(x => x.n === on);
    if (!op) return null; price += op.p; names.push(op.n);
  }
  return { price, name: `${b.base}: ${names.join(', ') || 'oddiy'}` };
}
const cid = () => crypto.randomBytes(5).toString('hex');
const DAY = 864e5;
function grant(u, pr) {
  u.coins ||= 0; u.coupons ||= [];
  if (pr.type === 'coins') { const n = Math.round(Number(pr.value)) || 0; u.coins += n; return `${n} tanga`; }
  if (pr.type === 'percent') { u.coupons.push({ id: cid(), kind: 'percent', value: Number(pr.value), label: `${Number(pr.value)}% chegirma`, exp: Date.now() + 7 * DAY }); return `${Number(pr.value)}% chegirma kuponi (7 kun)`; }
  if (pr.type === 'free') { const p = findProdName(pr.value); if (p) { u.coupons.push({ id: cid(), kind: 'free', productId: p.id, label: `${p.name} (tekin)`, exp: Date.now() + 7 * DAY }); return `${p.name} — tekin (7 kun ichida buyurtmada ishlating)`; } }
  return null;
}
const activeCoupons = u => (u.coupons || []).filter(c => !c.used && c.exp > Date.now());
const walletOf = u => ({ coins: u.coins || 0, coupons: activeCoupons(u).map(c => ({ id: c.id, kind: c.kind, value: c.value || 0, label: c.label, exp: c.exp })), loyal: u.loyal || 0, cards: u.cards || [], cd: u.cd || {}, gifts: activeGifts(u).map(g => g.label) });
function coinCfg() { const c = fx('cashback'); return { pct: c.on ? c.pct : 0, cv: Number(c.cv) || 20, maxp: c.maxp || 50 }; }
/* ------------------------------ SOVG'A TIZIMI (QR, quti, baraban, tanga do'koni) ------------------------------ */
function G() { D.fx ||= {}; D.fx._gift ||= { cfg: { coinSom: 20, boxMin: 0, boxHours: 72 }, prizes: [] }; D.fx._gift.cfg ||= {}; D.fx._gift.prizes ||= []; return D.fx._gift; }
const gp = kind => G().prizes.filter(p => p.kind === kind);
const activeGifts = u => ((u && u.gifts) || []).filter(g => !g.used && g.exp > Date.now());
function newCode() {
  const all = new Set(); Object.values(D.users).forEach(u => (u.prizes || []).forEach(p => all.add(p.code)));
  for (let i = 0; i < 200; i++) { const c = String(10000 + crypto.randomInt(90000)); if (!all.has(c)) return c; }
  return String(Date.now()).slice(-5);
}
function addPrize(u, name, hours) { u.prizes ||= []; const p = { id: cid(), name, code: newCode(), exp: Date.now() + (Number(hours) || 72) * 3600000, used: false, createdAt: Date.now() }; u.prizes.push(p); return p; }
// sovrinni foydalanuvchiga berish. Qaytaradi: matn
function grantPrize(u, pr, out) {
  const h = Number(pr.hours) || 72, prod = pr.productId ? D.products.find(p => p.id === Number(pr.productId)) : null;
  u.coins ||= 0; u.gifts ||= [];
  if (pr.type === 'coin') { const n = Math.round(Number(pr.value)) || 0; u.coins += n; return `${n} tanga`; }
  if (pr.type === 'discount' && prod) { const v = Number(pr.value) || 0; u.gifts.push({ id: cid(), type: 'discount', productId: prod.id, value: v, label: `${prod.name} -${v}% chegirma`, exp: Date.now() + h * 3600000 }); return `${prod.name} uchun ${v}% chegirma (keyingi buyurtmangizda)`; }
  if (pr.type === 'free' && prod) { u.gifts.push({ id: cid(), type: 'free', productId: prod.id, label: `${prod.name} (tekin)`, exp: Date.now() + h * 3600000 }); return `${prod.name} tekin (keyingi buyurtmangizga qo'shiladi)`; }
  if (pr.type === 'item') { const p = addPrize(u, pr.name, h); if (out) out.code = p.code; return `${pr.name} (kafeda QR kod bilan olasiz)`; }
  return null;
}
function drawPrize(kind) { const l = gp(kind); if (!l.length) return null; const i = pickW(l.map(p => ({ w: Math.max(1, Number(p.weight) || 1) }))); return l[i]; }
function fxPublic() {
  const o = { coin: coinCfg() };
  FX_KEYS.forEach(k => {
    const c = fx(k); if (!c.on) return;
    if (k === 'wheel') { const wp = gp('wheel'); if (wp.length) o.wheel = { title: c.title, cool: c.cool, prizes: wp.map(p => p.name) }; }
    else if (k === 'box') { if (c.min > 0 && gp('box').length) o.box = { title: 'Sirli quti', min: Number(c.min) }; }
    else if (k === 'shop') { if (gp('shop').length) o.shop = { title: c.title }; }
    else if (k === 'collector') { const cards = c.cards.split('\n').map(x => x.trim()).filter(Boolean); if (cards.length > 1) o.collector = { title: c.title, cards, reward: `${c.rtype === 'coins' ? c.rval + ' tanga' : c.rtype === 'percent' ? c.rval + '% chegirma' : c.rval + ' (tekin)'}` }; }
    else if (k === 'welcome') o.welcome = { coins: c.coins };
    else if (k === 'cashback') o.cashback = { pct: c.pct };
    else if (k === 'loyal') { const p = D.products.find(x => x.id === c.prod); if (p) o.loyal = { need: c.need, name: p.name }; }
    else if (k === 'builder') { const g = parseOpts(c.opts); if (g.length) o.builder = { title: c.title, base: c.base, basePrice: c.basePrice, groups: g }; }
    else if (k === 'auction') o.auction = { title: c.title, running: !!auAct() };
  });
  return o;
}
function fxCheck(k, c) {
  if (!c.on) return '';
  if (k === 'wheel' && !gp('wheel').length) return 'Avval baraban uchun kamida bitta sovrin qo‘shing';
  if (k === 'box') { if (!(c.min > 0)) return 'Buyurtma chegarasini kiriting'; if (!gp('box').length) return 'Avval quti uchun kamida bitta sovrin qo‘shing'; }
  if (k === 'shop' && !gp('shop').length) return 'Avval kamida bitta sovg‘a qo‘shing';
  if (k === 'chest' && !parsePrizes(c.prizes).length) return 'Sovrinlar noto‘g‘ri yozilgan (Nomi | tur | qiymat | ehtimol)';
  if (k === 'mdisc') { if (!c.prods.length) return 'Chegirma uchun kamida bitta mahsulot tanlang'; if (!(c.percent > 0)) return 'Chegirma foizini kiriting'; }
  if (k === 'collector' && c.cards.split('\n').filter(x => x.trim()).length < 2) return 'Kamida 2 ta kartochka yozing';
  if (k === 'collector' && c.rtype === 'free' && !findProdName(c.rval)) return 'Mukofot mahsuloti topilmadi';
  if ((k === 'friends' || k === 'family') && (!parseSet(c.items).length || !(c.price > 0))) return 'Set tarkibi (menyudagi mahsulot nomlari) va narxini to‘g‘ri kiriting';
  if (k === 'loyal' && !c.prod) return 'Tekin mahsulotni tanlang';
  if (k === 'builder' && !parseOpts(c.opts).length) return 'Kamida bitta qo‘shimcha yozing';
  if (k === 'auction' && !c.prods.length) return 'Teskari narx uchun mahsulot tanlang';
  return '';
}
// buyurtma yetkazilganda: keshbek, sodiqlik, kolleksiya
function awardOrder(o) {
  const u = D.users[o.userId]; if (!u || o.awarded) return '';
  o.awarded = true; const msg = [];
  const cb = coinCfg();
  if (o.boxPrize) { const t = grantPrize(u, o.boxPrize); if (t) msg.push('Sirli quti sovg\'asi: ' + t); }
  {
    const n = o.items.reduce((s, i) => { if (i.free) return s; const pr = D.products.find(p => p.id === i.id), pc = pr && pr.cashback > 0 ? pr.cashback : cb.pct; return s + Math.round(i.price * pc / 100 / cb.cv) * i.qty; }, 0);
    if (n > 0) { u.coins = (u.coins || 0) + n; msg.push(`Keshbek: +${n} tanga`); }
  }
  const lo = fx('loyal');
  if (lo.on && lo.prod) {
    u.loyal = (u.loyal || 0) + 1;
    if (u.loyal >= lo.need) { u.loyal = 0; const g = grant(u, { type: 'free', value: (D.products.find(p => p.id === lo.prod) || {}).name }); if (g) msg.push('Sodiqlik sovg‘asi: ' + g); }
  }
  const co = fx('collector');
  if (co.on) {
    const cards = co.cards.split('\n').map(x => x.trim()).filter(Boolean);
    if (cards.length > 1) {
      u.cards ||= []; const c = cards[Math.floor(Math.random() * cards.length)];
      if (!u.cards.includes(c)) u.cards.push(c);
      msg.push(`Kolleksiya kartochkasi: ${c} (${u.cards.filter(x => cards.includes(x)).length}/${cards.length})`);
      if (cards.every(x => u.cards.includes(x))) { u.cards = []; const g = grant(u, { type: co.rtype, value: co.rval }); if (g) msg.push('Kolleksiya tugadi! Mukofot: ' + g); }
    }
  }
  return msg.length ? msg.join('\n') : '';
}
function refundOrder(o) {
  const u = D.users[o.userId]; if (!u || o.refunded) return; o.refunded = true;
  if (o.coinsUsed) u.coins = (u.coins || 0) + o.coinsUsed;
  (u.gifts || []).forEach(g => { if (g.orderId === o.id) { g.used = false; delete g.orderId; } });
  (u.coupons || []).forEach(c => { if (c.orderId === o.id) { c.used = false; delete c.orderId; } });
}
function welcomeGive(rec) {
  const w = fx('welcome');
  if (!w.on || rec.welcomed || rec.role !== 'customer' || (rec.createdAt || 0) < (w.since || 0)) return 0;
  rec.welcomed = true; rec.coins = (rec.coins || 0) + w.coins; return w.coins;
}

/* ------------------------------ API ------------------------------ */
const app = express();
// CORS: Mini App Netlify'da, API Render'da bo'lgani uchun Netlify manziliga ruxsat beriladi.
const ORIGINS = (process.env.ALLOWED_ORIGINS || WEBAPP_URL).split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use((req, res, next) => {
  const o = req.get('origin');
  if (o && ORIGINS.includes(o)) {
    res.set({
      'Access-Control-Allow-Origin': o, 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
      'Access-Control-Max-Age': '86400'
    });
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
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
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/me', auth, (req, res) => {
  res.json({ user: { id: req.user.id, name: req.user.name, role: req.user.role, phone: req.user.phone || '', phone2: req.user.phone2 || '' }, cfg: C(), welcome: req._wel || 0 });
});

app.post('/api/me/phone2', auth, async (req, res) => {
  const p = normPhone((req.body || {}).phone2);
  if (!p) return bad(res, "Raqam noto'g'ri. Format: +998901234567");
  if (p === req.user.phone) return bad(res, "Qo'shimcha raqam Telegram raqamingizdan boshqacha bo'lishi kerak");
  req.user.phone2 = p; await save();
  res.json({ phone2: p });
});

app.get('/api/menu', auth, (req, res) => {
  const products = D.products.map(p => { const o = pubProduct(p); const g = activeGifts(req.user).find(x => x.type === 'discount' && x.productId === p.id); if (g) o.gift = `-${g.value}% chegirma`; return o; });
  const promos = D.promos.filter(p => p.active).map(p => {
    const prod = D.products.find(x => x.id === p.productId);
    return prod ? { id: p.id, title: p.title, percent: p.percent, product: pubProduct(prod) } : null;
  }).filter(Boolean);
  res.json({ products: [...products, ...setProducts()], promos, fx: fxPublic(), me: walletOf(req.user), now: Date.now() });
});

/* ---- Mijoz ---- */
app.post('/api/orders', auth, async (req, res) => {
  const { items, lat, lng, address, phone, note } = req.body || {};
  const ph2 = normPhone((req.body || {}).phone2);
  if (!Array.isArray(items) || !items.length) return bad(res, "Savat bo'sh");
  if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return bad(res, 'Manzilni xaritada belgilang');
  if (!inZone(lat, lng)) return bad(res, 'Bu hududga yetkazib berilmaydi. Faqat ' + C().zones.map(z => z.name).join(' va ') + ' hududlariga.');
  const lines = []; let sub = 0;
  for (const it of items.slice(0, 40)) {
    const q = Math.min(50, Math.max(0, parseInt(it.qty, 10) || 0));
    if (!q) continue;
    if (/^c/.test(String(it.id))) {
      const r = builderPrice(it.opts); if (!r) continue;
      lines.push({ id: String(it.id), name: r.name, qty: q, price: r.price, custom: true }); sub += r.price * q; continue;
    }
    const p = pubById(it.id);
    if (!p) continue;
    const up = p.sf != null ? Math.min(p.final, p.sf) : p.final;
    lines.push({ id: p.id, name: p.name, qty: q, price: up });
    sub += up * q;
  }
  if (!lines.length) return bad(res, 'Mahsulotlar topilmadi');
  // kuponlar va tangalar
  const usr = req.user, used = []; let couponDisc = 0, pctDone = false;
  for (const id of ((req.body || {}).coupons || []).slice(0, 4).map(String)) {
    const c = activeCoupons(usr).find(x => x.id === id && !used.includes(x)); if (!c) continue;
    if (c.kind === 'percent' && !pctDone) { couponDisc = Math.round(sub * c.value / 100); pctDone = true; used.push(c); }
    else if (c.kind === 'free') { const fp = pubById(c.productId); if (fp) { lines.push({ id: fp.id, name: fp.name + ' (tekin)', qty: 1, price: 0, free: true }); used.push(c); } }
  }
  const usedG = [];
  for (const g of activeGifts(usr)) {
    const ln = lines.find(l => l.id === g.productId && !l.free);
    if (g.type === 'discount' && ln) { couponDisc += Math.round(ln.price * ln.qty * g.value / 100); usedG.push(g); }
    else if (g.type === 'free') { const fp = pubById(g.productId); if (fp) { lines.push({ id: fp.id, name: fp.name + ' (tekin)', qty: 1, price: 0, free: true }); usedG.push(g); } }
  }
  let coinsUsed = 0; const cc = coinCfg();
  if ((req.body || {}).useCoins) coinsUsed = Math.max(0, Math.min(usr.coins || 0, Math.floor(Math.floor((sub - couponDisc) * cc.maxp / 100) / cc.cv)));
  const discount = couponDisc + coinsUsed * cc.cv;
  const o = {
    id: ++D.seq.order, userId: req.user.id, userName: req.user.name,
    phone: String(req.user.phone || phone || '').slice(0, 30), items: lines, subtotal: sub,
    delivery: C().deliveryFee, total: Math.max(0, sub - discount) + C().deliveryFee, discount, coinsUsed, lat, lng,
    address: String(address || '').slice(0, 300), note: String(note || '').slice(0, 300),
    status: 'new', courierId: null, createdAt: Date.now(),
    acceptedAt: null, handedAt: null, deliveredAt: null, cancelledAt: null
  };
  used.forEach(c => { c.used = true; c.orderId = o.id; });
  usedG.forEach(g => { g.used = true; g.orderId = o.id; });
  if (ph2) { o.phone2 = ph2; if (!usr.phone2 && ph2 !== usr.phone) usr.phone2 = ph2; }
  const bcf = fx('box'), bmin = bcf.on ? Number(bcf.min) || 0 : 0;
  if (bmin > 0 && sub >= bmin) { const bp = drawPrize('box'); if (bp) { o.boxPrize = { ...bp, hours: bp.hours || bcf.hours }; o.boxOpened = true; } }
  if (coinsUsed) usr.coins -= coinsUsed;
  o.receiptText = createReceipt(o);
  D.orders.push(o);
  await save(true);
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
  o.status = 'cancelled'; o.cancelledAt = Date.now(); refundOrder(o); await save();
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
  const aw = awardOrder(o);
  await save();
  if (aw) notify(o.userId, aw);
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
  const cashback = Math.min(100, Math.max(0, Number(b.cashback) || 0));
  return { name, category, price, discount, cashback, description: String(b.description || '').slice(0, 160), image };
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


/* ---- Maxsus aksiyalar: mijoz ---- */
/* ---- Sovg'a tizimi: mijoz ---- */
app.get('/api/me/prizes', auth, (req, res) => res.json((req.user.prizes || []).slice().reverse().map(p => ({ id: p.id, name: p.name, code: p.code, exp: p.exp, used: !!p.used }))));
app.get('/api/shop', auth, (req, res) => res.json((fx('shop').on ? gp('shop') : []).map(p => ({ id: p.id, name: p.name, cost: Number(p.cost) || 0 }))));
app.post('/api/shop/:id/buy', auth, async (req, res) => {
  if (!fx('shop').on) return bad(res, 'Hozircha yoqilmagan', 404);
  const pr = gp('shop').find(p => p.id === req.params.id); if (!pr) return bad(res, 'Sovg\'a topilmadi', 404);
  const u = req.user, cost = Number(pr.cost) || 0; u.coins ||= 0;
  if (u.coins < cost) return bad(res, `Tanga yetarli emas. Kerak: ${cost} tanga`);
  u.coins -= cost; const out = {}, t = grantPrize(u, { ...pr, type: pr.type || 'item' }, out); await save();
  res.json({ code: out.code || '', text: pr.name, msg: t, me: walletOf(u) });
});
app.post('/api/support', auth, async (req, res) => {
  const t = String((req.body || {}).text || '').trim().slice(0, 1000); if (t.length < 2) return bad(res, 'Xabar yozing');
  const u = req.user, msg = `Yordam so'rovi\nIsm: ${u.name}${u.username ? ' @' + u.username : ''}\nID: ${u.id}\nRaqam: ${u.phone || '-'}${u.phone2 ? ', ' + u.phone2 : ''}\n\n${t}`;
  const to = process.env.SUPPORT_CHAT_ID ? [process.env.SUPPORT_CHAT_ID] : staffIds('admin');
  await Promise.all(to.map(i => bot.telegram.sendMessage(i, msg).catch(() => {})));
  res.json({ ok: true });
});
// omad barabani: admin kiritgan sovrinlar bo'yicha
app.post('/api/fx/wheel', auth, async (req, res) => {
  const wp = gp('wheel'); if (!fx('wheel').on) return bad(res, 'Bu aksiya hozir yoqilmagan'); if (!wp.length) return bad(res, 'Sovrinlar sozlanmagan');
  const u = req.user; u.cd ||= {}; const cool = Number(fx('wheel').cool) || 24;
  const left = (u.cd.wheel || 0) + cool * 3600000 - Date.now();
  if (left > 0) { const m = Math.ceil(left / 60000); return bad(res, `Keyingi urinish ${Math.floor(m / 60)} soat ${m % 60} daqiqadan keyin`); }
  const idx = pickW(wp.map(p => ({ w: Math.max(1, Number(p.weight) || 1) }))), pr = wp[idx], out = {};
  const g = grantPrize(u, pr, out); u.cd.wheel = Date.now(); await save();
  res.json({ idx, text: g ? 'Siz yutdingiz: ' + g : 'Bu safar omad kelmadi. Yana urinib ko\u2018ring!', code: out.code || '', me: walletOf(u) });
});
/* ---- Sovg'a tizimi: admin ---- */
app.get('/api/admin/gift', auth, need('admin'), (req, res) => res.json({ cfg: G().cfg, prizes: G().prizes }));
app.put('/api/admin/gift', auth, need('admin'), async (req, res) => {
  const b = req.body || {}, c = G().cfg;
  c.coinSom = Math.max(1, Math.round(Number(b.coinSom)) || 20); c.boxMin = Math.max(0, Math.round(Number(b.boxMin)) || 0); c.boxHours = Math.max(1, Math.round(Number(b.boxHours)) || 72);
  await save(); res.json(c);
});
app.post('/api/admin/prizes', auth, need('admin'), async (req, res) => {
  const b = req.body || {}, kind = ['wheel', 'box', 'shop'].includes(b.kind) ? b.kind : null, type = ['item', 'discount', 'free', 'coin'].includes(b.type) ? b.type : null;
  const name = String(b.name || '').trim().slice(0, 80); if (!kind || !type || !name) return bad(res, 'Nomi va turini to\'ldiring');
  const productId = Number(b.productId) || 0;
  if ((type === 'discount' || type === 'free') && !D.products.find(p => p.id === productId)) return bad(res, 'Mahsulot ID si topilmadi');
  if (type === 'discount' && !(Number(b.value) > 0 && Number(b.value) <= 100)) return bad(res, 'Chegirma foizini kiriting (1-100)');
  if (type === 'coin' && !(Number(b.value) > 0)) return bad(res, 'Tanga sonini kiriting');
  if (kind === 'shop' && !(Number(b.cost) > 0)) return bad(res, 'Narxini (tanga) kiriting');
  G().prizes.push({ id: cid(), kind, name, type, value: Number(b.value) || 0, productId, hours: Math.max(1, Number(b.hours) || 72), weight: Math.max(1, Number(b.weight) || 1), cost: Math.round(Number(b.cost)) || 0 });
  await save(); res.json({ ok: true });
});
app.delete('/api/admin/prizes/:id', auth, need('admin'), async (req, res) => { G().prizes = G().prizes.filter(p => p.id !== req.params.id); await save(); res.json({ ok: true }); });
function findPrize(code) { code = String(code || '').trim(); for (const u of Object.values(D.users)) { const p = (u.prizes || []).find(x => x.code === code); if (p) return { u, p }; } return null; }
app.post('/api/admin/scan', auth, need('admin'), (req, res) => {
  const f = findPrize((req.body || {}).code); if (!f) return bad(res, 'Bunday kod topilmadi', 404);
  const reason = f.p.used ? 'Bu kod oldin ishlatilgan' : f.p.exp < Date.now() ? 'Muddati tugagan' : '';
  res.json({ valid: !reason, reason, name: f.p.name, userName: f.u.name });
});
app.post('/api/admin/scan/redeem', auth, need('admin'), async (req, res) => {
  const f = findPrize((req.body || {}).code); if (!f) return bad(res, 'Kod topilmadi', 404);
  if (f.p.used || f.p.exp < Date.now()) return bad(res, 'Kod yaroqsiz');
  f.p.used = true; f.p.usedAt = Date.now(); await save();
  notify(f.u.id, `Sovrin berildi: ${f.p.name}`, false); res.json({ ok: true });
});

app.post('/api/fx/:kind', auth, async (req, res) => {
  const k = req.params.kind, u = req.user; if (k !== 'chest') return bad(res, 'Topilmadi', 404);
  const c = fx(k); if (!c.on) return bad(res, 'Bu aksiya hozir yoqilmagan');
  u.coins ||= 0;
  if (u.coins < c.cost) return bad(res, `Tanga yetarli emas. Kerak: ${c.cost} tanga`);
  const pr = parsePrizes(c.prizes); if (!pr.length) return bad(res, 'Sovrinlar sozlanmagan');
  const idx = pickW(pr); u.coins -= c.cost; const g = grant(u, pr[idx]);
  const text = g ? 'Sandiqdan chiqdi: ' + g : 'Sandiq bo‘sh chiqdi, keyingi safar omad!';
  await save();
  res.json({ idx, text, me: walletOf(u) });
});

/* ---- Maxsus aksiyalar: admin ---- */
app.get('/api/admin/fx', auth, need('admin'), (req, res) => {
  const schema = {}, vals = {};
  FX_KEYS.forEach(k => { schema[k] = { t: FXS[k].t, f: FXS[k].f, gift: FXS[k].gift || '' }; vals[k] = fx(k); });
  res.json({ schema, vals, now: Date.now() });
});
app.put('/api/admin/fx/:key', auth, need('admin'), async (req, res) => {
  const k = req.params.key; if (!FXS[k]) return bad(res, 'Topilmadi', 404);
  D.fx ||= {};
  const c = cleanFx(k, req.body || {}, D.fx[k]);
  const er = fxCheck(k, { ...c }); if (er) return bad(res, er);
  D.fx[k] = c; await save(); res.json(fx(k));
});
app.post('/api/admin/fx/auction/:act', auth, need('admin'), async (req, res) => {
  D.fx ||= {}; const c = fx('auction');
  if (req.params.act === 'start') { if (!c.on || !c.prods.length) return bad(res, 'Avval auksionni yoqing va mahsulot tanlang'); D.fx.auction = { ...c, startedAt: Date.now() }; }
  else D.fx.auction = { ...c, startedAt: 0 };
  await save(); res.json(fx('auction'));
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
