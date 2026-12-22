const mongoose = require('mongoose');
const cfg = require('./config');

const User = mongoose.model('User', new mongoose.Schema({
  tid: { type: Number, unique: true, index: true },
  name: String,
  username: String,
  lang: { type: String, default: 'en' },
  lastSeen: Date
}, { timestamps: true }));

const Admin = mongoose.model('Admin', new mongoose.Schema({
  tid: { type: Number, unique: true, index: true },
  addedBy: Number
}, { timestamps: true }));

const Game = mongoose.model('Game', new mongoose.Schema({
  title: String,
  description: { type: String, default: '' },
  category: { type: String, default: 'other' },
  html: Buffer,        // o'yin fayli (MongoDB ichida)
  image: Buffer,       // muqova rasm
  imageType: String,
  rev: { type: Number, default: () => Date.now() },  // fayl o'zgarganda yangilanadi (kesh uchun)
  plays: { type: Number, default: 0 },
  likes: { type: [Number], default: [] }
}, { timestamps: true }));

// O'yinlar ro'yxati 30 soniya xotirada turadi (bazaga yuk kamayadi)
let cache = null, cacheAt = 0;
async function getGames() {
  if (!cache || Date.now() - cacheAt > 30000) {
    cache = await Game.find().select('-html -image').sort({ createdAt: -1 }).lean();
    cacheAt = Date.now();
  }
  return cache;
}
const dropGamesCache = () => { cache = null; };

const connect = () => mongoose.connect(cfg.MONGO_URI);

module.exports = { connect, User, Admin, Game, getGames, dropGamesCache };
