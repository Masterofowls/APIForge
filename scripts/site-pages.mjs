// Builds site/ru/index.html from the English page, so that search engines see Russian text.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { TEXT } from '../site/text.js';

export function russianPage(html) {
  const dom = new JSDOM(html);
  const { document } = dom.window;
  const text = TEXT.ru;
  const set = (selector, name, value) => document.querySelector(selector).setAttribute(name, value);

  document.documentElement.lang = 'ru';
  document.title = text.pageTitle;
  set('meta[name="description"]', 'content', text.pageDescription);
  set('meta[property="og:description"]', 'content', text.socialDescription);
  const url = document.querySelector('link[rel="canonical"]').href + 'ru/';
  set('link[rel="canonical"]', 'href', url);
  set('meta[property="og:url"]', 'content', url);

  for (const node of document.querySelectorAll('[data-t]')) {
    node.textContent = text[node.dataset.t] ?? node.textContent;
  }
  for (const node of document.querySelectorAll('[data-t-label]')) {
    node.setAttribute('aria-label', text[node.dataset.tLabel]);
  }
  const language = document.querySelector('.language');
  Object.assign(language, { textContent: text.other, lang: 'en', hreflang: 'en' });
  language.setAttribute('href', '../?lang=en');
  set('#shot', 'alt', text.altRequest);

  // The page is one folder down: files of the site are found through "..".
  for (const name of ['href', 'src', 'srcset']) {
    for (const node of document.querySelectorAll(`[${name}]`)) {
      const value = node.getAttribute(name);
      if (node !== language && !/^([a-z]+:|#|\.\.)/i.test(value)) {
        node.setAttribute(name, value === './' ? './' : `../${value}`);
      }
    }
  }
  set('#shot', 'src', '../img/request-ru-dark.webp');
  set('#shot-light', 'srcset', '../img/request-ru-light.webp');
  return dom.serialize();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  mkdirSync('site/ru', { recursive: true });
  writeFileSync('site/ru/index.html', russianPage(readFileSync('site/index.html', 'utf8')));
}
