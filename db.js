const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  tid: { type: Number, unique: true, index: true }, name: String, username: String,
  lang: { type: String, default: 'en' }, lastSeen: Date
}, { timestamps: true });
const adminSchema = new mongoose.Schema({
  tid: { type: Number, unique: true, index: true }, addedBy: Number
}, { timestamps: true });
const gameSchema = new mongoose.Schema({
  title: String, description: { type: String, default: '' },
  category: { type: String, default: 'other' }, html: Buffer, image: Buffer, imageType: String,
  plays: { type: Number, default: 0 }, likes: { type: [Number], default: [] }
}, { timestamps: true });

const User = mongoose.models.User || mongoose.model('User', userSchema);
const Admin = mongoose.models.Admin || mongoose.model('Admin', adminSchema);
const Game = mongoose.models.Game || mongoose.model('Game', gameSchema);

async function connectDB(uri) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  await mongoose.connect(uri, { maxPoolSize: 10, minPoolSize: 1, serverSelectionTimeoutMS: 10000 });
  console.log('MongoDB connected');
  return mongoose.connection;
}
module.exports = { mongoose, User, Admin, Game, connectDB };
