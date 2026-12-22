const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const cfg = require('./config');

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${cfg.R2.accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: cfg.R2.accessKeyId, secretAccessKey: cfg.R2.secretAccessKey }
});

const putObj = (Key, Body, ContentType) =>
  s3.send(new PutObjectCommand({ Bucket: cfg.R2.bucket, Key, Body, ContentType }));

const delObj = Key =>
  Key ? s3.send(new DeleteObjectCommand({ Bucket: cfg.R2.bucket, Key })).catch(() => {}) : null;

const cdn = Key => (Key ? `${cfg.CDN_URL}/${Key}` : null);

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };

module.exports = { putObj, delObj, cdn, EXT };
