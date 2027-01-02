import { A4 } from './resume.ts';

export const sheetGap = 20;

export function previewColumns(available: number, zoom: number, count: number) {
  const fitting = Math.floor((available / zoom + sheetGap + 1e-6) / (A4.widthPx + sheetGap));
  return Math.max(1, Math.min(count, fitting));
}

export type Span = { top: number; bottom: number };

export const pageCapacity = (width: number, margin: number = A4.marginMm) =>
  Math.floor(width * (A4.heightMm - 2 * margin) / (A4.widthMm - 2 * margin));

// Both the live preview and PDF crop the same continuous layout. A range
// returns one rectangle per text fragment without measuring every character.
export function resumePages(root: HTMLElement, margin: number): Span[] {
  const origin = root.getBoundingClientRect();
  if (!origin.width) return [{ top: 0, bottom: 0 }];
  const lines: Span[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.checkVisibility?.({ opacityProperty: true }) === false) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.width && rect.height) lines.push({ top: rect.top - origin.top, bottom: rect.bottom - origin.top });
    }
  }
  const capacity = pageCapacity(origin.width, margin);
  const blocks = [...lines];
  if (root.classList.contains('theme-dossier')) {
    // Keep short entries intact. Longer text can break between lines, leaving
    // at least two lines on either side of a page break when possible.
    for (const el of root.querySelectorAll('.rs-identity, .rs-content p, .rs-content li, .rs-inline-row')) {
      const box = el.getBoundingClientRect();
      const top = box.top - origin.top;
      const bottom = box.bottom - origin.top;
      if (!box.height) continue;
      const label = el.matches('p') && el.firstElementChild?.matches('strong') &&
        el.firstElementChild.textContent?.trim() === el.textContent?.trim();
      if ((label || el.matches('p.rs-entry')) && box.height < capacity / 4) {
        const next = lines.find(line => line.top >= bottom);
        if (next && next.top - bottom < 60) blocks.push({ top, bottom: next.bottom });
      }
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      if (!Number.isFinite(lineHeight)) continue;
      if (box.height <= Math.min(capacity / 4, 4 * lineHeight + 1) ||
          (el.matches('.rs-identity') && box.height < capacity / 3)) {
        blocks.push({ top, bottom });
      } else if (!el.querySelector('ul, ol, p')) {
        // A cut within either outer line pair would leave a single line behind.
        blocks.push({ top, bottom: top + 1.5 * lineHeight }, { top: bottom - 1.5 * lineHeight, bottom });
      }
    }
  }
  // A short pair of columns should travel together. Leave long sections
  // splittable at line boundaries instead of pushing a full column forward.
  for (const section of root.querySelectorAll('.layout-columns .rs-section')) {
    const box = section.getBoundingClientRect();
    if (box.width < origin.width * .8 && box.height <= capacity * .4) {
      blocks.push({ top: box.top - origin.top, bottom: box.bottom - origin.top });
    }
  }
  for (const el of root.querySelectorAll('img, tr, hr, h1, h2, h3, h4, h5, h6')) {
    const box = el.getBoundingClientRect();
    const top = box.top - origin.top;
    let bottom = box.bottom - origin.top;
    if (el.matches('h1,h2,h3,h4,h5,h6')) {
      // A side label may stretch to the height of its entire grid row.
      // Only keep its actual lines together, not the whole adjacent column.
      if (el.parentElement?.classList.contains('rs-section') && getComputedStyle(el.parentElement).display === 'grid') {
        const range = document.createRange();
        range.selectNodeContents(el);
        bottom = Math.min(bottom, range.getBoundingClientRect().bottom - origin.top);
      }
      const next = lines.find(run => run.top >= bottom);
      if (next && next.top - bottom < 60) bottom = next.bottom;
    }
    blocks.push({ top, bottom });
  }
  const total = Math.ceil(blocks.reduce((max, b) => Math.max(max, b.bottom), origin.height));
  return splitPages(total, capacity, blocks);
}

export function splitPages(total: number, capacity: number, blocks: Span[]): Span[] {
  if (capacity <= 0) throw new RangeError('Invalid page capacity');
  const pages: Span[] = [];
  for (let top = 0; top < total;) {
    let bottom = Math.min(total, top + capacity);
    if (bottom < total) {
      // Back up through overlapping lines, table cells and heading groups.
      for (;;) {
        const split = blocks.find(b => b.top > top && b.top < bottom && b.bottom > bottom);
        if (!split) break;
        bottom = Math.floor(split.top);
        if (bottom <= top) { bottom = top + capacity; break; }
      }
    }
    pages.push({ top, bottom });
    top = bottom;
  }
  return pages.length ? pages : [{ top: 0, bottom: 0 }];
}
