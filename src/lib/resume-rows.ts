// Operate on top-level text only, so Markdown links, code and formatting
// stay intact. A single pipe is always literal, including in old drafts.
const separator = /[ \t\u00a0]+(\|\||>>)[ \t\u00a0]+/;

function layoutLine(doc: Document, line: Node[]): HTMLElement | undefined {
  const fields = [doc.createElement('span')];
  let right = false;
  for (const node of line) {
    if (node.nodeType !== Node.TEXT_NODE) {
      fields.at(-1)!.append(node.cloneNode(true));
      continue;
    }
    const parts = (node.textContent ?? '').split(separator);
    fields.at(-1)!.append(parts[0]);
    for (let i = 1; i < parts.length; i += 2) {
      if (right) return; // Only the last field can be pinned to the right.
      right = parts[i] === '>>';
      const field = doc.createElement('span');
      field.append(parts[i + 1]);
      fields.push(field);
    }
  }
  if (fields.length < 2 || fields.some(field => !field.textContent?.trim() && !field.childElementCount)) return;
  const row = doc.createElement('span');
  row.className = 'rs-inline-row';
  if (right) row.classList.add('rs-pin-end');
  row.append(...fields);
  return row;
}

export function formatResumeRows(body: HTMLElement) {
  const doc = body.ownerDocument;
  for (const block of body.querySelectorAll('p,h1,h2,h3,h4,h5,h6')) {
    if (block.closest('pre,code,table,textarea') || !separator.test(block.textContent ?? '')) continue;
    // Marked can combine adjacent Markdown lines in one paragraph.
    const lines: Node[][] = [[]];
    for (const node of block.childNodes) {
      if (node.nodeName === 'BR') lines.push([]);
      else if (node.nodeType === Node.TEXT_NODE) {
        const parts = (node.textContent ?? '').split('\n');
        lines.at(-1)!.push(doc.createTextNode(parts[0]));
        for (const part of parts.slice(1)) lines.push([doc.createTextNode(part)]);
      } else lines.at(-1)!.push(node);
    }
    const rows = lines.map(line => layoutLine(doc, line));
    if (!rows.some(Boolean)) continue;
    const output = doc.createDocumentFragment();
    lines.forEach((line, index) => {
      const row = rows[index];
      if (row) output.append(row);
      else {
        if (index && !rows[index - 1]) output.append(doc.createElement('br'));
        output.append(...line);
      }
    });
    block.replaceChildren(output);
  }
}
