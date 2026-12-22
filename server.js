const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const cfg = require('./config');
const db = require('./db');
const bot = require('./bot');

const app = express();
app.use(cors({ origin: cfg.FRONTEND_URL }));
app.use(express.json({ limit: '1mb' }));

app.get('/', (_, res) => res.send('Indecwo Hop API ishlayapti ✅'));
app.get('/api/health', (_, res) => res.json({ ok: true }));
app.use('/api/admin', require('./adminRoutes'));
app.use('/api', require('./publicRoutes'));

app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.message === 'Unauthorized' ? 401 : 400).json({ error: err.message || 'Error' });
});

(async () => {
  await db.connect();
  const secret = crypto.createHash('sha256').update(cfg.BOT_TOKEN).digest('hex').slice(0, 32);
  const hookPath = `/webhook/${secret}`;
  app.post(hookPath, bot.webhookCallback(hookPath));

  app.listen(cfg.PORT, async () => {
    console.log('Server on', cfg.PORT);
    if (cfg.PUBLIC_URL) {
      try {
        await bot.telegram.setWebhook(cfg.PUBLIC_URL + hookPath);
        await bot.telegram.setChatMenuButton({ menuButton: { type: 'web_app', text: '🎮 Play', web_app: { url: cfg.FRONTEND_URL } } });
        console.log('Webhook set');
      } catch (e) { console.error('Webhook error', e.message); }
    } else {
      console.log("RENDER_EXTERNAL_URL yo'q — long polling");
      bot.launch();
    }
  });
})();
