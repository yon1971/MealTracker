import { dateText, gapText, i18n, t } from './i18n.js';

// ---------- Safe HTML ----------
class Html extends String {}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (v) => (v instanceof Html ? v : Array.isArray(v) ? v.map(out).join('') : v === null || v === undefined || v === false ? '' : esc(v));
const html = (s, ...v) => new Html(s.reduce((a, part, i) => a + out(v[i - 1]) + part));
const icon = (name, cls = '') => html`<svg class="icon ${cls}" aria-hidden="true"><use href="icons.svg#${name}"></use></svg>`;

const TYPES = ['breakfast', 'lunch', 'dinner'];
const THEMES = {
  night: ['#0f172a', '#1e293b', '#38bdf8'],
  light: ['#f1f5f9', '#ffffff', '#0274b0'],
  blush: ['#f7c6da', '#fde8f1', '#be185d'],
  lilac: ['#f5f3ff', '#ffffff', '#7c4df0'],
  rosegold: ['#fbf3ef', '#fffaf7', '#a65a66'],
  peach: ['#fff5ef', '#ffffff', '#f97366'],
  plum: ['#1f1029', '#2d1a3b', '#f472b6'],
  mint: ['#effcf6', '#ffffff', '#0c7f75'],
};

export const messages = (s) => html`
  ${s.offline && html`<div class="alert message" role="status">${icon('info')}<span>${t('app.offline')}</span><button class="link-btn" data-act="retry">${t('app.retry')}</button></div>`}
  ${s.notice && html`<div class="alert message" role="status">${icon('check')}<span>${s.notice}</span></div>`}
  ${s.error && html`<div class="alert alert-error message" role="alert">${icon('alert')}<span>${s.error}</span></div>`}`;

export const shell = (s, page, body, version) => {
  const inside = s.user && !s.code;
  const tab = (href, name, label, pages) =>
    html`<a href="#/${href}" ${pages.includes(page) && new Html('aria-current="page"')}>${icon(name)}<span>${t(label)}</span></a>`;
  return html`
  <header class="topbar"><div class="topbar-inner">
    <span class="logo"><img src="icon.svg" alt="" class="logo-icon" width="32" height="32"> MealTracker</span>
    <div class="top-actions">
      <button class="btn-quiet" data-act="lang" lang="${i18n.lang === 'he' ? 'en' : 'he'}">${icon('globe')}<span>${t('app.lang')}</span></button>
      ${inside && html`<button class="btn-quiet" data-act="logout" aria-label="${t('app.logout')}">${icon('logout', 'icon-flip')}</button>`}
    </div>
  </div></header>
  ${inside && html`<nav class="tabs">
    ${tab('', 'meals', 'nav.today', ['', 'meal'])}
    ${tab('recipes', 'recipes', 'nav.recipes', ['recipes', 'recipe', 'sample'])}
    ${tab('account', 'account', 'nav.account', ['account'])}
    ${s.user.isAdmin && tab('users', 'users', 'nav.users', ['users'])}
  </nav>`}
  <main class="container">${messages(s)}${body}
    ${(!inside || page === 'account') && html`<p class="version">${t('app.version', { v: version })}</p>`}
  </main>`;
};

export const screen = (s, page, id, action) => {
  if (s.code) return codeCard(s.code);
  if (page === 'login') return login();
  if (page === 'register') return register();
  if (page === 'forgot') return forgot();
  if (page === 'recipes') return s.recipes && s.samples ? recipes(s) : wait(s);
  if (page === 'sample') return s.samples ? sample(s.samples.find((r) => r.slug === id)) : wait(s);
  if (page === 'recipe' && id === 'new') return recipeForm(null);
  if (page === 'recipe') return !s.recipe ? wait(s) : action === 'edit' && s.recipe.mine ? recipeForm(s.recipe) : recipe(s.recipe);
  if (page === 'account') return s.user ? account(s.user) : wait(s);
  if (page === 'users') return s.users ? users(s.users, s.user) : wait(s);
  if (page === 'meal') {
    const meal = s.today?.meals.find((m) => m.id === +id);
    return meal ? mealEdit(meal, s.today) : wait(s);
  }
  return s.today && s.user ? today(s.today, s.user) : wait(s);
};
const wait = (s) => html`<div class="loading">${s.error || s.offline ? html`<button class="btn-secondary" data-act="retry">${t('app.retry')}</button>` : html`<div class="spinner"></div>`}</div>`;

// ---------- Sign in, sign up ----------
const field = (name, label, attrs = '', value = '') => html`
  <div class="form-group"><label for="f-${name}">${t(label)}</label><input id="f-${name}" name="${name}" value="${value}" ${new Html(attrs)}></div>`;
const NAME = 'type="text" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="50" dir="auto"';
const PASS = 'type="password" required autocomplete="current-password"';
const NEW = 'type="password" required minlength="6" autocomplete="new-password"';
const card = (title, body) => html`<div class="card auth-card"><img src="icon.svg" alt="" width="56" height="56" class="auth-icon"><h1>${t(title)}</h1>${body}</div>`;
const rememberRow = html`<label class="check-row"><input type="checkbox" name="remember" checked> `;

const login = () => card('login.title', html`
  <form data-act="login">
    ${field('username', 'login.user', NAME)}${field('password', 'login.password', PASS)}
    ${rememberRow}${t('login.remember')}</label>
    <button class="btn-primary btn-block">${t('login.title')}</button>
  </form>
  <p class="auth-alt"><a href="#/forgot">${t('login.forgot')}</a></p>
  <p class="auth-alt">${t('login.new')} <a href="#/register">${t('login.toRegister')}</a></p>`);

const register = () => card('register.title', html`
  <form data-act="register">
    ${field('username', 'login.user', NAME)}${field('password', 'login.password', NEW)}
    <div class="form-group"><span class="label" id="gl">${t('gender.title')}</span>
      <div class="gender-choice gender-3" role="radiogroup" aria-labelledby="gl">
        ${['female', 'male', 'none'].map((g) => html`<label class="gender-option"><input type="radio" name="gender" value="${g}" required> ${t(`gender.${g}`)}</label>`)}
      </div></div>
    ${rememberRow}${t('login.remember')}</label>
    <button class="btn-primary btn-block">${t('register.submit')}</button>
  </form>
  <p class="auth-alt">${t('register.have')} <a href="#/login">${t('register.toLogin')}</a></p>`);

const forgot = () => card('forgot.title', html`
  <p class="muted auth-intro">${t('forgot.intro')}</p>
  <form data-act="forgot">
    ${field('username', 'login.user', NAME)}
    ${field('code', 'forgot.code', 'type="text" required placeholder="XXXX-XXXX-XXXX-XXXX" dir="ltr" autocomplete="off" autocapitalize="characters"')}
    ${field('password', 'forgot.new', NEW)}${field('confirm', 'forgot.confirm', NEW)}
    <button class="btn-primary btn-block">${t('forgot.submit')}</button>
  </form>
  <p class="auth-alt"><a href="#/login">${t('app.back')}</a></p>`);

const codeCard = (c) => html`<div class="card auth-card">
  <h1>${t(c.intro)}</h1><p>${t('code.about')}</p>
  <div class="recovery-code" dir="ltr">${c.code}</div>
  <p class="alert alert-error">${icon('alert')}<span>${t('code.once')}</span></p>
  <div class="stack"><button class="btn-secondary btn-block" data-act="copyCode">${t('code.copy')}</button>
  <button class="btn-primary btn-block" data-act="codeSaved">${t('code.next')}</button></div></div>`;

// ---------- Today ----------
const options = (list, chosen) => html`<option value="">${t('today.noRecipe')}</option>
  ${list.map((r) => html`<option value="${r.id}" ${r.id === chosen && new Html('selected')}>${r.name}${r.author && ` · ${r.author}`}</option>`)}`;
const typeSelect = (id, chosen) => html`<select id="${id}" name="type" required>
  ${TYPES.map((x) => html`<option value="${x}" ${x === chosen && new Html('selected')}>${t(`meal.${x}`)}</option>`)}</select>`;
const hero = (ic, title, body) => html`<h2 class="hero-title"><span class="hero-icon">${icon(ic)}</span>${title}</h2>${body}`;
const time = (id, name, value, max, attrs = 'required') => html`<input id="${id}" type="time" name="${name}" value="${value}" max="${max}" ${new Html(attrs)}>`;

const heroActive = (d) => {
  const m = d.active;
  return html`<section class="hero hero-active">${hero(m.type, t('today.running', { meal: t(`meal.${m.type}`) }), html`
    <div class="hero-big" id="elapsed" data-start="${m.start}">0:00</div>
    <div class="hero-sub">${t('today.startedAt', { time: m.startClock })}</div>
    ${d.recipes.length > 0 && html`<div class="recipe-pick"><label for="active-recipe">${t('today.recipe')}</label>
      <select id="active-recipe" data-act="mealRecipe" data-id="${m.id}">${options(d.recipes, m.recipeId)}</select></div>`}
    <button class="btn-primary btn-hero" data-act="end" data-id="${m.id}" data-type="${m.type}">${t('today.finish')}</button>
    <details class="fix-times"><summary>${t('today.fix')}${icon('chevron', 'chev')}</summary><div class="fix-forms">
      ${d.meals.some((x) => x.id === m.id) && html`<form class="fix-row" data-act="startTime" data-id="${m.id}" data-type="${m.type}" data-recipe="${m.recipeId ?? ''}">
        <label for="fix-start">${t('today.iStarted')}</label>${time('fix-start', 'start', m.startClock, d.nowClock)}
        <button class="btn-secondary">${t('today.updateStart')}</button></form>`}
      <form class="fix-row" data-act="end" data-id="${m.id}">
        <label for="fix-end">${t('today.iEnded')}</label>${time('fix-end', 'end', d.nowClock, '')}
        <button class="btn-secondary">${t('today.endThen')}</button></form>
    </div></details>`)}</section>`;
};
const heroWait = ({ wait: w }) => html`<section class="hero hero-wait" id="wait-card" data-from="${w.from}" data-to="${w.at}">
  ${hero('wait', t(w.ordinal ? 'today.notYet' : 'today.break'), html`
    <div class="hero-label">${w.ordinal ? t('today.ordinalAt', { ordinal: t(`ordinal.${w.ordinal}`) }) : t('today.nextAt')}</div>
    <div class="hero-big">${w.atClock}</div>
    <div class="progress"><div class="progress-bar" id="wait-bar"></div></div>
    <div class="progress-ends"><span>${t('today.lastEnd', { time: w.fromClock })}</span><span id="countdown"></span><span>${w.atClock}</span></div>`)}</section>`;
const heroReady = (d) => {
  const openNow = TYPES.some((x) => !d.buttons[x]);
  const note = (n) => t(`today.${n.code}`, { time: n.time });
  return html`<section class="hero hero-ready">
    ${hero(openNow ? 'meals' : 'lock', t(openNow ? 'today.what' : 'today.closed'), html`<div class="hero-label">${t(openNow ? 'today.canStart' : 'today.closedLabel')}</div>`)}
    ${d.recipes.length > 0 && html`<div class="recipe-pick"><label for="start-recipe">${t('today.recipeOptional')}</label><select id="start-recipe">${options(d.recipes)}</select></div>`}
    <div class="meal-choices">${TYPES.map((x) => {
      const n = d.buttons[x];
      const eaten = n?.code === 'eaten';
      return html`<button class="meal-choice ${eaten ? 'meal-eaten' : ''}" data-act="start" data-type="${x}" ${n && new Html('disabled')}>
        <span class="choice-icon">${icon(eaten ? 'check' : x)}</span><span class="choice-text">${t(`meal.${x}`)}${n && html`<small>${note(n)}</small>`}</span></button>`;
    })}</div></section>`;
};
const heroes = {
  active: heroActive,
  wait: heroWait,
  ready: heroReady,
  max: (d, u) => html`<section class="hero hero-done">${hero('done', t('today.done'), html`<p class="hero-lead">${t('today.doneLead')}</p><div class="hero-sub">${t('today.doneSub', { time: u.settings.breakfast.from })}</div>`)}</section>`,
  early: (d) => html`<section class="hero hero-early">${hero('moon', t('today.early'), html`<div class="hero-label">${t('today.earlyLabel')}</div><div class="hero-big">${d.firstFrom}</div>`)}</section>`,
};

const today = (d, u) => html`
  <div class="page-head"><div><h1>${t('today.title')}</h1><div class="page-sub">${dateText(d.now, { weekday: 'long', day: 'numeric', month: 'long' })}</div></div>
    <div class="meal-dots">${[0, 1, 2].map((i) => html`<span class="dot ${i < d.count ? 'dot-full' : ''}">${i < d.count ? icon(d.meals[i].type) : i + 1}</span>`)}
      <span class="dots-label">${t('today.of3', { n: d.count })}</span></div></div>
  <div class="dash"><div class="dash-main">
    ${heroes[d.state](d, u)}
    ${d.count < 3 && d.state !== 'early' && html`<details class="card add-past"><summary>${icon('plus')}<span>${t('today.past')}</span>${icon('chevron', 'chev')}</summary>
      <form class="past-form" data-act="past">
        <div class="form-group"><label for="past-type">${t('today.type')}</label>${typeSelect('past-type')}</div>
        <div class="time-pair">
          <div class="form-group"><label for="past-start">${t('today.startIn')}</label>${time('past-start', 'start', '', d.nowClock)}</div>
          <div class="form-group"><label for="past-end">${t('today.endIn')}</label>${time('past-end', 'end', '', d.nowClock)}</div></div>
        ${d.recipes.length > 0 && html`<div class="form-group"><label for="past-recipe">${t('today.recipeOptional')}</label><select id="past-recipe" name="recipeId">${options(d.recipes)}</select></div>`}
        <button class="btn-primary btn-block">${t('today.addMeal')}</button>
        <p class="muted">${t('today.pastNote', { second: u.settings.second, third: u.settings.third, gap: gapText(u.settings.gap) })} <a href="#/account">${t('today.changeTimes')}</a></p>
      </form></details>`}
  </div>
  <section class="card today"><h2>${t('today.meals')}</h2>
    ${d.meals.length ? html`<ol class="timeline">${d.meals.map((m) => html`<li class="tl-item ${m.end ? '' : 'tl-live'}">
      <span class="tl-icon">${icon(m.type)}</span>
      <div class="tl-body"><div class="tl-name">${t(`meal.${m.type}`)}</div>
        <div class="tl-times">${m.startClock} – ${m.endClock || t('today.now')}</div>
        ${m.recipe && html`<div class="tl-recipe">${icon('recipes')}<a href="#/recipe/${m.recipeId}">${m.recipe}</a></div>`}</div>
      <div class="tl-actions"><span class="tl-chip ${m.end ? '' : 'tl-chip-live'}">${m.end ? t('today.min', { n: m.minutes || 0 }) : t('today.live')}</span>
        <a href="#/meal/${m.id}" class="tl-edit">${icon('edit')}${t('today.edit')}</a></div></li>`)}</ol>` : html`<div class="empty">${t('today.empty')}</div>`}
  </section></div>`;

const mealEdit = (m, d) => html`<div class="card narrow"><h1>${t('edit.title')}</h1>
  <form data-act="editMeal" data-id="${m.id}">
    <div class="form-group"><label for="edit-type">${t('today.type')}</label>${typeSelect('edit-type', m.type)}</div>
    <div class="time-pair">
      <div class="form-group"><label for="edit-start">${t('today.startIn')}</label>${time('edit-start', 'start', m.startClock, d.nowClock)}</div>
      <div class="form-group"><label for="edit-end">${t('today.endIn')}</label>${time('edit-end', 'end', m.endClock || '', d.nowClock, m.end ? 'required' : '')}
        ${!m.end && html`<small class="muted">${t('edit.leaveEmpty')}</small>`}</div></div>
    <div class="form-group"><label for="edit-recipe">${t('today.recipe')}</label><select id="edit-recipe" name="recipeId">${options(d.recipes, m.recipeId)}</select></div>
    <button class="btn-primary btn-block">${t('edit.save')}</button></form>
  <div class="edit-footer"><a href="#/" class="btn-secondary">${t('app.cancel')}</a>
    <button class="btn-danger-quiet" data-act="deleteMeal" data-id="${m.id}">${icon('trash')}${t('edit.delete')}</button></div></div>`;

// ---------- Recipes ----------
const score = (r) => (r.avg ? html`<span class="score">${icon('star', 'icon-fill')}<b>${r.avg.toFixed(1)}</b> ${t('recipes.ratings', { n: r.ratings })}</span>` : html`<span>${t('recipes.noRatings')}</span>`);
const row = (r) => html`<li class="recipe-row"><div class="recipe-main"><h3><a href="#/recipe/${r.id}" dir="auto">${r.name}</a></h3>${r.description && html`<p dir="auto">${r.description}</p>`}</div>
  <div class="recipe-meta">${score(r)}<span class="badge">${r.mine ? icon(r.isPublic ? 'globe' : 'lock') : icon('chef')}${r.mine ? t(r.isPublic ? 'recipes.public' : 'recipes.private') : r.author}</span></div></li>`;
const list = (rows, ic, empty) => (rows.length ? html`<ul class="card list">${rows.map(row)}</ul>` : html`<div class="card empty">${icon(ic)}<p>${t(empty)}</p></div>`);

const recipes = (s) => html`
  <div class="page-head"><h1>${t('recipes.title')}</h1><a href="#/recipe/new" class="btn-primary">${icon('plus')}${t('recipes.add')}</a></div>
  <section class="section"><h2>${t('recipes.mine')}</h2>${list(s.recipes.filter((r) => r.mine), 'recipes', 'recipes.mineEmpty')}</section>
  <section class="section"><h2>${t('recipes.others')}</h2>${list(s.recipes.filter((r) => !r.mine), 'chef', 'recipes.othersEmpty')}</section>
  <section class="section"><h2>${t('recipes.samples')}</h2><p class="muted section-intro">${t('recipes.samplesIntro')}</p>
    ${TYPES.map((g) => {
      const rows = s.samples.filter((r) => r.group === g);
      return html`<details class="card sample-group"><summary>${icon(g)}<span>${t(`recipes.${g}`)} (${rows.length})</span>${icon('chevron', 'chev')}</summary>
        <ul class="list sample-list">${rows.map((r) => html`<li class="recipe-row"><div class="recipe-main"><h3><a href="#/sample/${r.slug}">${r[i18n.lang].name}</a></h3><p>${r[i18n.lang].ingredients.split('\n').join(' · ')}</p></div></li>`)}</ul></details>`;
    })}</section>`;

const back = () => html`<a href="#/recipes" class="back-link">${icon('back', 'icon-flip')}${t('recipes.title')}</a>`;
const recipeBody = (r) => html`<article class="card recipe-body" dir="auto">
  ${r.description && html`<p class="recipe-lead">${r.description}</p>`}
  ${r.ingredients && html`<h2>${t('recipe.ingredients')}</h2><p class="pre">${r.ingredients}</p>`}
  ${r.instructions && html`<h2>${t('recipe.instructions')}</h2><p class="pre">${r.instructions}</p>`}</article>`;

const recipe = (r) => html`${back()}
  <div class="page-head recipe-head"><div><h1 dir="auto">${r.name}</h1><div class="recipe-meta">
    ${!r.mine && html`<span class="badge">${icon('chef')}${r.author}</span>`}<span>${t('recipe.created', { date: dateText(r.created) })}</span></div></div>
    ${r.mine && html`<a class="btn-secondary" href="#/recipe/${r.id}/edit">${icon('edit')}${t('recipe.edit')}</a>`}</div>
  <div class="recipe-layout">${(r.description || r.ingredients || r.instructions) && recipeBody(r)}
    <div class="recipe-side"><section class="card"><h2>${t('recipe.rate')}</h2>${score(r)}
      <div class="rating-stars" role="radiogroup" aria-label="${t('recipe.rate')}">
        ${[5, 4, 3, 2, 1].map((n) => html`<input type="radio" id="star${n}" name="rating" value="${n}" data-act="rate" data-id="${r.id}" aria-label="${t('recipe.star', { n })}" ${r.myRating === n && new Html('checked')}><label for="star${n}">${icon('star', 'icon-fill')}</label>`)}</div>
      ${r.myRating && html`<p class="muted">${t('recipe.rated', { n: r.myRating })}</p>`}</section>
      ${r.mine && html`<div class="card share-box"><p>${icon(r.isPublic ? 'globe' : 'lock')}<span>${t(r.isPublic ? 'recipe.isPublic' : 'recipe.isPrivate')}</span></p></div>`}</div></div>`;

const sample = (r) => html`${back()}
  <div class="page-head recipe-head"><div><h1>${r[i18n.lang].name}</h1><div class="recipe-meta"><span class="badge">${t('recipe.sample')}</span><span>${t(`recipes.${r.group}`)}</span></div></div></div>
  <div class="recipe-layout">${recipeBody(r[i18n.lang])}<div class="recipe-side"><div class="card stack"><p>${t('recipe.copyHint')}</p>
    <button class="btn-primary btn-block" data-act="copySample" data-slug="${r.slug}">${icon('plus')}${t('recipe.copy')}</button></div></div></div>`;

const recipeForm = (r) => html`<div class="card narrow narrow-wide"><h1>${t(r ? 'form.edit' : 'form.new')}</h1>
  <form data-act="saveRecipe" data-id="${r?.id ?? ''}">
    ${field('name', 'form.name', 'type="text" required maxlength="100" dir="auto"', r?.name)}
    ${[['description', 'form.description', 3], ['ingredients', 'recipe.ingredients', 6], ['instructions', 'recipe.instructions', 6]].map(([n, l, rows]) => html`
      <div class="form-group"><label for="f-${n}">${t(l)}</label><textarea id="f-${n}" name="${n}" rows="${rows}" dir="auto">${r?.[n]}</textarea></div>`)}
    <label class="check-row"><input type="checkbox" name="isPublic" ${(!r || r.isPublic) && new Html('checked')}> ${t('form.share')}</label>
    <button class="btn-primary btn-block">${t(r ? 'edit.save' : 'form.create')}</button></form>
  <div class="edit-footer"><a class="btn-secondary" href="#/${r ? `recipe/${r.id}` : 'recipes'}">${t('app.cancel')}</a>
    ${r && html`<button class="btn-danger-quiet" data-act="deleteRecipe" data-id="${r.id}">${icon('trash')}${t('form.delete')}</button>`}</div></div>`;

// ---------- Account ----------
const setting = (title, hint, body) => html`<section class="card account-card"><div class="setting-intro"><h2>${t(title)}</h2>${hint && html`<p class="muted">${t(hint)}</p>`}</div><div class="setting-body">${body}</div></section>`;
const choice = (act, value, label, on, attrs = '') => html`<button class="gender-option ${on ? 'gender-selected' : ''}" data-act="${act}" data-value="${value}" aria-pressed="${!!on}" ${new Html(attrs)}>${on && icon('check')}${label}</button>`;
const clockBox = (name, value, label) => html`<input type="time" name="${name}" value="${value}" required aria-label="${label}">`;

const account = (u) => {
  const s = u.settings;
  const only = (name, label) => html`<div class="form-group"><span class="label">${t(label)}</span><div class="gap-row">${clockBox(name, s[name], t(label))}</div></div>`;
  return html`<div class="page-head"><div><h1>${t('account.title')}</h1><div class="page-sub">${t('account.hello', { name: u.username })}</div></div></div>
  <div class="settings">
  ${setting('account.lang', null, html`<div class="gender-choice">${choice('setLang', 'he', 'עברית', i18n.lang === 'he', 'lang="he"')}${choice('setLang', 'en', 'English', i18n.lang === 'en', 'lang="en"')}</div>`)}
  ${setting('gender.title', null, html`<div class="gender-choice gender-3">${['female', 'male', 'none'].map((g) => choice('gender', g, t(`gender.${g}`), (u.gender || 'none') === g))}</div>`)}
  ${setting('account.theme', 'account.themeHint', html`<div class="theme-grid">${Object.entries(THEMES).map(([id, [bg, surface, accent]]) => html`
    <button data-act="theme" data-value="${id}" class="theme-option ${u.theme === id ? 'theme-selected' : ''}" aria-pressed="${u.theme === id}">
      <span class="theme-preview" style="background:${bg}"><span class="theme-preview-card" style="background:${surface}"><span class="theme-preview-accent" style="background:${accent}"></span></span></span>
      <span class="theme-name">${u.theme === id && icon('check')}${t(`theme.${id}`)}</span></button>`)}</div>`)}
  ${setting('account.times', 'account.timesHint', html`<form class="meal-times-form" data-act="times">
    <div class="form-group"><span class="label">${t('account.gap')}</span><div class="gap-row">
      <input type="number" name="gap_hours" min="0" max="12" value="${Math.floor(s.gap / 60)}" aria-label="${t('account.hours')}"> <span>${t('account.hours')}</span>
      <input type="number" name="gap_minutes" min="0" max="59" value="${s.gap % 60}" aria-label="${t('account.minutes')}"> <span>${t('account.minutes')}</span></div></div>
    ${only('second', 'account.second')}${only('third', 'account.third')}<p class="muted">${t('account.ordinalNote')}</p><br>
    ${TYPES.map((x) => html`<div class="form-group"><span class="label">${icon(x)}${t(`meal.${x}`)}</span><div class="gap-row">
      <span>${t('account.from')}</span>${clockBox(`${x}_from`, s[x].from, `${t(`meal.${x}`)} ${t('account.from')}`)}<span>${t('account.to')}</span>${clockBox(`${x}_to`, s[x].to, `${t(`meal.${x}`)} ${t('account.to')}`)}</div></div>`)}
    <button class="btn-primary btn-block">${t('account.saveTimes')}</button></form>
    <button class="btn-secondary btn-block form-extra" data-act="resetTimes">${t('account.resetTimes')}</button>`)}
  ${setting('account.password', null, html`<form data-act="password">${field('current', 'account.current', PASS)}${field('password', 'forgot.new', NEW)}${field('confirm', 'forgot.confirm', NEW)}
    <button class="btn-primary btn-block">${t('account.savePassword')}</button></form>`)}
  ${setting('account.code', 'account.codeHint', html`<form data-act="newCode"><div class="form-group"><label for="code-pass">${t('account.current')}</label><input id="code-pass" name="current" ${new Html(PASS)}></div>
    <button class="btn-primary btn-block">${t('account.newCode')}</button></form>`)}
  </div>`;
};

// ---------- Admin ----------
const users = (list, me) => html`<div class="page-head"><div><h1>${t('users.title')}</h1><p class="page-sub">${t('users.sub', { n: list.length, a: list.filter((u) => u.isAdmin).length })}</p></div></div>
  <div class="card"><ul class="user-list">${list.map((u) => html`<li class="user-row"><div class="user-avatar">${(u.username || '?')[0].toUpperCase()}</div>
    <div class="user-info"><div class="user-name">${u.username}${u.isAdmin && html`<span class="badge badge-admin">${icon('admin')}${t('users.admin')}</span>`}${u.id === me.id && html`<span class="badge">${t('users.you')}</span>`}</div>
      <div class="muted">${t('users.info', { date: dateText(u.created), meals: u.meals, recipes: u.recipes })}${u.lastMeal && ` · ${t('users.last', { date: dateText(u.lastMeal) })}`}</div></div>
    ${u.id !== me.id && html`<div class="user-actions"><button class="btn-secondary" data-act="setAdmin" data-id="${u.id}" data-name="${u.username}" data-value="${!u.isAdmin}">${t(u.isAdmin ? 'users.unmake' : 'users.make')}</button>
      <button class="btn-danger-quiet" data-act="deleteUser" data-id="${u.id}" data-name="${u.username}">${t('users.delete')}</button></div>`}</li>`)}</ul></div>`;
