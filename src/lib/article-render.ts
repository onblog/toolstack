import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { fonts, sectionStyle, type Theme } from './article-themes';
import { highlightCode, highlightLanguages, type HighlightLanguage } from './highlight';

export interface ArticleStyle {
  theme: Theme;
  color: string;
  size: number;
  leading: number;
  background: boolean;
}

export function cleanArticle(html: string) {
  const content = DOMPurify.sanitize(html, {
    ALLOWED_TAGS:
      'p br hr h1 h2 h3 h4 h5 h6 strong b em i a img del s ul ol li pre code blockquote table thead tbody tr td th span div section sub sup mark'.split(
        ' '
      ),
    ALLOWED_ATTR: ['src', 'alt', 'title', 'href', 'class', 'start', 'colspan', 'rowspan'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  });
  for (const el of content.querySelectorAll('[class]')) {
    if (!el.matches('pre > code') || !/^language-[\w-]+$/.test(el.className)) el.removeAttribute('class');
  }
  for (const link of content.querySelectorAll('a[href]')) {
    if (!/^(https?:\/\/|mailto:|tel:|#)/i.test(link.getAttribute('href')!)) link.removeAttribute('href');
  }
  for (const image of content.querySelectorAll('img')) {
    if (!/^(https?:\/\/|data:image\/(png|jpeg|gif|webp|avif);base64,)/i.test(image.getAttribute('src') ?? '')) {
      image.replaceWith(image.alt);
    } else image.referrerPolicy = 'no-referrer';
  }
  return content;
}

const aliases: Record<string, HighlightLanguage> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  html: 'xml',
  md: 'markdown'
};

export function renderArticle(source: string, style: ArticleStyle) {
  const { theme, color, size, leading, background } = style;
  const [id, , , , paper, face] = theme;
  const serif = face === 'serif';
  const tint = color + '10';
  const line = '1px solid ' + color + '42';
  const page = document.createElement('section');
  page.style.cssText = `box-sizing:border-box;padding:1.65em 1.3em;background:${background ? paper : '#fff'};color:#333941;font-family:${fonts[face]};font-size:${size}px;line-height:${leading};letter-spacing:.035em;overflow-wrap:anywhere;text-align:left`;
  page.append(cleanArticle(marked.parse(source, { async: false, breaks: true, gfm: true })));
  const apply = (selector: string, css: string) => {
    for (const el of page.querySelectorAll<HTMLElement>(selector)) el.style.cssText = css;
  };
  const heading = `font-weight:700;color:${color};line-height:1.45;letter-spacing:.01em;`;
  apply(
    'h1',
    heading +
      `margin:0 0 .95em;font-size:${serif ? 1.85 : 1.65}em;text-align:${serif || id === 'film' ? 'center' : 'left'}`
  );
  apply('h2', heading + 'font-size:1.22em;margin:1.65em 0 .9em;' + sectionStyle(id, color));
  apply('h3,h4,h5,h6', heading + 'font-size:1.1em;margin:1.35em 0 .65em');
  if (['studio', 'book', 'finance', 'code', 'museum'].includes(id)) {
    page.querySelectorAll('h2').forEach((el, i) => {
      const prefix = document.createElement('span');
      prefix.textContent = id === 'code' ? '// ' : String(i + 1).padStart(2, '0') + '  ';
      prefix.style.cssText = 'font-family:Georgia,serif;font-weight:400;white-space:pre;font-size:.88em';
      el.prepend(prefix);
    });
  }
  apply('p', `margin:0 0 ${serif ? '1.25' : '1'}em;text-indent:${id === 'book' ? '2em' : '0'}`);
  apply('strong,b', 'color:' + color + ';font-weight:700');
  apply('h1 strong,h2 strong,h3 strong', 'color:inherit');
  apply('a', 'color:' + color + ';text-decoration:underline;text-underline-offset:.25em');
  apply('ul,ol', 'padding-left:1.6em;margin:0 0 1.2em');
  apply('li', 'margin:.32em 0');
  apply(
    'blockquote',
    `margin:1.4em 0;padding:1em 1.2em;color:#515862;font-size:.95em;` +
      (serif
        ? `border-block:${line};text-align:center;font-style:italic;color:${color}`
        : id === 'mono'
          ? 'border-left:2px solid #333'
          : `background:${tint};border-radius:${['sky', 'rose', 'iris'].includes(id) ? '12px' : '2px'};border-left:3px solid ${color}`)
  );
  apply('blockquote > p:last-child,li > p:last-child', 'margin:0');
  apply(
    'hr',
    `border:0;border-top:${serif ? '3px double ' : id === 'mono' ? '1px solid ' : '2px dashed '}${color}65;width:${serif ? '28%' : '100%'};margin:2em auto`
  );
  apply('table', 'width:100%;border-collapse:collapse;margin:1.25em 0;font-size:.93em;table-layout:fixed');
  apply('td', 'padding:.45em .6em;border:' + line);
  apply('th', `padding:.45em .6em;border:${line};color:${color};background:${tint};text-align:left`);
  apply('img', 'max-width:100%;display:block;height:auto;margin:1em auto;border-radius:4px');
  apply(
    'code',
    `font-family:${fonts.mono};font-size:.9em;padding:.12em .3em;color:${color};background:${tint};border-radius:4px`
  );
  apply(
    'pre',
    'margin:1.25em 0;padding:1em;border-radius:8px;background:#1d2532;color:#edf3fc;white-space:pre-wrap;line-height:1.65'
  );
  apply('pre code', `font-family:${fonts.mono};font-size:.88em;white-space:pre-wrap`);
  const ready = Promise.all(
    [...page.querySelectorAll('pre code')].map(async (code) => {
      const name = code.className.slice(9);
      const language = aliases[name] ?? name;
      code.removeAttribute('class');
      if (!highlightLanguages.includes(language)) return;
      code.innerHTML = await highlightCode(code.textContent ?? '', language);
      for (const token of code.querySelectorAll('span')) {
        token.style.color = /keyword|selector|tag/.test(token.className)
          ? '#ffabbd'
          : /string|attr/.test(token.className)
            ? '#abe8bb'
            : /comment/.test(token.className)
              ? '#afbac9'
              : '#98ceff';
        token.removeAttribute('class');
      }
    })
  );
  return { page, ready };
}
