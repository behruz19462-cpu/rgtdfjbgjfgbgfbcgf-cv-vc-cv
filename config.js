require('dotenv').config();
const e = process.env;
const strip = s => (s || '').replace(/\/$/, '');

const cfg = {
  PORT: e.PORT || 3000,
  BOT_TOKEN: e.BOT_TOKEN,
  MONGO_URI: e.MONGO_URI,
  SUPER: Number(e.SUPER_ADMIN_ID),
  FRONTEND_URL: strip(e.FRONTEND_URL),
  PUBLIC_URL: strip(e.RENDER_EXTERNAL_URL || e.PUBLIC_URL)
};

const required = {
  BOT_TOKEN: cfg.BOT_TOKEN, MONGO_URI: cfg.MONGO_URI,
  SUPER_ADMIN_ID: cfg.SUPER, FRONTEND_URL: cfg.FRONTEND_URL
};
const missing = Object.keys(required).filter(k => !required[k]);
if (missing.length) {
  console.error('ENV yetishmayapti:', missing.join(', '));
  process.exit(1);
}

module.exports = cfg;
