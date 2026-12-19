'use strict';
const fs = require('fs');
const path = require('path');
const { MongoClient, GridFSBucket, ObjectId } = require('mongodb');

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DIR, 'uploads');
const FILE = path.join(DIR, 'db.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const defaults = () => ({ users: {}, products: [], promos: [], orders: [], settings: {}, fx: {}, seq: { order: 0, product: 0, promo: 0 } });
const starterProducts = () => [
  ['Kola 0.5L', 'Salqin ichimlik', 8000, 0, 'Muzdek va gazlangan'],
  ['Limonli ayron', 'Salqin ichimlik', 12000, 10, 'Yangi limon va yalpiz bilan'],
  ['Cappuccino', 'Issiq ichimlik', 22000, 0, "Quyuq sutli ko'pik"],
  ['Klassik burger', 'Fastfood', 38000, 15, "Mol go'shti, pishloq, yangi sabzavot"],
  ['Lavash', 'Fastfood', 32000, 0, "Tovuq go'shti va sous bilan"],
  ['Sezar salati', 'Yengil taom', 30000, 0, "Tovuq, parmezan, kruton"],
  ['Cheesecake', 'Shirinlik', 26000, 0, 'Nyu-York uslubida']
].map(([name, category, price, discount, description], i) => ({ id: i + 1, name, category, price, discount, description, image: '' }));
const data = defaults();
let client, database, stateCollection, bucket, connected = false;
let writeQueue = Promise.resolve();

function applyState(saved) {
  if (!saved || typeof saved !== 'object') return;
  for (const key of Object.keys(data)) delete data[key];
  Object.assign(data, defaults(), saved);
  data.users ||= {}; data.products ||= []; data.promos ||= []; data.orders ||= []; data.settings ||= {}; data.fx ||= {};
  data.seq = { order: 0, product: 0, promo: 0, ...(data.seq || {}) };
}
function snapshot() { return JSON.parse(JSON.stringify(data)); }

async function connect() {
  const uri = process.env.MONGODB_URI || process.env.MONGODB_URL || process.env.MONGO_URI || process.env.MONGO_URL;
  if (!uri) throw new Error('Render Environment ichida MONGODB_URI topilmadi.');
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000, maxPoolSize: 10, retryWrites: true });
  await client.connect();
  const dbName = process.env.MONGODB_DB || 'focuspizza';
  database = client.db(dbName);
  stateCollection = database.collection('app_state');
  bucket = new GridFSBucket(database, { bucketName: 'uploads' });
  const remote = await stateCollection.findOne({ _id: 'main' });
  if (remote && remote.state) {
    applyState(remote.state);
    console.log('MongoDB: mavjud Focus Pizza ma’lumotlari yuklandi.');
  } else {
    // Birinchi ulanishda avvalgi JSON bazani MongoDB'ga bir martalik ko‘chirish.
    let hadLegacy = false;
    try {
      const legacy = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      applyState(legacy); hadLegacy = true;
      console.log('Eski JSON baza MongoDB uchun topildi; ma’lumotlar ko‘chiriladi.');
    } catch (e) { if (e.code !== 'ENOENT') console.warn('Eski JSON bazani o‘qib bo‘lmadi:', e.message); }
    if (!hadLegacy && !data.products.length) { data.products = starterProducts(); data.seq.product = data.products.length; }
    await stateCollection.replaceOne({ _id: 'main' }, { _id: 'main', state: snapshot(), updatedAt: new Date() }, { upsert: true });
    console.log('MongoDB: yangi Focus Pizza bazasi yaratildi.');
  }
  connected = true;
  return { database: database.databaseName };
}

// Yengil saqlash: ko'p so'rov bo'lsa ham MongoDB'ga 1.5 soniyada bir marta yoziladi.
// save(true) — darhol yozadi (masalan, yangi buyurtma uchun).
let timer = null, dirty = false;
function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!dirty || !connected) return writeQueue;
  dirty = false;
  const state = snapshot();
  writeQueue = writeQueue.then(() => stateCollection.replaceOne(
    { _id: 'main' }, { _id: 'main', state, updatedAt: new Date() }, { upsert: true }
  )).catch(err => { dirty = true; console.error('MongoDB saqlash xatosi:', err.message); });
  return writeQueue;
}
function save(now) {
  if (!connected) return writeQueue;
  dirty = true;
  if (now === true) return flush();
  if (!timer) timer = setTimeout(flush, 1500);
  return Promise.resolve();
}

async function storeImage(buffer, contentType = 'image/jpeg') {
  if (!connected) throw new Error('MongoDB hali ulanmagan.');
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const filename = `${new ObjectId().toString()}.${ext}`;
  const upload = bucket.openUploadStream(filename, { contentType, metadata: { app: 'focus-pizza' } });
  await new Promise((resolve, reject) => { upload.once('error', reject); upload.once('finish', resolve); upload.end(buffer); });
  return `/uploads/${upload.id.toString()}`;
}
function imageStream(id) {
  if (!connected || !ObjectId.isValid(id)) throw new Error('Rasm identifikatori noto‘g‘ri.');
  return bucket.openDownloadStream(new ObjectId(id));
}
async function deleteImage(url) {
  if (!connected || typeof url !== 'string') return false;
  const match = url.match(/^\/uploads\/([a-f\d]{24})$/i);
  if (!match) {
    // Eski versiyadagi lokal fayllar ham tozalansin.
    const name = path.basename(url);
    if (name && name !== '.' && name !== '..') {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, name)); } catch (_) {}
    }
    return false;
  }
  const id = new ObjectId(match[1]);
  try { await bucket.delete(id); return true; } catch (e) { if (e.code !== 'ENOENT') console.warn('Rasmni o‘chirish:', e.message); return false; }
}
async function clearAll() {
  if (!connected) throw new Error('MongoDB ulanmagan.');
  await writeQueue;
  const [orders, products, users, promos, images] = await Promise.all([
    Promise.resolve(data.orders.length), Promise.resolve(data.products.length),
    Promise.resolve(Object.keys(data.users).length), Promise.resolve(data.promos.length),
    database.collection('uploads.files').countDocuments({})
  ]);
  await Promise.all([
    database.collection('uploads.files').deleteMany({}),
    database.collection('uploads.chunks').deleteMany({})
  ]);
  applyState(defaults());
  await stateCollection.replaceOne({ _id: 'main' }, { _id: 'main', state: snapshot(), updatedAt: new Date() }, { upsert: true });
  try { for (const f of fs.readdirSync(UPLOAD_DIR)) fs.unlinkSync(path.join(UPLOAD_DIR, f)); } catch (_) {}
  return { orders, products, users, promos, images };
}
async function close() {
  try { flush(); await writeQueue; } catch (_) {}
  if (client) await client.close();
}
module.exports = { data, DIR, UPLOAD_DIR, connect, save, flush, storeImage, imageStream, deleteImage, clearAll, close, get connected() { return connected; } };
