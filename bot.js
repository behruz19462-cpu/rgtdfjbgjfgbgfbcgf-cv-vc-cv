const { Telegraf, Markup } = require('telegraf');
const cfg = require('./config');
const { guessLang } = require('./auth');

const bot = new Telegraf(cfg.BOT_TOKEN);

const WELCOME = {
  en: '🎮 Welcome to Indecwo Hop! Tap the button and play games instantly.',
  uz: "🎮 Indecwo Hop'ga xush kelibsiz! Tugmani bosing va o'yinlarni darhol o'ynang.",
  ru: '🎮 Добро пожаловать в Indecwo Hop! Нажмите кнопку и играйте сразу.'
};
const BTN = { en: '🎮 Play', uz: "🎮 O'ynash", ru: '🎮 Играть' };

bot.start(ctx => {
  const l = guessLang(ctx.from && ctx.from.language_code);
  return ctx.reply(WELCOME[l], Markup.inlineKeyboard([Markup.button.webApp(BTN[l], cfg.FRONTEND_URL)]));
});
bot.catch(err => console.error('Bot error', err.message));

module.exports = bot;
