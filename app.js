// 回答回数の上限。難易度の調整はここを変える。
const MAX_GUESSES = 10;
// 真剣モードの、1回あたりの制限時間(秒)
const TIME_LIMIT = 30;
// これより多い人数は、一致した名前以外を折りたたむ。
const FOLD_AT = 8;
// 投稿文に載せるハッシュタグと公開先URL(公開したらURLを入れる)
const SHARE_TAG = '#アイマス楽曲当てクイズ';
const SHARE_URL = 'https://famiellie.github.io/imas-song-quiz/';
// カスタム設定の保存先
const STORE = 'imas-quiz-settings';
// 今日の1曲: 進み具合と、最後に選んだ遊び方の保存先
const DAILY_STORE = 'imas-quiz-daily';
const DAILY_BRAND_STORE = 'imas-quiz-daily-brand';
const MODE_STORE = 'imas-quiz-mode';

const SONGS = window.SONGS;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// 検索用の正規化: 全半角、大小文字、カタカナ→ひらがな、空白と記号を無視
const norm = (s) => {
  const base = s.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return base.replace(/[^\p{L}\p{N}]/gu, '') || base.trim();
};
// オーバーランクの判定: 記号と仮名の種類は区別する。全半角、大小文字、空白、
// 打ち分けにくい引用符と波ダッシュの違いだけは無視する
const exact = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/〜/g, '~');
const index = SONGS.map((s) => ({ s, title: norm(s.title), kana: norm(s.kana), exact: exact(s.title) }));

const BRANDS = ['765AS', 'シンデレラガールズ', 'ミリオンライブ！', 'SideM', 'シャイニーカラーズ',
  '学園アイドルマスター', 'vα-liv', '876・961・その他', '合同'].filter((b) => SONGS.some((s) => s.brand === b));
const HINTS = [['singers', '歌唱'], ['year', '初出年'], ['brand', 'ブランド'], ['composers', '作曲'], ['lyricists', '作詞']];
const YEARS = [...new Set(SONGS.map((s) => s.year))].sort((a, b) => a - b);
const [FIRST, LAST] = [YEARS[0], YEARS[YEARS.length - 1]];

// --- カスタム設定 ---
// 除外・非表示の側を保存するので、ブランドや年が増えても初期状態は「全部入り」になる
const initial = () => ({ offBrands: [], offHints: [], from: null, to: null, overrank: false, beginner: false, serious: false, noradio: false, unit: false });
function loadSettings() {
  const s = initial();
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    if (Array.isArray(saved.offBrands)) s.offBrands = saved.offBrands.filter((b) => BRANDS.includes(b));
    if (Array.isArray(saved.offHints)) s.offHints = saved.offHints.filter((h) => HINTS.some(([k]) => k === h));
    if (YEARS.includes(saved.from)) s.from = saved.from;
    if (YEARS.includes(saved.to)) s.to = saved.to;
    for (const key of ['overrank', 'beginner', 'serious', 'noradio', 'unit']) s[key] = saved[key] === true;
  } catch { /* 保存が使えない環境では初期設定で遊ぶ */ }
  return s;
}
let settings = loadSettings();
const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* 保存できなくても続行 */ } };

// アイドル以外(プロデューサー、社長など。音無小鳥は残す: ユーザー指定)。今日の1曲では、これらが歌う曲を出さない
const NON_IDOLS = new Set(['プロデューサー', 'プロデューサー（ぷちます）', '高木順二朗', '山村賢', '齋藤孝司']);
// 多人数の曲: 9人以上か、全体曲
// 上級者モード: 歌唱が9人以上の曲は、歌唱ヒントで名前を出さず「多人数歌唱曲」の1項目にまとめる。
// 大人数の曲を回答してアイドルを絞り込む攻め方を縛るための難易度調整(ユーザー指定)
const CROWD = 9;
const singersOf = (song) => (settings.unit && song.singers.length >= CROWD ? ['多人数歌唱曲'] : song.singers);
// 比べる相手(正解)の歌唱。回答した曲が少人数なら、正解が多人数でも本当の名前と比べる。
// 例: 正解が15人曲で、回答に正解のメンバーが入っていれば、その名前は一致(全体は一部一致)になる(ユーザー指定)
const answerSingersFor = (song) => (settings.unit && song.singers.length < CROWD ? answer.singers : singersOf(answer));
const hintValue = (song, key) => (key === 'singers' ? singersOf(song) : song[key]);
const pool = () => SONGS.filter((s) => !settings.offBrands.includes(s.brand)
  && s.year >= (settings.from ?? FIRST) && s.year <= (settings.to ?? LAST)
  && !(settings.noradio && s.radio)
  && !(settings.idolonly && s.singers.some((n) => NON_IDOLS.has(n))));
const shows = (key) => !settings.offHints.includes(key);

const MODES = [['beginner', '初心者モード'], ['unit', '上級者モード'], ['serious', '真剣モード'], ['overrank', 'オーバーランクモード'],
  ['noradio', 'ラジオ楽曲除外']];
const modes = () => MODES.filter(([key]) => settings[key]).map(([, label]) => label);

// 既定から変えた条件の説明(画面の見出しと投稿文に使う)
function conditions() {
  const list = [];
  const on = BRANDS.filter((b) => !settings.offBrands.includes(b));
  if (!on.length) list.push('ブランド未選択');
  else if (settings.offBrands.length) {
    list.push(on.length <= settings.offBrands.length ? `${on.join('・')}のみ` : `${settings.offBrands.join('・')}なし`);
  }
  if (settings.from || settings.to) list.push(`${settings.from ?? FIRST}〜${settings.to ?? LAST}年`);
  const off = HINTS.filter(([k]) => !shows(k)).map(([, label]) => label);
  if (off.length) list.push(`${off.join('・')}ヒントなし`);
  return list;
}

function drawSettings() {
  const check = (label, on, change) => {
    const box = el('input', { type: 'checkbox', checked: on });
    box.addEventListener('change', () => change(box.checked, box));
    return el('label', {}, box, ` ${label}`);
  };
  const toggle = (list, value, on) => (on ? list.filter((v) => v !== value) : [...list, value]);
  $('brands').replaceChildren(...BRANDS.map((b) => check(b, !settings.offBrands.includes(b),
    (on) => apply({ offBrands: toggle(settings.offBrands, b, on) }))));
  $('hints').replaceChildren(...HINTS.map(([key, label]) => check(label, shows(key), (on, box) => {
    // ヒントは最低1つ残す
    if (!on && settings.offHints.length >= HINTS.length - 1) box.checked = true;
    else apply({ offHints: toggle(settings.offHints, key, on) });
  })));
  for (const [id, fallback] of [['from', FIRST], ['to', LAST]]) {
    $(id).replaceChildren(...YEARS.map((y) => el('option', { value: y, textContent: y })));
    $(id).value = settings[id] ?? fallback;
  }
  for (const [key] of MODES) $(key).checked = settings[key];
  const summary = [...modes(), ...conditions()];
  $('summary').textContent = summary.length ? `(${summary.join('／')})` : '';
}

function apply(change) {
  settings = { ...settings, ...change };
  saveSettings();
  drawSettings();
  reset();
}

// 年の範囲が逆転したら、もう片方を合わせる
function applyYear(id, value) {
  const next = { from: settings.from ?? FIRST, to: settings.to ?? LAST, [id]: value };
  if (next.from > next.to) next[id === 'from' ? 'to' : 'from'] = value;
  apply({ from: next.from === FIRST ? null : next.from, to: next.to === LAST ? null : next.to });
}

// --- 今日の1曲 ---
// 全員が同じ日に同じ曲。設定はいつも初期設定で、カスタムは使わない
let daily = false, restoring = false, rand = Math.random;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
// 表示用の日付(例: 12/04)
const shortDate = (date) => date.slice(5).replace('-', '/');
// 日付から決まる乱数(同じ日付なら、誰が開いても同じ並び)
function seeded(text) {
  let h = 1779033703 ^ text.length;
  for (const c of text) { h = Math.imul(h ^ c.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
let record = null;
// 今日の1曲の出題範囲。ブランドごとに別の1曲が出る
const DAILY_BRANDS = [['all', '全ブランド'], ['765AS', '765AS'], ['シンデレラガールズ', 'シンデレラ'], ['ミリオンライブ！', 'ミリオン'],
  ['SideM', 'SideM'], ['シャイニーカラーズ', 'シャニマス'], ['学園アイドルマスター', '学マス']];
let dailyBrand = 'all';
try { const b = localStorage.getItem(DAILY_BRAND_STORE); if (DAILY_BRANDS.some(([k]) => k === b)) dailyBrand = b; } catch { /* 続行 */ }
const dailyLabel = () => DAILY_BRANDS.find(([k]) => k === dailyBrand)[1];
const recordKey = () => `${DAILY_STORE}:${dailyBrand}`;
// 今日の1曲のルール: 真剣モード、回答上限なし、ラジオ曲とアイドル以外が歌う曲は出さない
const dailySettings = () => ({ ...initial(), beginner: true, serious: true, noradio: true, idolonly: true,
  offBrands: dailyBrand === 'all' ? [] : BRANDS.filter((b) => b !== dailyBrand) });
function loadRecord() {
  try {
    const saved = JSON.parse(localStorage.getItem(recordKey()));
    if (saved && saved.date === today() && Array.isArray(saved.ids)) return saved;
  } catch { /* 保存が使えない環境では毎回最初から */ }
  return { date: today(), started: false, ids: [], gaveup: false };
}
function saveRecord() {
  if (!daily || restoring) return;
  record = { ...record, ids: [...guessed] };
  try { localStorage.setItem(recordKey(), JSON.stringify(record)); } catch { /* 保存できなくても続行 */ }
}

function setMode(next) {
  daily = next;
  try { localStorage.setItem(MODE_STORE, daily ? 'daily' : 'free'); } catch { /* 続行 */ }
  // 今日の1曲の間は初期設定で遊ぶ。カスタムの保存内容はそのまま残す
  settings = daily ? dailySettings() : loadSettings();
  $('mode-daily').setAttribute('aria-pressed', daily);
  $('mode-free').setAttribute('aria-pressed', !daily);
  $('custom').hidden = daily;
  $('reset').hidden = daily;
  $('daily-info').hidden = !daily;
  $('daily-brands').hidden = !daily;
  $('daily-brands').replaceChildren(...DAILY_BRANDS.map(([key, label]) => {
    const b = el('button', { type: 'button', textContent: label });
    b.setAttribute('aria-pressed', key === dailyBrand);
    b.addEventListener('click', () => {
      if (key === dailyBrand) return;
      dailyBrand = key;
      try { localStorage.setItem(DAILY_BRAND_STORE, key); } catch { /* 続行 */ }
      setMode(true);
    });
    return b;
  }));
  $('daily-info').textContent = `${shortDate(today())} ${dailyLabel()}。全員に同じ1曲が出ます。日本時間の0時に変わります。`
    + 'ルール: 1回の回答は30秒以内。時間切れになると、適当な曲が自動で回答されます。回答回数は無制限。ラジオ番組の曲と、アイドル以外が歌う曲は出ません。';
  drawSettings();
  reset();
}

// 1回ごとの判定(結果の絵文字に使う)
function states(song) {
  const yearState = song.year === answer.year ? 'hit' : '';
  return {
    singers: listState(singersOf(song), answerSingersFor(song)), year: yearState,
    brand: song.brand === answer.brand ? 'hit' : '',
    composers: listState(song.composers, answer.composers), lyricists: listState(song.lyricists, answer.lyricists),
  };
}
const grid = () => [...guessed].map((id) => {
  const s = states(SONGS.find((x) => x.id === id));
  return HINTS.map(([key]) => (s[key] === 'hit' ? '🟩' : s[key] === 'part' ? '🟨' : '⬛')).join('');
}).join('\n');

// --- ゲーム本体 ---
let answer, sample, guessed, over, matches = [], active = 0, ticking = 0, deadline = 0;

function reset() {
  rand = daily ? seeded(`imas-quiz:${today()}:${dailyBrand}`) : Math.random;
  const candidates = pool();
  answer = candidates[Math.floor(rand() * candidates.length)];
  guessed = new Set();
  over = !answer;
  $('guesses').replaceChildren();
  $('result').replaceChildren();
  $('q').value = '';
  $('q').disabled = over;
  $('q').placeholder = settings.overrank ? '曲名を正確に入力してEnter' : '曲名を入力(ひらがな可)';
  closeSuggest();
  updateCount();
  stopTimer();
  sample = answer ? pickSample() : null;
  // 開始を押すまで、0曲目を出さず、入力と降参もできない。真剣モードの時間もそこから進む
  $('start').hidden = !answer;
  $('q').disabled = true;
  $('giveup').disabled = true;
  notify(answer ? '' : 'この条件に当てはまる曲がありません。カスタムの条件を広げてください。');
  if (daily && answer) restore();
}

// 今日の1曲: 途中まで遊んだ記録があれば、そこから再開する
function restore() {
  record = loadRecord();
  if (!record.started) return;
  restoring = true;
  begin();
  for (const id of record.ids) {
    const song = SONGS.find((s) => s.id === id);
    if (song) guess(song);
  }
  if (record.gaveup && !over) giveUp();
  restoring = false;
}

const showSample = () => $('guesses').append(card(sample, '0曲目(自動表示)'));

// 0曲目: 正解以外で、表示中のヒントの一致(一部一致を含む)が最も少ない曲の中から選ぶ
function pickSample() {
  const overlaps = (song, key) => (Array.isArray(song[key])
    ? hintValue(song, key).some((v) => (key === 'singers' ? answerSingersFor(song) : answer[key]).includes(v)) : song[key] === answer[key]);
  const keys = HINTS.map(([key]) => key).filter(shows);
  let best = Infinity, list = [];
  // ブランドを絞っているときは、そのブランドの曲から選ぶ(ユーザー指定)
  const inBrands = SONGS.filter((s) => !settings.offBrands.includes(s.brand));
  for (const song of inBrands.length > 1 ? inBrands : SONGS) {
    if (song.id === answer.id || exact(song.title) === exact(answer.title)) continue;
    const score = keys.filter((key) => overlaps(song, key)).length;
    if (score < best) { best = score; list = []; }
    if (score === best) list.push(song);
  }
  return list[Math.floor(rand() * list.length)];
}

// 回答済み(0曲目を含む)
const done = (song) => guessed.has(song.id) || song.id === sample?.id;

// --- 真剣モードの時間 ---
function stopTimer() {
  clearInterval(ticking);
  $('timer').textContent = '';
}

function startTimer() {
  stopTimer();
  deadline = Date.now() + TIME_LIMIT * 1000;
  const tick = () => {
    const left = Math.ceil((deadline - Date.now()) / 1000);
    if (left > 0) $('timer').textContent = `残り ${left}秒`;
    else timeUp();
  };
  tick();
  ticking = setInterval(tick, 200);
}

// 時間切れ: 正解を除く未回答の曲から、適当に1曲を回答する
function timeUp() {
  const rest = SONGS.filter((s) => !done(s) && s.id !== answer.id);
  guess(rest[Math.floor(Math.random() * rest.length)], true);
}

const updateCount = () => {
  $('count').textContent = settings.beginner ? `回答 ${guessed.size}回` : `回答 ${guessed.size} / ${MAX_GUESSES}`;
  // ペンライト: 回答した数だけ灯る。当てた1本は色が変わる。回数無制限では出さない
  const won = answer && guessed.has(answer.id);
  $('lights').hidden = settings.beginner;
  $('lights').replaceChildren(...Array.from({ length: MAX_GUESSES }, (_, i) => el('i', {
    className: i >= guessed.size ? '' : won && i === guessed.size - 1 ? 'won' : 'on' })));
};
const notify = (message) => { $('notice').textContent = message; };

// 複数の名前を持つ項目: 完全一致は hit、一部一致は part
function listState(values, correct) {
  // 情報なし同士は一致にしない
  if (!values.length || !correct.length) return '';
  const set = new Set(correct);
  const common = values.filter((v) => set.has(v));
  return common.length === values.length && values.length === set.size ? 'hit' : common.length ? 'part' : '';
}

// Xの上限は280(日本語と絵文字は2、URLは長さによらず23)
const weight = (text) => [...(SHARE_URL ? text.replace(SHARE_URL, 'x'.repeat(23)) : text)]
  .reduce((n, c) => n + (c.codePointAt(0) < 0x1100 ? 1 : 2), 0);

function shareLink(outcome) {
  const list = conditions();
  const build = (custom) => [`アイマス楽曲当てクイズ ${outcome}`, `正解は「${answer.title}」`,
    modes().join('／'), custom, SHARE_TAG, SHARE_URL].filter(Boolean).join('\n');
  let text = build(list.length ? `カスタム: ${list.join('／')}` : '');
  if (weight(text) > 280) text = build('カスタム条件あり');
  return el('a', { className: 'share', href: `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
    target: '_blank', rel: 'noopener', textContent: '結果をXに投稿' });
}

// 今日の1曲の投稿文: 曲名は書かず、判定の絵文字だけを載せる
function dailyShare(outcome) {
  // 回答が多いと投稿の文字数を超えるので、絵文字は先頭の15回分まで
  const lines = grid().split('\n');
  const shown = lines.length > 15 ? [...lines.slice(0, 15), `…ほか${lines.length - 15}回`] : lines;
  const text = [`アイマス楽曲当てクイズ 今日の1曲 ${shortDate(record.date)} ${dailyLabel()}`, outcome, ...shown, SHARE_TAG, SHARE_URL].join('\n');
  return el('a', { className: 'share', href: `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
    target: '_blank', rel: 'noopener', textContent: '結果をXに投稿' });
}

function listRow(label, values, correct) {
  const set = new Set(correct);
  const common = values.filter((v) => set.has(v));
  const state = listState(values, correct);
  const chip = (v) => el('span', { className: set.has(v) ? 'chip hit' : 'chip', textContent: set.has(v) ? `✓ ${v}` : v });
  let body = values.map(chip);
  if (values.length > FOLD_AT) {
    const rest = values.filter((v) => !set.has(v));
    body = common.map(chip);
    if (rest.length) body.push(el('details', {}, el('summary', { textContent: `ほか${rest.length}人` }), ...rest.map(chip)));
  }
  if (!values.length) body = ['(情報なし)'];
  else if (!correct.length) body.push('(正解は情報なし)');
  return row(label, state, body);
}

const joinNames = (values) => values.join('、') || '情報なし';

function row(label, state, body) {
  const mark = state === 'hit' ? '✓ ' : state === 'part' ? '△ ' : '✕ ';
  return el('div', { className: `row ${state || 'miss'}` }, el('dt', { textContent: mark + label }), el('dd', {}, ...body));
}

function card(song, tag) {
  const yearNote = song.year === answer.year ? '' : song.year < answer.year ? '正解はもっと後 ↑' : '正解はもっと前 ↓';
  const rows = {
    singers: () => listRow('歌唱', singersOf(song), answerSingersFor(song)),
    year: () => row('初出年', yearNote ? '' : 'hit',
      [`${song.year}年`, ...(yearNote ? [el('strong', { className: 'year', textContent: yearNote })] : [])]),
    brand: () => row('ブランド', song.brand === answer.brand ? 'hit' : '', [song.brand]),
    composers: () => listRow('作曲', song.composers, answer.composers),
    lyricists: () => listRow('作詞', song.lyricists, answer.lyricists),
  };
  return el('li', { className: song.id === sample?.id ? 'card sample' : 'card' },
    el('h2', {}, song.title, ...(tag ? [el('small', { textContent: tag })] : [])),
    el('dl', {}, ...HINTS.filter(([key]) => shows(key)).map(([key]) => rows[key]())));
}

function guess(song, timedOut = false) {
  if (over || done(song)) return;
  guessed.add(song.id);
  $('guesses').prepend(card(song, timedOut ? '時間切れ(自動回答)' : ''));
  $('q').value = '';
  closeSuggest();
  notify(timedOut ? '時間切れです。適当な曲を回答しました。' : '');
  updateCount();
  saveRecord();
  const tries = settings.beginner ? `${guessed.size}回` : `${guessed.size}/${MAX_GUESSES}回`;
  if (song.id === answer.id) finish(`正解です。${guessed.size}回で当てました。`, `${tries}で正解！`);
  else if (!settings.beginner && guessed.size >= MAX_GUESSES) finish('回答回数の上限です。', `${MAX_GUESSES}回で当てられず…`);
  else if (settings.serious) startTimer();
}

function finish(message, outcome) {
  over = true;
  stopTimer();
  $('start').hidden = true;
  $('q').disabled = true;
  $('giveup').disabled = true;
  closeSuggest();
  notify('');
  const link = el('a', { href: answer.url, target: '_blank', rel: 'noopener', textContent: answer.url.includes('fujiwarahaji.me') ? '曲の詳細(ふじわらはじめ)' : '曲の詳細(公式の商品ページ)' });
  $('result').replaceChildren(el('div', { className: guessed.has(answer.id) ? 'card won' : 'card' },
    el('h2', { textContent: message }),
    el('p', { textContent: `正解: ${answer.title}(${answer.brand}、${answer.year}年)` }),
    el('p', { textContent: `歌唱: ${answer.singers.join('、')}` }),
    el('p', { textContent: `作曲: ${joinNames(answer.composers)} / 作詞: ${joinNames(answer.lyricists)}` }),
    el('p', {}, link),
    ...(daily ? [el('p', { className: 'grid', textContent: grid() }), dailyShare(outcome),
      el('p', { className: 'next note', textContent: '次の1曲は、明日の0時(日本時間)に出ます。フリープレイなら、続けて遊べます。' })]
      : [shareLink(outcome)])));
}

function closeSuggest() {
  matches = [];
  $('suggest').hidden = true;
}

function renderSuggest() {
  $('suggest').replaceChildren(...matches.map((s, i) => {
    const li = el('li', { className: i === active ? 'active' : '' },
      el('span', { textContent: s.title }),
      // 同じ曲名が並ぶ場合に区別できるよう、年も出す
      el('span', { textContent: settings.overrank ? `${s.brand} ${s.year}年` : s.brand }));
    li.addEventListener('mousedown', (e) => { e.preventDefault(); guess(s); });
    return li;
  }));
  $('suggest').hidden = !matches.length;
  $('suggest').children[active]?.scrollIntoView({ block: 'nearest' });
}

// オーバーランク: 入力と一致する曲だけを回答にする
function submitExact() {
  const q = exact($('q').value);
  if (!q) return;
  const same = index.filter((x) => x.exact === q).map((x) => x.s);
  const left = same.filter((s) => !done(s));
  if (!same.length) notify('該当する曲がありません。回数は減っていません。');
  else if (!left.length) notify('その曲は回答済みです。');
  else if (same.length === 1) guess(left[0]);
  else {
    matches = left;
    active = 0;
    renderSuggest();
    notify('同じ曲名が複数あります。どれかを選んでください。');
  }
}

$('q').addEventListener('input', () => {
  notify('');
  if (settings.overrank) return closeSuggest();
  const q = norm($('q').value);
  // 完全一致、前方一致、部分一致の順に並べる(「i」のような短い曲名が30件からあふれないように)
  const score = (x) => (x.title === q || x.kana === q ? 0 : x.title.startsWith(q) || x.kana.startsWith(q) ? 1 : 2);
  matches = !q ? [] : index
    .filter((x) => !done(x.s) && (x.title.includes(q) || x.kana.includes(q)))
    .sort((a, b) => score(a) - score(b))
    .slice(0, 30)
    .map((x) => x.s);
  active = 0;
  renderSuggest();
});

$('q').addEventListener('keydown', (e) => {
  // 日本語入力の変換確定のEnterでは回答しない
  if (e.isComposing || over) return;
  if (!matches.length) {
    if (settings.overrank && e.key === 'Enter') { e.preventDefault(); submitExact(); }
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
    renderSuggest();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    guess(matches[active]);
  } else if (e.key === 'Escape') closeSuggest();
});
$('q').addEventListener('blur', closeSuggest);
function giveUp() {
  if (over) return;
  if (daily && !restoring) { record.gaveup = true; saveRecord(); }
  finish('降参しました。', `${guessed.size}回で降参`);
}
$('giveup').addEventListener('click', giveUp);
$('reset').addEventListener('click', reset);
$('from').addEventListener('change', () => applyYear('from', Number($('from').value)));
$('to').addEventListener('change', () => applyYear('to', Number($('to').value)));
for (const [key] of MODES) $(key).addEventListener('change', () => apply({ [key]: $(key).checked }));
function begin() {
  $('start').hidden = true;
  $('q').disabled = false;
  $('giveup').disabled = false;
  $('q').focus();
  showSample();
  if (settings.serious) startTimer();
  if (daily && !restoring) { record.started = true; saveRecord(); }
}
$('start').addEventListener('click', begin);
$('mode-daily').addEventListener('click', () => { if (!daily) setMode(true); });
$('mode-free').addEventListener('click', () => { if (daily) setMode(false); });
$('defaults').addEventListener('click', () => apply(initial()));
$('brands-all').addEventListener('click', () => apply({ offBrands: [] }));
$('brands-none').addEventListener('click', () => apply({ offBrands: [...BRANDS] }));
let lastMode = 'free';
try { lastMode = localStorage.getItem(MODE_STORE) || 'free'; } catch { /* 続行 */ }
setMode(lastMode !== 'free');
