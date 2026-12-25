import html2canvas from 'html2canvas-pro';
import {
  PDFDocument, PDFHexString, PDFString, beginText, endText, setFontAndSize,
  setTextMatrix, showText, type PDFPage, type PDFRef
} from 'pdf-lib';
import { A4 } from './resume';

const pt = 72 / 25.4;
const margin = A4.marginMm * pt;
const width = A4.widthMm * pt;
const height = A4.heightMm * pt;

type Span = { top: number; bottom: number };
type Run = Span & { left: number; right: number; text: string };

// Measure actual browser line wraps, including inline formatting and CJK text.
function measure(root: HTMLElement) {
  const origin = root.getBoundingClientRect();
  const runs: Run[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || node.parentElement?.checkVisibility?.({ opacityProperty: true }) === false) continue;
    let offset = 0;
    let line: Run | undefined;
    for (const char of node.textContent) {
      range.setStart(node, offset);
      offset += char.length;
      range.setEnd(node, offset);
      const rect = range.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const top = rect.top - origin.top;
      if (!line || line.top !== top) {
        line = { top, bottom: rect.bottom - origin.top, left: rect.left - origin.left, right: 0, text: '' };
        runs.push(line);
      }
      line.text += char;
      line.right = rect.right - origin.left;
    }
  }
  const scale = (width - 2 * margin) / origin.width;
  const capacity = Math.floor((height - 2 * margin) / scale);
  const blocks: Span[] = [...runs];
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
      const next = runs.find(run => run.top >= bottom);
      if (next && next.top - bottom < 60) bottom = next.bottom;
    }
    blocks.push({ top, bottom });
  }
  const total = Math.ceil(Math.max(origin.height, ...blocks.map(b => b.bottom)));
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
  return { pages, runs, scale };
}

// The pixels carry the typography. Empty Type 3 glyphs with a Unicode map
// supply selection and search without redistributing the user's device fonts.
function textLayer(pdf: PDFDocument, runs: Run[]) {
  const ctx = pdf.context;
  const chars = [...new Set(runs.flatMap(run => [...run.text]))];
  const glyph = ctx.register(ctx.flateStream('1000 0 d0'));
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  const codes = new Map(chars.map((char, i) => [char, i]));
  const fonts: PDFRef[] = [];
  for (let start = 0; start < chars.length; start += 100) {
    const subset = chars.slice(start, start + 100);
    const names = subset.map((_, i) => 'g' + i);
    const mappings = subset.map((char, i) =>
      `<${hex(i)}> <${PDFHexString.fromText(char).asString().slice(4)}>`).join('\n');
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /ResumeUnicode def /CMapType 2 def
1 begincodespacerange <00> <FF> endcodespacerange
${subset.length} beginbfchar
${mappings}
endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`;
    fonts.push(ctx.register(ctx.obj({
      Type: 'Font', Subtype: 'Type3', FontBBox: [0, -200, 1000, 800],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FirstChar: 0, LastChar: subset.length - 1,
      Widths: subset.map(() => 1000), Encoding: { Type: 'Encoding', Differences: [0, ...names] },
      CharProcs: Object.fromEntries(names.map(name => [name, glyph])),
      Resources: {}, ToUnicode: ctx.register(ctx.flateStream(cmap))
    })));
  }
  return (page: PDFPage, bounds: Span, scale: number) => {
    const keys = fonts.map(ref => page.node.newFontDictionary('Resume', ref));
    page.pushOperators(beginText());
    for (const run of runs) {
      if (run.top < bounds.top || run.top >= bounds.bottom) continue;
      const ids = [...run.text].map(char => codes.get(char)!);
      const advance = (run.right - run.left) * scale / ids.length;
      const size = (run.bottom - run.top) * scale;
      const y = height - margin - (run.top - bounds.top) * scale - size * 0.8;
      page.pushOperators(setTextMatrix(advance / size, 0, 0, 1, margin + run.left * scale, y));
      for (let i = 0; i < ids.length;) {
        const font = Math.floor(ids[i] / 100);
        let encoded = '';
        while (i < ids.length && Math.floor(ids[i] / 100) === font) encoded += hex(ids[i++] % 100);
        page.pushOperators(setFontAndSize(keys[font], size), showText(PDFHexString.of(encoded)));
      }
    }
    page.pushOperators(endText());
  };
}

export async function resumePdf(preview: HTMLElement, title: string) {
  const paper = preview.parentElement!.cloneNode(true) as HTMLElement;
  paper.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
  paper.setAttribute('aria-hidden', 'true');
  document.body.append(paper);
  try {
    const root = paper.querySelector<HTMLElement>('.rs-preview')!;
    await Promise.all([...root.querySelectorAll('img')].map(image => image.decode()));
    await document.fonts.ready;
    const { pages, runs, scale } = measure(root);
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const addText = textLayer(pdf, runs);
    const origin = root.getBoundingClientRect();
    for (const bounds of pages) {
      const page = pdf.addPage([width, height]);
      const h = bounds.bottom - bounds.top;
      const canvas = await html2canvas(root, {
        y: bounds.top, height: h, scale: 3, backgroundColor: '#fff', logging: false, useCORS: true
      });
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Canvas export failed'))));
      canvas.width = canvas.height = 0;
      const image = await pdf.embedPng(await png.arrayBuffer());
      page.drawImage(image, { x: margin, y: height - margin - h * scale, width: width - 2 * margin, height: h * scale });
      addText(page, bounds, scale);
      for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        if (!/^(https?:|mailto:|tel:)/i.test(link.getAttribute('href')!)) continue;
        for (const rect of link.getClientRects()) {
          const top = rect.top - origin.top - bounds.top;
          if (top < 0 || top >= h) continue;
          const x = margin + (rect.left - origin.left) * scale;
          const y = height - margin - top * scale;
          page.node.addAnnot(pdf.context.register(pdf.context.obj({
            Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
            Rect: [x, y - rect.height * scale, x + rect.width * scale, y],
            A: { S: 'URI', URI: PDFString.of(link.href) }
          })));
        }
      }
    }
    return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
  } finally {
    paper.remove();
  }
}
