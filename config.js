require('dotenv').config();
const e = process.env;
const strip = s => (s || '').replace(/\/$/, '');

const cfg = {
  PORT: e.PORT || 3000,
  BOT_TOKEN: e.BOT_TOKEN,
  MONGO_URI: e.MONGO_URI,
  SUPER: Number(e.SUPER_ADMIN_ID),
  FRONTEND_URL: strip(e.FRONTEND_URL),
  CDN_URL: strip(e.CDN_URL),
  PUBLIC_URL: strip(e.RENDER_EXTERNAL_URL || e.PUBLIC_URL),
  R2: {
    accountId: e.R2_ACCOUNT_ID,
    accessKeyId: e.R2_ACCESS_KEY_ID,
    secretAccessKey: e.R2_SECRET_ACCESS_KEY,
    bucket: e.R2_BUCKET
  }
};

const required = {
  BOT_TOKEN: cfg.BOT_TOKEN, MONGO_URI: cfg.MONGO_URI, SUPER_ADMIN_ID: cfg.SUPER,
  FRONTEND_URL: cfg.FRONTEND_URL, CDN_URL: cfg.CDN_URL,
  R2_ACCOUNT_ID: cfg.R2.accountId, R2_ACCESS_KEY_ID: cfg.R2.accessKeyId,
  R2_SECRET_ACCESS_KEY: cfg.R2.secretAccessKey, R2_BUCKET: cfg.R2.bucket
};
const missing = Object.keys(required).filter(k => !required[k]);
if (missing.length) {
  console.error('ENV yetishmayapti:', missing.join(', '));
  process.exit(1);
}

module.exports = cfg;
