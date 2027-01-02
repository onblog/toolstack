import type { ResumeTheme } from './resume-templates';

// Short profile sections can share the photo column. Unrecognised headings
// stay in the main stream, in their original order.
const education = /教育|学历|学业|education|degree/i;
const skills = /技能|技术栈|特长|证书|资质|skills|certificat|tools/i;
const profile = /总结|简介|评价|优势|概述|profile|summary|about|strength/i;
const interests = /爱好|兴趣|语言|荣誉|奖项|interests|hobbies|languages|awards/i;
const personal = /基本信息|个人信息|联系方式|求职意向|contact|objective/i;
const sideSections: Record<string, RegExp[]> = {
  peony: [education, skills, interests],
  linen: [skills, interests, profile],
  clay: [skills, interests],
  sakura: [profile, interests],
  graphite: [education, interests, profile],
  origami: [skills, profile, interests],
  silver: [education, interests, profile],
  mocha: [education, interests, /证书|资质|certificat/i]
};

function box(name: string) {
  const el = document.createElement('div');
  el.className = name;
  return el;
}

export function arrangePortrait(page: HTMLElement, theme: ResumeTheme, icons: ReadonlyMap<string, SVGSVGElement>) {
  if (theme.layout !== 'portrait') return;
  const id = theme.id;
  const spread = box('rs-spread');
  const head = box('rs-mast');
  const rail = box('rs-rail');
  const main = box('rs-main rs-flow');
  const name = box('rs-name');
  const details = page.querySelector('.rs-details');
  const photo = page.querySelector('.rs-photo');
  const title = details?.firstElementChild;
  if (title) name.append(title);
  const contacts = box('rs-contact');
  for (const line of [...(details?.children ?? [])]) {
    const text = line.textContent ?? '';
    if (
      /@|电话|邮箱|手机|地址|\d{6,}|[+\d][\d -]{7,}|contact|phone|mail/i.test(text) ||
      line.querySelectorAll('svg').length > 1 ||
      line.querySelector('a')
    ) {
      // Keep each icon attached to its own contact field in narrow rails.
      if (line.querySelectorAll(':scope > .rs-icon').length > 1) {
        let field = document.createElement('span');
        for (const node of [...line.childNodes]) {
          if (node instanceof SVGElement && field.hasChildNodes()) {
            line.append(field);
            field = document.createElement('span');
          }
          field.append(node);
        }
        line.append(field);
        line.classList.add('rs-fields');
      }
      contacts.append(line);
    } else {
      name.append(line);
    }
  }
  const wide = id === 'aurora' || id === 'cobalt';
  if (photo) (wide || id === 'linen' ? head : rail).append(photo);
  if (name.hasChildNodes()) (id === 'sakura' ? rail : head).append(name);
  if (contacts.hasChildNodes()) (wide || id === 'peony' ? head : rail).append(contacts);

  for (const node of [...(page.querySelector('.rs-flow')?.childNodes ?? [])]) {
    if (!(node instanceof HTMLElement) || !node.classList.contains('rs-section')) {
      main.append(node);
      continue;
    }
    const heading = node.querySelector('h2')!;
    const firstField = heading.querySelector<HTMLElement>(':scope > .rs-inline-row > :first-child');
    const label = (firstField ?? heading).textContent ?? '';
    if ((id === 'sakura' || id === 'aurora') && !heading.querySelector('svg')) {
      const key = education.test(label)
        ? 'school'
        : skills.test(label)
          ? 'skills'
          : interests.test(label)
            ? 'heart'
            : /项目|project/i.test(label)
              ? 'project'
              : /工作|实习|experience|intern/i.test(label)
                ? 'work'
                : 'user';
      const icon = icons.get(key)?.cloneNode(true) as SVGElement | undefined;
      if (icon) {
        icon.setAttribute('class', 'rs-icon');
        icon.setAttribute('aria-hidden', 'true');
        (firstField ?? heading).prepend(icon, ' ');
      }
    }
    if (wide) {
      if (
        (skills.test(label) || interests.test(label) || (id === 'cobalt' && profile.test(label))) &&
        (node.textContent?.length ?? 0) < 140
      )
        node.classList.add('rs-compact');
      if (id === 'cobalt' && !firstField) {
        const tab = document.createElement('span');
        tab.append(...heading.childNodes);
        heading.append(tab);
      }
    }
    const inRail = !wide && (personal.test(label) || sideSections[id]?.some((re) => re.test(label)));
    (inRail ? rail : main).append(node);
  }
  // Pair brief sections at the foot of the page even if separated in Markdown.
  const compact = main.querySelectorAll(':scope > .rs-compact');
  if (compact.length > 1) main.append(...compact);
  if (head.hasChildNodes()) spread.append(head);
  if (rail.hasChildNodes()) spread.append(rail);
  if (main.hasChildNodes()) spread.append(main);
  page.replaceChildren(spread);
}
