const texts = {};
for (const l of ['he', 'en']) texts[l] = await (await fetch(`i18n/${l}.json`)).json();

export const i18n = {
  lang: localStorage.lang || (/^(he|iw)/i.test(navigator.language) ? 'he' : 'en'),
  gender: null,
};
export const applyLang = (lang = i18n.lang) => {
  i18n.lang = localStorage.lang = lang;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
};

// A text is a string, or { m, f, n } when Hebrew addresses the user by gender (n: none chosen)
export const t = (key, params = {}) => {
  let s = texts[i18n.lang][key] ?? key;
  if (typeof s === 'object') s = s[{ male: 'm', female: 'f' }[i18n.gender] || 'n'];
  return s.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
};
export const has = (key) => key in texts[i18n.lang];

export const gapText = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h === 1 ? t('gap.h1') : h === 2 ? t('gap.h2') : t('gap.h', { h });
  if (!h) return t('gap.m', { m });
  return m ? t('gap.and', { h: hours, m }) : hours;
};
export const dateText = (ms, opts = {}) =>
  new Date(ms).toLocaleDateString(i18n.lang === 'he' ? 'he-IL' : 'en-GB', { timeZone: 'Asia/Jerusalem', ...opts });

// { code, params } from the API -> text
export const errorText = ({ code, params = {} }) => {
  const p = { ...params };
  if (p.type) p.type = t(`meal.${p.type}`);
  if (p.ordinal) p.ordinal = t(`ordinal.${p.ordinal}`);
  if ('gap' in p) p.gap = gapText(p.gap);
  if ('end' in p) p.end ??= t('today.now');
  return t(has(`err.${code}`) ? `err.${code}` : 'err.server', p);
};
