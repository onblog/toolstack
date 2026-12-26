export const articleThemes = [
  ['sprout', '青竹', 'Bamboo', '#087862', '#ffffff', 'sans', 16, 1.85],
  ['press', '晨报', 'Morning Post', '#24272d', '#fffefa', 'serif', 17, 1.9],
  ['studio', '设计志', 'Studio', '#344bc4', '#f6f7ff', 'sans', 16, 1.8],
  ['tea', '茶笺', 'Tea Leaf', '#865131', '#fff8eb', 'serif', 17, 2],
  ['code', '开发札记', 'Dev Log', '#1162b0', '#f6faff', 'mono', 15, 1.8],
  ['sun', '日光', 'Sunlight', '#ac480e', '#fffdf7', 'sans', 16, 1.9],
  ['rose', '蔷薇', 'Rose', '#ac3559', '#fff6fa', 'serif', 16, 2],
  ['mono', '留白', 'Minimal', '#191b1d', '#ffffff', 'sans', 17, 2],
  ['finance', '商业观察', 'Markets', '#80412c', '#fff2e8', 'serif', 16, 1.8],
  ['ocean', '深海', 'Ocean', '#16477c', '#ffffff', 'sans', 16, 1.85],
  ['paper', '方格笔记', 'Notebook', '#526525', '#fafbf1', 'sans', 16, 1.9],
  ['museum', '艺廊', 'Gallery', '#763e53', '#fcf9f6', 'serif', 17, 2],
  ['news', '快讯', 'Bulletin', '#ba232b', '#ffffff', 'sans', 15, 1.75],
  ['sky', '晴空', 'Sky', '#036b99', '#f2fbff', 'sans', 16, 1.9],
  ['book', '书页', 'Chapter', '#56442f', '#f9f5ea', 'serif', 18, 2],
  ['iris', '鸢尾', 'Iris', '#6e46ad', '#fbf8ff', 'sans', 16, 1.85],
  ['trail', '山野', 'Trail', '#42633e', '#f5f9f3', 'serif', 17, 1.9],
  ['film', '银幕', 'Cinema', '#333747', '#f8f8fa', 'sans', 16, 1.85],
  ['wave', '潮汐', 'Tide', '#00777e', '#f4fcfb', 'sans', 16, 1.9],
  ['letter', '来信', 'Letter', '#9d362e', '#fffaf6', 'serif', 17, 2]
] as const;

export type Theme = (typeof articleThemes)[number];
export const fonts = {
  sans: 'system-ui,"PingFang SC","Microsoft YaHei",sans-serif',
  serif: 'Georgia,"Songti SC",SimSun,serif',
  mono: 'Menlo,Consolas,"PingFang SC",monospace'
};

// These declarations are used in the theme swatches and the exported article.
export function sectionStyle(id: Theme[0], ink: string) {
  const line = '1px solid ' + ink;
  const tint = ink + '14';
  const styles = {
    sprout: 'border-left:4px solid ' + ink + ';padding-left:.65em',
    press: 'border-top:3px double ' + ink + ';border-bottom:' + line + ';padding:.35em 0',
    studio: 'background:' + ink + ';color:white;padding:.3em .7em;width:fit-content',
    tea: 'text-align:center;letter-spacing:.22em;border-bottom:' + line + ';padding-bottom:.5em',
    code: 'font-family:monospace;background:' + tint + ';padding:.5em;border-left:3px solid ' + ink,
    sun: 'width:fit-content;box-shadow:inset 0 -.5em ' + ink + '35;padding:0 .15em',
    rose: 'text-align:center;background:' + tint + ';border-radius:2em;padding:.4em',
    mono: 'color:#181818;font-size:1.5em;letter-spacing:-.03em',
    finance: 'border-top:2px solid ' + ink + ';padding-top:.4em;color:#312b26',
    ocean: 'background:' + ink + ';color:white;padding:.45em .8em;border-radius:0 1em 1em 0',
    paper: 'border:1px dashed ' + ink + ';padding:.4em .75em',
    museum: 'text-align:center;width:fit-content;margin-inline:auto;border-block:' + line + ';padding:.4em 1em',
    news: 'color:#202124;border-bottom:3px solid ' + ink + ';padding-bottom:.3em',
    sky: 'background:' + tint + ';padding:.45em .8em;border-radius:.6em;border-bottom:2px solid ' + ink,
    book: 'text-align:center;font-weight:400;letter-spacing:.12em;font-size:1.35em',
    iris: 'border-radius:.25em;background:' + ink + ';padding:.3em .75em;color:white;text-align:center',
    trail: 'border-left:5px double ' + ink + ';padding:.25em .65em;background:' + tint,
    film: 'border-block:3px dotted ' + ink + ';text-align:center;padding:.45em;letter-spacing:.12em',
    wave: 'text-decoration:underline wavy ' + ink + ';text-underline-offset:.35em;padding-bottom:.35em',
    letter: 'font-style:italic;width:fit-content;border-bottom:1px dashed ' + ink + ';padding:0 .5em .2em 0'
  };
  return styles[id];
}
