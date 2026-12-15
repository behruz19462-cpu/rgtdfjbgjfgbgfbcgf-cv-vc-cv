/**
 * Ma'lumotlar qatlami.
 *  - DATABASE_URL = postgres://...  -> PostgreSQL (Supabase, Neon, ...)
 *  - DATABASE_URL = mongodb://... yoki mongodb+srv://... (yoki MONGODB_URI) -> MongoDB Atlas
 *  - DATABASE_URL yo'q -> eski usul: data/db.json fayli (faqat lokal test uchun)
 *
 * Server ichida ma'lumot xotirada (`data`) turadi, har o'zgarishdan keyin `save()` uni
 * bazaga yozadi. Mavjud server kodi o'zgarmaydi. Rasmlar ham bazada saqlanadi.
 */
const fs = require('fs');
const path = require('path');

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(path.join(DIR, 'uploads'), { recursive: true });
const FILE = path.join(DIR, 'db.json');
const DB_URL = (process.env.DATABASE_URL || process.env.MONGODB_URI || '').trim();

const data = { users: {}, products: [], promos: [], orders: [], settings: {}, seq: { order: 0, product: 0, promo: 0 } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------------------------- FAYL (lokal) ---------------------------- */
const fileAdapter = {
  name: 'file',
  async load() { try { return JSON.parse(await fs.promises.readFile(FILE, 'utf8')); } catch (e) { return null; } },
  async write(json) { await fs.promises.writeFile(FILE + '.tmp', json); await fs.promises.rename(FILE + '.tmp', FILE); },
  async putUpload(name, mime, buf) { await fs.promises.writeFile(path.join(DIR, 'uploads', name), buf); },
  async getUpload() { return null; } // fayllarni express.static beradi
};

/* ---------------------------- POSTGRESQL ---------------------------- */
async function pgAdapter(url) {
  const { Pool } = require('pg');
  const local = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);
  const useSsl = process.env.DATABASE_SSL ? process.env.DATABASE_SSL !== 'false' : !local;
  const cleanUrl = url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '');
  const pool = new Pool({
    connectionString: cleanUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 4, connectionTimeoutMillis: 15000, idleTimeoutMillis: 30000
  });
  pool.on('error', e => console.error('PG pool xatosi:', e.message));
  await pool.query(`CREATE TABLE IF NOT EXISTS app_state (
    id INT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS uploads (
    name TEXT PRIMARY KEY, mime TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  return {
    name: 'postgres',
    async load() {
      const r = await pool.query('SELECT data FROM app_state WHERE id = 1');
      return r.rows.length ? r.rows[0].data : null;
    },
    async write(json) {
      await pool.query(
        `INSERT INTO app_state (id, data, updated_at) VALUES (1, $1::jsonb, now())
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`, [json]);
    },
    async putUpload(name, mime, buf) {
      await pool.query(
        `INSERT INTO uploads (name, mime, data) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data`, [name, mime, buf]);
    },
    async getUpload(name) {
      const r = await pool.query('SELECT mime, data FROM uploads WHERE name = $1', [name]);
      return r.rows.length ? { mime: r.rows[0].mime, data: r.rows[0].data } : null;
    }
  };
}

/* ---------------------------- MONGODB ---------------------------- */
async function mongoAdapter(url) {
  const { MongoClient, Binary } = require('mongodb');
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  const mdb = client.db(process.env.DB_NAME || 'cafebot');
  const state = mdb.collection('state');
  const ups = mdb.collection('uploads');
  return {
    name: 'mongodb',
    async load() {
      const d = await state.findOne({ _id: 'main' });
      return d && d.json ? JSON.parse(d.json) : null;
    },
    async write(json) {
      await state.replaceOne({ _id: 'main' }, { json, updatedAt: new Date() }, { upsert: true });
    },
    async putUpload(name, mime, buf) {
      await ups.replaceOne({ _id: name }, { mime, data: new Binary(buf), createdAt: new Date() }, { upsert: true });
    },
    async getUpload(name) {
      const d = await ups.findOne({ _id: name });
      if (!d) return null;
      return { mime: d.mime, data: Buffer.from(d.data.buffer.subarray(0, d.data.length())) };
    }
  };
}

let adapter = fileAdapter;

/* ---------------------------- SAQLASH ---------------------------- */
let timer = null, running = false, dirty = false;
async function persist() {
  if (running) return; // joriy yozuv tugagach, dirty bo'lsa qayta yoziladi
  running = true;
  try {
    while (dirty) { dirty = false; await adapter.write(JSON.stringify(data)); }
  } catch (e) {
    console.error('Bazaga yozishda xatolik:', e.message);
    dirty = true; setTimeout(persist, 5000);
  } finally { running = false; }
}
function save() { dirty = true; clearTimeout(timer); timer = setTimeout(persist, 300); }
async function flush() {
  clearTimeout(timer);
  while (running) await sleep(50);
  dirty = true;
  await persist();
}

/* ---------------------------- ISHGA TUSHIRISH ---------------------------- */
const SEED = [
  ['Kola 0.5L', 'Salqin ichimlik', 8000, 0, 'Muzdek va gazlangan'],
  ['Limonli ayron', 'Salqin ichimlik', 12000, 10, 'Yangi limon va yalpiz bilan'],
  ['Cappuccino', 'Issiq ichimlik', 22000, 0, 'Quyuq sutli ko\'pik'],
  ['Klassik burger', 'Fastfood', 38000, 15, 'Mol go\'shti, pishloq, yangi sabzavot'],
  ['Lavash', 'Fastfood', 32000, 0, 'Tovuq go\'shti va sous bilan'],
  ['Sezar salati', 'Yengil taom', 30000, 0, 'Tovuq, parmezan, kruton'],
  ['Cheesecake', 'Shirinlik', 26000, 0, 'Nyu-York uslubida']
];

async function connect() {
  if (!DB_URL) return fileAdapter;
  if (/^mongodb(\+srv)?:\/\//i.test(DB_URL)) return mongoAdapter(DB_URL);
  if (/^postgres(ql)?:\/\//i.test(DB_URL)) return pgAdapter(DB_URL);
  throw new Error('DATABASE_URL noto\'g\'ri: postgres://... yoki mongodb+srv://... bilan boshlanishi kerak');
}

async function init() {
  let lastErr;
  for (let i = 1; i <= 3; i++) {
    try { adapter = await connect(); lastErr = null; break; }
    catch (e) { lastErr = e; console.error(`Bazaga ulanish (${i}/3) xatosi:`, e.message); if (i < 3) await sleep(3000); }
  }
  if (lastErr) throw lastErr; // jim bo'lib bo'sh bazada ishlab ketmaymiz — ma'lumot ustiga yozib yubormaslik uchun

  let loaded = await adapter.load();
  let migrated = false;

  // Birinchi marta ulanganda: eski db.json va rasmlar bo'lsa, bazaga ko'chiramiz
  if (!loaded && adapter !== fileAdapter) {
    const legacy = await fileAdapter.load();
    if (legacy) {
      loaded = legacy; migrated = true;
      try {
        for (const f of fs.readdirSync(path.join(DIR, 'uploads'))) {
          const m = /\.(png|jpe?g|webp)$/i.exec(f); if (!m) continue;
          const ext = m[1].toLowerCase();
          await adapter.putUpload(f, ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', fs.readFileSync(path.join(DIR, 'uploads', f)));
        }
      } catch (e) { console.error('Eski rasmlarni ko\'chirishda xato:', e.message); }
      console.log('Eski db.json bazaga ko\'chirildi');
    }
  }

  if (loaded) Object.assign(data, loaded);
  else SEED.forEach(([name, category, price, discount, description]) =>
    data.products.push({ id: ++data.seq.product, name, category, price, discount, description, image: '' }));

  if (!loaded || migrated) await adapter.write(JSON.stringify(data));
  console.log(`Ma'lumotlar bazasi: ${adapter.name} · foydalanuvchi ${Object.keys(data.users).length}, mahsulot ${data.products.length}, buyurtma ${data.orders.length}`);
  if (adapter === fileAdapter) console.warn('⚠️ DATABASE_URL berilmagan — ma\'lumotlar faylda saqlanmoqda (Render qayta yonganda o\'chadi!)');
}

process.on('SIGTERM', () => {
  const t = setTimeout(() => process.exit(0), 8000);
  flush().catch(() => {}).finally(() => { clearTimeout(t); process.exit(0); });
});

module.exports = {
  data, save, flush, init, DIR,
  isRemote: () => adapter !== fileAdapter,
  putUpload: (n, m, b) => adapter.putUpload(n, m, b),
  getUpload: n => adapter.getUpload(n)
};
