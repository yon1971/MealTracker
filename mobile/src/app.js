import { api, session } from './api.js';
import { VERSION } from './config.js';
import { applyLang, errorText, i18n, t } from './i18n.js';
import * as views from './views.js';

const root = document.getElementById('app');
const native = window.Capacitor?.Plugins;
const DARK = ['night', 'plum'];

export const state = { user: null, today: null, recipes: null, recipe: null, users: null, samples: null, code: null, error: null, notice: null, offline: false };

// The last answers are kept on the device, so the app opens at once and still shows them without internet
const CACHED = ['user', 'today', 'recipes'];
let skew = 0; // server clock minus phone clock
const remember = (key, value) => {
  if (key === 'today') skew = value.now - Date.now();
  state[key] = value;
  if (CACHED.includes(key)) localStorage[`cache.${key}`] = JSON.stringify(value);
};
const forget = () => {
  session.clear();
  for (const k of CACHED) delete localStorage[`cache.${k}`];
  Object.assign(state, { user: null, today: null, recipes: null, recipe: null, users: null, code: null });
};

const go = (path, replace) => {
  if (location.hash === `#${path}`) return open();
  replace ? location.replace(`#${path}`) : (location.hash = path);
};
const PUBLIC = ['login', 'register', 'forgot'];
const route = () => {
  const [page = '', id, action] = location.hash.replace(/^#\/?/, '').split('/');
  return { page, id, action };
};

const render = () => {
  const { page, id, action } = route();
  const theme = state.user?.theme || localStorage.theme || 'night';
  localStorage.theme = theme;
  document.documentElement.dataset.theme = theme;
  native?.SystemBars?.setStyle({ style: DARK.includes(theme) ? 'DARK' : 'LIGHT' });
  i18n.gender = state.user?.gender ?? null;
  document.body.className = state.user && !state.code ? 'signed-in' : 'signed-out';
  root.innerHTML = String(views.shell(state, page, views.screen(state, page, id, action), VERSION));
  tick();
};

// What each screen needs from the server
const load = async () => {
  const { page, id, action } = route();
  if (page === '' || page === 'meal') remember('today', await api('GET', '/today'));
  else if (page === 'recipes') remember('recipes', await api('GET', '/recipes'));
  else if (page === 'recipe' && id !== 'new' && !(action === 'edit' && state.recipe?.id === +id)) state.recipe = await api('GET', `/recipes/${id}`);
  else if (page === 'users') state.users = await api('GET', '/users');
  else if (page === 'account') remember('user', await api('GET', '/me'));
};

let turn = 0;
const open = async (quiet = false) => {
  const mine = ++turn;
  const { page, id } = route();
  if (!session.token && !PUBLIC.includes(page)) return go('/login', true);
  if (session.token && !state.code && PUBLIC.includes(page)) return go('/', true);
  if (page === 'recipe' && state.recipe?.id !== +id) state.recipe = null;
  if (page === 'recipes' || page === 'sample') state.samples ??= await (await fetch('samples.json')).json();
  if (!quiet) {
    render();
    scrollTo(0, 0);
  }
  if (!session.token || state.code) return;
  try {
    await load();
    if (mine !== turn) return;
    state.offline = false;
  } catch (e) {
    if (mine !== turn) return;
    if (e.code === 'signed_out') return signOut(e);
    state.offline = e.code === 'offline';
    if (!state.offline) state.error = errorText(e);
  }
  // A refresh must not wipe a form that someone is filling in
  if (quiet || !root.querySelector('form.dirty, details[open] form')) render();
};
const signOut = (e) => {
  forget();
  state.error = e ? errorText(e) : null;
  go('/login', true);
};

const confirmBox = (text, ok, danger) =>
  new Promise((done) => {
    const box = document.getElementById('confirm-dialog');
    const yes = document.getElementById('confirm-ok');
    document.getElementById('confirm-text').textContent = text;
    document.getElementById('confirm-cancel').textContent = t('app.cancel');
    yes.textContent = ok || t('app.ok');
    yes.className = danger ? 'btn-danger' : 'btn-primary';
    box.returnValue = '';
    box.onclose = () => done(box.returnValue === 'ok');
    box.showModal();
  });

const signedIn = (r, keep, intro) => {
  forget();
  session.save(r.token, keep);
  remember('user', r.user);
  if (r.code) state.code = { code: r.code, intro };
  go('/', true);
};
const same = (a, b) => {
  if (a !== b) throw { code: 'mismatch' };
};
const saveMe = async (change) => remember('user', await api('POST', '/me', change));

// f: the form's values, d: data-* of the form or button
const actions = {
  lang: () => applyLang(i18n.lang === 'he' ? 'en' : 'he'),
  setLang: (f, d) => applyLang(d.value),
  login: async (f) => signedIn(await api('POST', '/login', { ...f, remember: !!f.remember }), !!f.remember),
  register: async (f) => signedIn(await api('POST', '/register', { ...f, remember: !!f.remember }), !!f.remember, 'code.welcome'),
  forgot: async (f) => {
    same(f.password, f.confirm);
    signedIn(await api('POST', '/forgot', { ...f, remember: true }), true, 'code.reset');
  },
  logout: () => signOut(),
  retry: () => open(),
  copyCode: async () => {
    await navigator.clipboard.writeText(state.code.code);
    state.notice = t('code.copied');
  },
  codeSaved: () => {
    state.code = null;
    go('/', true);
  },

  start: async (f, d) => remember('today', await api('POST', '/meals/start', { type: d.type, recipeId: document.getElementById('start-recipe')?.value })),
  end: async (f, d) => {
    const ask = f.end ? t('today.finishAskAt', { time: f.end }) : t('today.finishAsk', { meal: t(`meal.${d.type}`) });
    if (await confirmBox(ask, t('today.finishYes'))) remember('today', await api('POST', `/meals/${d.id}/end`, { end: f.end }));
  },
  startTime: async (f, d) => remember('today', await api('POST', `/meals/${d.id}`, { type: d.type, start: f.start, recipeId: d.recipe })),
  past: async (f) => remember('today', await api('POST', '/meals/past', f)),
  mealRecipe: async (f, d) => remember('today', await api('POST', `/meals/${d.id}/recipe`, { recipeId: d.value })),
  editMeal: async (f, d) => {
    remember('today', await api('POST', `/meals/${d.id}`, f));
    go('/', true);
  },
  deleteMeal: async (f, d) => {
    if (!(await confirmBox(t('edit.deleteAsk'), t('deleteYes'), true))) return;
    remember('today', await api('DELETE', `/meals/${d.id}`));
    go('/', true);
  },

  saveRecipe: async (f, d) => {
    state.recipe = await api('POST', d.id ? `/recipes/${d.id}` : '/recipes', { ...f, isPublic: !!f.isPublic });
    go(`/recipe/${state.recipe.id}`, true);
  },
  deleteRecipe: async (f, d) => {
    if (!(await confirmBox(t('form.deleteAsk'), t('deleteYes'), true))) return;
    await api('DELETE', `/recipes/${d.id}`);
    go('/recipes', true);
  },
  copySample: async (f, d) => {
    const s = state.samples.find((x) => x.slug === d.slug)[i18n.lang];
    state.recipe = await api('POST', '/recipes', { ...s, isPublic: false });
    go(`/recipe/${state.recipe.id}`, true);
  },
  rate: async (f, d) => (state.recipe = await api('POST', `/recipes/${d.id}/rate`, { rating: +d.value })),

  theme: (f, d) => saveMe({ theme: d.value }),
  gender: (f, d) => saveMe({ gender: d.value }),
  times: async (f) => {
    const range = (k) => ({ from: f[`${k}_from`], to: f[`${k}_to`] });
    const gap = (+f.gap_hours || 0) * 60 + (+f.gap_minutes || 0);
    await saveMe({ settings: { gap, second: f.second, third: f.third, breakfast: range('breakfast'), lunch: range('lunch'), dinner: range('dinner') } });
    state.notice = t('saved.times');
  },
  resetTimes: async () => {
    await saveMe({ settings: null });
    state.notice = t('saved.timesReset');
  },
  password: async (f) => {
    same(f.password, f.confirm);
    const keep = session.remembered;
    const { token } = await api('POST', '/me/password', { ...f, remember: keep });
    session.save(token, keep);
    state.notice = t('saved.password');
  },
  newCode: async (f) => {
    state.code = { code: (await api('POST', '/me/code', f)).code, intro: 'code.fresh' };
  },

  setAdmin: async (f, d) => {
    const make = d.value === 'true';
    if (await confirmBox(t(make ? 'users.makeAsk' : 'users.unmakeAsk', d))) state.users = await api('POST', `/users/${d.id}`, { isAdmin: make });
  },
  deleteUser: async (f, d) => {
    if (await confirmBox(t('users.deleteAsk', d), t('deleteYes'), true)) state.users = await api('DELETE', `/users/${d.id}`);
  },
};

let busy = false;
const run = async (name, form, data) => {
  if (busy) return;
  busy = true;
  turn++; // an answer still on its way is older than this change
  root.setAttribute('aria-busy', 'true');
  Object.assign(state, { error: null, notice: null });
  let failed = false;
  try {
    await actions[name](form ? Object.fromEntries(new FormData(form)) : {}, data);
    state.offline = false;
  } catch (e) {
    if (e.code === 'signed_out') signOut(e);
    else {
      failed = true;
      state.error = e.code ? errorText(e) : t('err.server');
      if (!e.code) console.error(e);
    }
  }
  busy = false;
  root.removeAttribute('aria-busy');
  if (failed && form) return showMessage(); // keep what was typed
  render();
  if (state.error || state.notice) scrollTo({ top: 0, behavior: 'smooth' });
};
const showMessage = () => {
  root.querySelectorAll('.message').forEach((x) => x.remove());
  root.querySelector('.container').insertAdjacentHTML('afterbegin', String(views.messages(state)));
  scrollTo({ top: 0, behavior: 'smooth' });
};

root.addEventListener('submit', (e) => {
  e.preventDefault();
  run(e.target.dataset.act, e.target, e.target.dataset);
});
root.addEventListener('click', (e) => {
  const el = e.target.closest('button[data-act]');
  if (el) run(el.dataset.act, null, el.dataset);
});
root.addEventListener('change', (e) => {
  const act = e.target.dataset.act;
  if (act) run(act, null, { ...e.target.dataset, value: e.target.value });
});
root.addEventListener('input', (e) => e.target.form?.classList.add('dirty'));
addEventListener('hashchange', () => {
  if (route().page !== 'login') state.error = null;
  state.notice = null;
  open();
});

// ---------- Clocks on the "today" screen ----------
const pad = (n) => String(n).padStart(2, '0');
const span = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;
function tick() {
  const elapsed = document.getElementById('elapsed');
  const wait = document.getElementById('wait-card');
  const now = Date.now() + skew;
  if (elapsed) {
    const s = Math.max(0, Math.floor((now - elapsed.dataset.start) / 1000));
    elapsed.textContent = s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : span(s);
  }
  if (wait) {
    const { from, to } = wait.dataset;
    const left = Math.max(0, Math.ceil((to - now) / 60000));
    document.getElementById('wait-bar').style.width = `${Math.min(100, Math.max(0, ((now - from) / (to - from)) * 100))}%`;
    document.getElementById('countdown').textContent = left >= 60 ? t('today.leftH', { t: span(left) }) : t('today.leftM', { t: left });
    if (now >= +to && !state.offline && !busy) {
      delete wait.id;
      open(true);
    }
  }
}
setInterval(tick, 1000);
// Coming back to the app: get fresh data, unless someone is in the middle of a form
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !busy && session.token && !root.querySelector('form.dirty, details[open] form')) open(true);
});
addEventListener('online', () => state.offline && open(true));

native?.App?.addListener('backButton', () => {
  const box = document.getElementById('confirm-dialog');
  const { page } = route();
  if (box.open) box.close();
  else if (page === '' || page === 'login') native.App.exitApp();
  else if (['recipes', 'account', 'users', 'register', 'forgot'].includes(page)) go('/', true);
  else history.back();
});

applyLang();
if (session.token) {
  for (const k of CACHED) {
    const saved = localStorage[`cache.${k}`];
    if (saved) state[k] = JSON.parse(saved);
  }
  if (!state.user) await api('GET', '/me').then((u) => remember('user', u), () => {});
}
open();
