// Set this to your Render backend URL (no trailing slash).
const API_URL = 'https://YOUR-SERVICE.onrender.com';

const I18N = {
  en: { all: 'All', arcade: 'Arcade', puzzle: 'Puzzle', action: 'Action', racing: 'Racing', strategy: 'Strategy', play: 'Play', plays: 'Plays', exit: 'Exit', del: 'Delete', confirm: 'Delete this game?', addGame: 'Add game', title: 'Title', description: 'Short description', category: 'Category', htmlFile: 'Game file (.html, up to 5 MB)', coverFile: 'Cover image (PNG, JPEG or WebP, up to 2 MB)', publish: 'Publish game', published: 'Game published', uploading: 'Uploading…', loading: 'Loading games…', empty: 'No games here yet.', retry: 'Try again', auth: 'Open this app from your Telegram bot. If it is already open, close and reopen it.', forbidden: 'Only the admin can do this.', badHtml: 'Choose an .html game file.', badCover: 'Choose a PNG, JPEG or WebP cover up to 2 MB.', tooLarge: 'The file is larger than 5 MB.', invalid: 'Check the fields and try again.', notFound: 'This game no longer exists.', server: 'Server unavailable. Try again in a minute.' },
  ru: { all: 'Все', arcade: 'Аркады', puzzle: 'Головоломки', action: 'Экшен', racing: 'Гонки', strategy: 'Стратегии', play: 'Играть', plays: 'Запуски', exit: 'Выйти', del: 'Удалить', confirm: 'Удалить эту игру?', addGame: 'Добавить игру', title: 'Название', description: 'Краткое описание', category: 'Категория', htmlFile: 'Файл игры (.html, до 5 МБ)', coverFile: 'Обложка (PNG, JPEG или WebP, до 2 МБ)', publish: 'Опубликовать игру', published: 'Игра опубликована', uploading: 'Загрузка…', loading: 'Загружаем игры…', empty: 'Здесь пока нет игр.', retry: 'Повторить', auth: 'Откройте приложение через бота в Telegram. Если оно уже открыто, перезапустите его.', forbidden: 'Это доступно только администратору.', badHtml: 'Выберите файл игры .html.', badCover: 'Выберите обложку PNG, JPEG или WebP до 2 МБ.', tooLarge: 'Файл больше 5 МБ.', invalid: 'Проверьте поля и повторите.', notFound: 'Этой игры больше нет.', server: 'Сервер недоступен. Повторите через минуту.' },
  uz: { all: 'Barchasi', arcade: 'Arkada', puzzle: 'Boshqotirma', action: 'Jangari', racing: 'Poyga', strategy: 'Strategiya', play: 'O‘ynash', plays: 'O‘yinlar soni', exit: 'Chiqish', del: 'O‘chirish', confirm: 'Bu o‘yin o‘chirilsinmi?', addGame: 'O‘yin qo‘shish', title: 'Nomi', description: 'Qisqa tavsif', category: 'Turkum', htmlFile: 'O‘yin fayli (.html, 5 MB gacha)', coverFile: 'Muqova rasmi (PNG, JPEG yoki WebP, 2 MB gacha)', publish: 'O‘yinni joylash', published: 'O‘yin joylandi', uploading: 'Yuklanmoqda…', loading: 'O‘yinlar yuklanmoqda…', empty: 'Hozircha o‘yinlar yo‘q.', retry: 'Qayta urinish', auth: 'Ilovani Telegram boti orqali oching. Ochiq bo‘lsa, yopib qayta oching.', forbidden: 'Buni faqat administrator qila oladi.', badHtml: '.html o‘yin faylini tanlang.', badCover: '2 MB gacha PNG, JPEG yoki WebP rasm tanlang.', tooLarge: 'Fayl 5 MB dan katta.', invalid: 'Maydonlarni tekshirib, qayta urinib ko‘ring.', notFound: 'Bu o‘yin endi mavjud emas.', server: 'Server ishlamayapti. Bir daqiqadan so‘ng urinib ko‘ring.' }
};

const EXTRA = {
  en: { share: 'Share', invite: 'come and play!', fav: 'Favorites', games: 'Games', profile: 'Profile', guest: 'Player', played: 'Games tried', launches: 'Launches', recent: 'Recently played', noRecent: 'You have not played yet.', settings: 'Settings', language: 'Language', light: 'Light theme', vibro: 'Vibration' },
  ru: { share: 'Поделиться', invite: 'заходи поиграть!', fav: 'Избранное', games: 'Игры', profile: 'Профиль', guest: 'Игрок', played: 'Игр опробовано', launches: 'Запуски', recent: 'Недавние игры', noRecent: 'Вы ещё не играли.', settings: 'Настройки', language: 'Язык', light: 'Светлая тема', vibro: 'Вибрация' },
  uz: { share: 'Ulashish', invite: 'keling, o‘ynab ko‘ring!', fav: 'Sevimlilar', games: 'O‘yinlar', profile: 'Profil', guest: 'O‘yinchi', played: 'O‘ynalgan o‘yinlar', launches: 'Ishga tushirishlar', recent: 'Oxirgi o‘yinlar', noRecent: 'Siz hali o‘ynamadingiz.', settings: 'Sozlamalar', language: 'Til', light: 'Yorug‘ mavzu', vibro: 'Tebranish' }
};
for (const k in EXTRA) Object.assign(I18N[k], EXTRA[k]);

const tg = window.Telegram.WebApp;
const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 12v8h14v-8"/></svg>';
const HEART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-8-5-8-11a4.5 4.5 0 018-3 4.5 4.5 0 018 3c0 6-8 11-8 11z"/></svg>';
const $ = s => document.querySelector(s);
const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

const readLang = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
let lang = readLang() || tg.initDataUnsafe.user?.language_code;
if (!I18N[lang]) lang = 'en';
const state = { games: [], categories: [], isAdmin: false, filter: 'all', view: 'games', me: null, status: '', busy: false };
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

const store = (key, value) => {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage blocked */ }
  return null;
};
const favs = new Set(store('favs') || []);
let theme = store('theme') || 'dark';
let vibro = store('vibro') !== false;
const buzz = () => { if (vibro && tg.isVersionAtLeast('6.1')) tg.HapticFeedback.impactOccurred('light'); };

function share(game) {
  buzz();
  const url = `${API_URL}/share/${game.id}`, text = `${game.title}: ${t('invite')}`;
  const viaTelegram = () => tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`);
  if (!navigator.share) return viaTelegram();
  navigator.share({ title: game.title, text, url }).catch(e => { if (e.name !== 'AbortError') viaTelegram(); });
}

function iconButton(icon, label, onclick, className = 'icon') {
  const b = el('button', { type: 'button', className, innerHTML: icon, onclick });
  b.setAttribute('aria-label', label);
  return b;
}

function card(game) {
  const fav = iconButton(HEART_ICON, t('fav'), () => {
    favs.has(game.id) ? favs.delete(game.id) : favs.add(game.id);
    store('favs', [...favs]);
    buzz();
    render();
  }, 'heart');
  fav.setAttribute('aria-pressed', favs.has(game.id));
  const play = el('button', { className: 'play', innerHTML: PLAY_ICON, onclick: () => startGame(game) }, t('play'));
  const actions = el('div', { className: 'actions' }, play, iconButton(SHARE_ICON, t('share'), () => share(game)));
  if (state.isAdmin) actions.append(iconButton(TRASH_ICON, t('del'), () => removeGame(game), 'icon danger'));
  return el('article', { className: 'card' },
    el('div', { className: 'cover' }, el('img', { src: API_URL + game.cover, alt: '', loading: 'lazy' }), fav),
    el('h2', { textContent: game.title }),
    el('p', { textContent: game.description }),
    el('small', { textContent: `${t('plays')}: ${game.plays.toLocaleString(lang)}` }),
    actions);
}

function renderProfile() {
  const user = tg.initDataUnsafe.user || {};
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || t('guest');
  const avatar = user.photo_url ? el('img', { src: user.photo_url, alt: '' }) : el('span', { textContent: name[0] });
  $('#who').replaceChildren(avatar, el('div', {},
    el('h2', { textContent: name }), el('small', { textContent: user.username ? `@${user.username}` : '' })));
  const me = state.me || { games: 0, launches: 0, recent: [] };
  $('#stats').replaceChildren(...[['played', me.games], ['launches', me.launches], ['fav', state.games.filter(g => favs.has(g.id)).length]]
    .map(([key, n]) => el('div', {}, el('b', { textContent: n }), el('small', { textContent: t(key) }))));
  const recent = me.recent.map(id => state.games.find(g => g.id === id)).filter(Boolean);
  $('#recent').replaceChildren(...(recent.length
    ? recent.map(g => el('button', { className: 'ghost row', innerHTML: PLAY_ICON, onclick: () => startGame(g) }, g.title))
    : [el('small', { textContent: t('noRecent') })]));
  $('#lang').value = lang;
  $('#theme').checked = theme === 'light';
  $('#vibro').checked = vibro;
}

function render() {
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = theme;
  if (tg.isVersionAtLeast('6.1')) {
    const bg = theme === 'light' ? '#eef0ff' : '#1b1f4b';
    tg.setHeaderColor(bg);
    tg.setBackgroundColor(bg);
  }
  document.querySelectorAll('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === state.view));
  $('#gamesView').hidden = state.view !== 'games';
  $('#profileView').hidden = state.view !== 'profile';
  $('#adminBox').hidden = !state.isAdmin;

  const select = $('#adminForm').elements.category;
  const chosen = select.value;
  select.replaceChildren(...state.categories.map(c => new Option(t(c), c)));
  if (chosen) select.value = chosen;

  $('#filters').replaceChildren(...['all', 'fav', ...state.categories].map(c => {
    const b = el('button', { textContent: t(c), onclick: () => { state.filter = c; setStatus(''); render(); } });
    b.setAttribute('aria-pressed', c === state.filter);
    return b;
  }));
  const list = state.games.filter(g => state.filter === 'all' || (state.filter === 'fav' ? favs.has(g.id) : g.category === state.filter));
  $('#grid').replaceChildren(...list.map(card));
  $('#none').hidden = list.length > 0 || !state.categories.length;
  renderProfile();
  setStatus(state.status);
}

const loadMe = () => api('/api/me').then(me => { state.me = me; renderProfile(); }).catch(() => {});

async function load() {
  $('#retry').hidden = true;
  setStatus('loading');
  try {
    Object.assign(state, await api('/api/games'));
    state.status = '';
    render();
    loadMe();
    openStartGame();
  } catch (e) {
    $('#player').hidden = true;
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
    loadMe();
    buzz();
    $('#playing').textContent = game.title;
    $('#frame').src = API_URL + url;
    $('#player').hidden = false;
    document.body.style.overflow = 'hidden';
    if (tg.isVersionAtLeast('6.1')) tg.BackButton.show();
    if (tg.isVersionAtLeast('7.7')) tg.disableVerticalSwipes();
    if (tg.isVersionAtLeast('8.0')) tg.requestFullscreen();
  } catch (e) {
    $('#player').hidden = true;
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

$('#lang').onchange = e => {
  lang = e.target.value;
  try { localStorage.setItem('lang', lang); } catch { /* storage blocked */ }
  render();
};
$('#theme').onchange = e => { theme = e.target.checked ? 'light' : 'dark'; store('theme', theme); render(); };
$('#vibro').onchange = e => { vibro = e.target.checked; store('vibro', vibro); buzz(); };
document.querySelectorAll('[data-view]').forEach(b => {
  b.onclick = () => { state.view = b.dataset.view; setStatus(''); buzz(); render(); scrollTo(0, 0); };
});

// Deep link: ?startapp=<gameId> opens that game directly
let startId = tg.initDataUnsafe.start_param;
if (startId) $('#player').hidden = false;
function openStartGame() {
  if (!startId) return;
  const game = state.games.find(g => g.id === startId);
  startId = null;
  if (game && !$('#player').hidden) return startGame(game);
  $('#player').hidden = true;
  if (!game) setStatus('notFound');
}

$('#exit').onclick = exitGame;
$('#retry').onclick = load;
tg.BackButton.onClick(exitGame);
tg.ready();
tg.expand();
render();
load();
