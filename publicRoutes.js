const router = require('express').Router();
const { User, Game, getGames, dropGamesCache } = require('./db');
const { auth, wrap } = require('./auth');

// Ochiq: rasm va o'yin fayli (img/iframe sarlavha yubora olmaydi). URL dagi ?v= o'zgarsa kesh yangilanadi.
router.get('/games/:id/image', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('image imageType');
  if (!g || !g.image) return res.sendStatus(404);
  res.set('Content-Type', g.imageType).set('Cache-Control', 'public, max-age=31536000, immutable').send(g.image);
}));
router.get('/games/:id/play', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('html');
  if (!g || !g.html) return res.sendStatus(404);
  res.set('Content-Type', 'text/html; charset=utf-8').set('Cache-Control', 'public, max-age=31536000, immutable').send(g.html);
}));

router.use(auth);

const ser = (g, tid) => ({
  _id: g._id, title: g.title, description: g.description, category: g.category,
  plays: g.plays, likes: g.likes.length, liked: g.likes.includes(tid),
  htmlUrl: `/api/games/${g._id}/play?v=${g.rev}`,
  imageUrl: g.imageType ? `/api/games/${g._id}/image?v=${g.rev}` : null
});

router.get('/me', (req, res) => res.json({
  user: { tid: req.user.tid, name: req.user.name, username: req.user.username, lang: req.user.lang },
  isAdmin: req.isAdmin, isSuper: req.isSuper
}));

router.post('/me/lang', wrap(async (req, res) => {
  const lang = ['en', 'uz', 'ru'].includes(req.body.lang) ? req.body.lang : 'en';
  await User.updateOne({ tid: req.tid }, { lang });
  res.json({ lang });
}));

router.get('/games', wrap(async (req, res) => {
  const games = await getGames();
  res.json({ games: games.map(g => ser(g, req.tid)) });
}));

router.post('/games/:id/count', wrap(async (req, res) => {
  await Game.updateOne({ _id: req.params.id }, { $inc: { plays: 1 } });
  res.json({ ok: true });
}));

router.post('/games/:id/like', wrap(async (req, res) => {
  const g = await Game.findById(req.params.id).select('likes');
  if (!g) return res.status(404).json({ error: 'Not found' });
  const liked = !g.likes.includes(req.tid);
  await Game.updateOne({ _id: g._id }, liked ? { $addToSet: { likes: req.tid } } : { $pull: { likes: req.tid } });
  dropGamesCache();
  res.json({ liked, likes: g.likes.length + (liked ? 1 : -1) });
}));

module.exports = router;
