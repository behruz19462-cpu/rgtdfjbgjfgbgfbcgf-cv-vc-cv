// Set this to your Render backend URL (no trailing slash).
const API_URL = 'https://rgtdfjbgjfgbgfbcgf-cv-vc-cv.onrender.com';

const I18N = {
  en: { all: 'All', arcade: 'Arcade', puzzle: 'Puzzle', action: 'Action', racing: 'Racing', strategy: 'Strategy', play: 'Play', plays: 'Plays', exit: 'Exit', del: 'Delete', confirm: 'Delete this game?', addGame: 'Add game', title: 'Title', description: 'Short description', category: 'Category', htmlFile: 'Game file (.html, up to 5 MB)', coverFile: 'Cover image (PNG, JPEG or WebP, up to 2 MB)', publish: 'Publish game', published: 'Game published', uploading: 'Uploading…', loading: 'Loading games…', empty: 'No games here yet.', retry: 'Try again', auth: 'Open this app from your Telegram bot. If it is already open, close and reopen it.', forbidden: 'Only the admin can do this.', badHtml: 'Choose an .html game file.', badCover: 'Choose a PNG, JPEG or WebP cover up to 2 MB.', tooLarge: 'The file is larger than 5 MB.', invalid: 'Check the fields and try again.', notFound: 'This game no longer exists.', server: 'Server unavailable. Try again in a minute.' },
  ru: { all: 'Все', arcade: 'Аркады', puzzle: 'Головоломки', action: 'Экшен', racing: 'Гонки', strategy: 'Стратегии', play: 'Играть', plays: 'Запуски', exit: 'Выйти', del: 'Удалить', confirm: 'Удалить эту игру?', addGame: 'Добавить игру', title: 'Название', description: 'Краткое описание', category: 'Категория', htmlFile: 'Файл игры (.html, до 5 МБ)', coverFile: 'Обложка (PNG, JPEG или WebP, до 2 МБ)', publish: 'Опубликовать игру', published: 'Игра опубликована', uploading: 'Загрузка…', loading: 'Загружаем игры…', empty: 'Здесь пока нет игр.', retry: 'Повторить', auth: 'Откройте приложение через бота в Telegram. Если оно уже открыто, перезапустите его.', forbidden: 'Это доступно только администратору.', badHtml: 'Выберите файл игры .html.', badCover: 'Выберите обложку PNG, JPEG или WebP до 2 МБ.', tooLarge: 'Файл больше 5 МБ.', invalid: 'Проверьте поля и повторите.', notFound: 'Этой игры больше нет.', server: 'Сервер недоступен. Повторите через минуту.' },
  uz: { all: 'Barchasi', arcade: 'Arkada', puzzle: 'Boshqotirma', action: 'Jangari', racing: 'Poyga', strategy: 'Strategiya', play: 'O‘ynash', plays: 'O‘yinlar soni', exit: 'Chiqish', del: 'O‘chirish', confirm: 'Bu o‘yin o‘chirilsinmi?', addGame: 'O‘yin qo‘shish', title: 'Nomi', description: 'Qisqa tavsif', category: 'Turkum', htmlFile: 'O‘yin fayli (.html, 5 MB gacha)', coverFile: 'Muqova rasmi (PNG, JPEG yoki WebP, 2 MB gacha)', publish: 'O‘yinni joylash', published: 'O‘yin joylandi', uploading: 'Yuklanmoqda…', loading: 'O‘yinlar yuklanmoqda…', empty: 'Hozircha o‘yinlar yo‘q.', retry: 'Qayta urinish', auth: 'Ilovani Telegram boti orqali oching. Ochiq bo‘lsa, yopib qayta oching.', forbidden: 'Buni faqat administrator qila oladi.', badHtml: '.html o‘yin faylini tanlang.', badCover: '2 MB gacha PNG, JPEG yoki WebP rasm tanlang.', tooLarge: 'Fayl 5 MB dan katta.', invalid: 'Maydonlarni tekshirib, qayta urinib ko‘ring.', notFound: 'Bu o‘yin endi mavjud emas.', server: 'Server ishlamayapti. Bir daqiqadan so‘ng urinib ko‘ring.' }
};

const tg = window.Telegram.WebApp;
const $ = s => document.querySelector(s);
const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

const readLang = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
let lang = readLang() || tg.initDataUnsafe.user?.language_code;
if (!I18N[lang]) lang = 'en';
const state = { games: [], categories: [], isAdmin: false, filter: 'all', status: '', busy: false };
const t = key => I18N[lang][key] || key;

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(API_URL + path, { ...options, headers: { Authorization: `tma ${tg.initData}` } });
  } catch { throw new Error('server'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'server');
  return data;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const setStatus = key => { state.status = key; $('#status').textContent = key ? t(key) : ''; };

function card(game) {
  const play = el('button', { className: 'play', innerHTML: PLAY_ICON, onclick: () => startGame(game) }, t('play'));
  const actions = el('div', { className: 'actions' }, play);
  if (state.isAdmin) {
    const del = el('button', { className: 'ghost', innerHTML: TRASH_ICON, onclick: () => removeGame(game) });
    del.setAttribute('aria-label', t('del'));
    actions.append(del);
  }
  return el('article', { className: 'card' },
    el('img', { src: API_URL + game.cover, alt: '', loading: 'lazy' }),
    el('h2', { textContent: game.title }),
    el('p', { textContent: game.description }),
    el('div', { className: 'meta', innerHTML: PLAY_ICON }, `${t('plays')}: ${game.plays.toLocaleString(lang)}`),
    actions);
}

function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
  $('#adminToggle').hidden = !state.isAdmin;

  const select = $('#adminForm').elements.category;
  const chosen = select.value;
  select.replaceChildren(...state.categories.map(c => new Option(t(c), c)));
  if (chosen) select.value = chosen;

  $('#filters').replaceChildren(...['all', ...state.categories].map(c => {
    const b = el('button', { textContent: t(c), onclick: () => { state.filter = c; setStatus(''); render(); } });
    b.setAttribute('aria-pressed', c === state.filter);
    return b;
  }));
  const list = state.games.filter(g => state.filter === 'all' || g.category === state.filter);
  $('#grid').replaceChildren(...list.map(card));
  setStatus(state.status === 'empty' || (!state.status && !list.length) ? (list.length ? '' : 'empty') : state.status);
}

async function load() {
  $('#retry').hidden = true;
  setStatus('loading');
  try {
    Object.assign(state, await api('/api/games'));
    state.status = '';
    render();
  } catch (e) {
    setStatus(e.message);
    $('#retry').hidden = false;
  }
}

async function startGame(game) {
  if (state.busy) return;
  state.busy = true;
  try {
    const { plays, url } = await api(`/api/games/${game.id}/play`, { method: 'POST' });
    game.plays = plays;
    render();
    $('#playing').textContent = game.title;
    $('#frame').src = API_URL + url;
    $('#player').hidden = false;
    document.body.style.overflow = 'hidden';
    if (tg.isVersionAtLeast('6.1')) tg.BackButton.show();
    if (tg.isVersionAtLeast('7.7')) tg.disableVerticalSwipes();
    if (tg.isVersionAtLeast('8.0')) tg.requestFullscreen();
  } catch (e) {
    tg.isVersionAtLeast('6.2') ? tg.showAlert(t(e.message)) : alert(t(e.message));
  } finally {
    state.busy = false;
  }
}

function exitGame() {
  $('#frame').src = 'about:blank';
  $('#player').hidden = true;
  document.body.style.overflow = '';
  if (tg.isVersionAtLeast('6.1')) tg.BackButton.hide();
  if (tg.isVersionAtLeast('7.7')) tg.enableVerticalSwipes();
  if (tg.isVersionAtLeast('8.0')) tg.exitFullscreen();
}

function removeGame(game) {
  const run = async ok => {
    if (!ok) return;
    try {
      await api(`/api/games/${game.id}`, { method: 'DELETE' });
      state.games = state.games.filter(g => g !== game);
      render();
    } catch (e) { setStatus(e.message); }
  };
  tg.isVersionAtLeast('6.2') ? tg.showConfirm(t('confirm'), run) : run(confirm(t('confirm')));
}

$('#adminToggle').onclick = () => {
  const form = $('#adminForm');
  form.hidden = !form.hidden;
  $('#adminToggle').setAttribute('aria-expanded', !form.hidden);
};

$('#adminForm').onsubmit = async event => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button');
  const body = new FormData(form);
  button.disabled = true;
  setStatus('uploading');
  try {
    state.games.unshift(await api('/api/games', { method: 'POST', body }));
    form.reset();
    form.hidden = true;
    state.filter = 'all';
    state.status = 'published';
    render();
  } catch (e) {
    setStatus(e.message);
  } finally {
    button.disabled = false;
    $('#status').scrollIntoView({ block: 'nearest' });
  }
};

$('#langs').onclick = event => {
  const next = event.target.dataset.lang;
  if (!next) return;
  lang = next;
  try { localStorage.setItem('lang', lang); } catch { /* storage blocked */ }
  render();
};

$('#exit').onclick = exitGame;
$('#retry').onclick = load;
tg.BackButton.onClick(exitGame);
tg.ready();
tg.expand();
if (tg.isVersionAtLeast('6.1')) {
  tg.setHeaderColor('#12101c');
  tg.setBackgroundColor('#12101c');
}
render();
load();
