import { HlsError, duration, parsePlaylist, videoUrl, type Playlist, type Segment, type Variant } from '../lib/hls';
import { downloadStream, readResource } from '../lib/hls-download';
import { formatBytes } from '../lib/image';

const root = document.querySelector<HTMLElement>('[data-hls]')!;
const zh = root.dataset.locale === 'zh';
const t = (cn: string, en: string) => (zh ? cn : en);
const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const input = get<HTMLInputElement>('#hls-url');
const quality = get<HTMLSelectElement>('#hls-variant');
const first = get<HTMLInputElement>('[data-first]');
const last = get<HTMLInputElement>('[data-last]');
const nameField = get<HTMLInputElement>('#hls-name');
const format = get<HTMLSelectElement>('#hls-format');
const stream = get<HTMLInputElement>('[data-stream] input');
const button = get<HTMLButtonElement>('[data-start]');
const pause = get<HTMLButtonElement>('[data-pause]');
const cancel = get<HTMLButtonElement>('[data-cancel]');
const message = get('[data-message]');
const grid = get('.hls-grid');
const progress = get<HTMLProgressElement>('progress');
const video = get<HTMLVideoElement>('video');
const again = get<HTMLAnchorElement>('[data-again]');
const picker = (
  window as Window & {
    showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  }
).showSaveFilePicker;
get('[data-stream]').hidden = !picker;

const errors: Record<HlsError['reason'], string> = {
  url: t('请输入 HTTP 或 HTTPS 直链。', 'Use an HTTP or HTTPS URL.'),
  playlist: t('无法识别播放列表，请确认链接指向 M3U8 文件。', 'Expected an M3U8 playlist, not a web page.'),
  encrypted: t('不支持加密或 DRM 保护的播放列表。', 'Encrypted and DRM-protected streams are unsupported.'),
  range: t('视频源不支持所需的字节范围。', 'The source does not support the required byte ranges.'),
  media: t(
    '分片缺失或格式不支持，请使用 MPEG-TS 或分片 MP4。',
    'Missing or unsupported segments. Use MPEG-TS or fragmented MP4.'
  ),
  source: t(
    '无法读取链接，请检查链接有效期、网络及源站跨域权限。',
    'Check the URL, network and cross-origin permissions.'
  ),
  memory: t(
    '超过大小限制，请缩小范围或使用磁盘模式。单个分片最大 64 MB。',
    'Size limit reached. Select fewer segments or stream to disk. Each segment must be under 64 MB.'
  ),
  codec: t('无法封装为 MP4，请改选原始 TS 格式。', 'Cannot remux this stream. Select TS instead.'),
  save: t('写入失败，请检查磁盘空间和保存权限。', 'Check disk space and file permissions.'),
  split: t('所选范围包含不连续的媒体，请分段下载。', 'Select a range within a single continuous stream.')
};
let variants: Variant[] = [];
let segments: Segment[] = [];
let selection: Segment[] = [];
let controller: AbortController | undefined;
let resultUrl = '';
let downloading = false;
let resume: (() => void) | undefined;
let gate: Promise<void> | undefined;
let written = 0;
let done = 0;

function report(text: string, error = false) {
  message.textContent = text;
  message.classList.toggle('error', error);
}
function clearOutput() {
  again.hidden = video.hidden = true;
  video.pause();
  video.removeAttribute('src');
  video.load();
  again.removeAttribute('href');
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = '';
}

function updateProgress() {
  const percent = selection.length ? Math.floor((done / selection.length) * 100) : 0;
  progress.value = percent;
  get('output').textContent = percent + '%';
  get('[data-stats]').textContent = done + ' / ' + selection.length;
  get('[data-bytes]').textContent = formatBytes(written);
}

function resetProgress() {
  done = written = 0;
  updateProgress();
  const tiles = document.createDocumentFragment();
  for (let i = 0; i < Math.min(600, selection.length); i++) tiles.append(document.createElement('i'));
  grid.replaceChildren(tiles);
}
function configure() {
  const start = first.valueAsNumber;
  const end = last.valueAsNumber;
  const valid = first.validity.valid && last.validity.valid && start <= end;
  selection = valid ? segments.slice(start - 1, end) : [];
  const fragmented = !!selection[0]?.init;
  format.options[1].disabled = fragmented;
  if (fragmented) format.value = 'mp4';
  format.options[0].textContent = fragmented
    ? t('MP4 · 原始分片合并', 'MP4 · original stream')
    : t('MP4 · 重新封装', 'MP4 · remux');
  get('[data-format-note]').textContent = fragmented
    ? t('已包含 MP4 初始化分片。', 'Includes the MP4 initialization segment.')
    : format.value === 'mp4'
      ? t('适合 H.264 视频和 AAC 音频。', 'For H.264 video and AAC audio.')
      : t('按播放顺序保留原始 TS 数据。', 'Keep the original TS data in playlist order.');
  get('[data-selected]').textContent = valid ? duration(selection.reduce((sum, s) => sum + s.seconds, 0)) : '—';
  button.disabled = !valid;
  report(valid ? '' : t('请填写有效的起止分片序号。', 'Enter a valid segment range.'), !valid);
  clearOutput();
  resetProgress();
}
for (const field of [first, last, format]) field.oninput = configure;

async function playlist(url: string, signal: AbortSignal): Promise<Playlist> {
  const file = await readResource({ url }, signal, true);
  try {
    return parsePlaylist(new TextDecoder().decode(file.data), file.url);
  } catch (cause) {
    throw cause instanceof HlsError ? cause : new HlsError('playlist');
  }
}
function resetSource() {
  controller?.abort();
  clearOutput();
  get('[data-media]').hidden = true;
  report('');
}
async function analyse(changeQuality = false) {
  resetSource();
  const task = new AbortController();
  controller = task;
  report(t('正在解析播放列表…', 'Reading playlist…'));
  try {
    if (!changeQuality) {
      get('[data-quality]').hidden = true;
      variants = [];
      nameField.value = 'video';
      const source = videoUrl(input.value.trim());
      const file = new URL(source).pathname
        .split('/')
        .pop()
        ?.replace(/\.m3u8$/i, '');
      if (file && file !== 'index') nameField.value = file;
      const parsed = await playlist(source, task.signal);
      task.signal.throwIfAborted();
      if (parsed.kind === 'master') {
        variants = parsed.variants;
        quality.replaceChildren(
          ...variants.map(
            (v, i) => new Option(v.label + (v.separateAudio ? t('（音轨分离）', ' (separate audio)') : ''), String(i))
          )
        );
        quality.selectedIndex = Math.max(
          0,
          variants.findIndex((v) => !v.separateAudio)
        );
        get('[data-quality]').hidden = false;
      } else return show(parsed);
    }
    const variant = variants[quality.selectedIndex];
    if (variant.separateAudio) {
      report(t('此清晰度使用独立音轨，请选择音画合一的视频源。', 'Choose a stream with embedded audio.'), true);
      return;
    }
    const parsed = await playlist(variant.url, task.signal);
    task.signal.throwIfAborted();
    if (parsed.kind !== 'media') throw new HlsError('playlist');
    show(parsed);
  } catch (cause) {
    if (!task.signal.aborted) report(errors[cause instanceof HlsError ? cause.reason : 'source'], true);
  }
}
function show(list: Extract<Playlist, { kind: 'media' }>) {
  segments = list.segments;
  first.max = last.max = last.value = String(segments.length);
  first.value = '1';
  get('[data-kind]').textContent =
    (list.live ? t('直播快照', 'Live snapshot') : t('点播', 'VOD')) + (segments[0].init ? ' · fMP4' : ' · TS');
  get('[data-duration]').textContent = duration(segments.reduce((n, s) => n + s.seconds, 0));
  get('[data-count]').textContent = last.value;
  get('[data-media]').hidden = false;
  configure();
}
get('form').onsubmit = (event) => {
  event.preventDefault();
  if (!downloading) void analyse();
};
quality.onchange = () => void analyse(true);
input.oninput = () => {
  resetSource();
  get('[data-quality]').hidden = true;
};

function pauseTask() {
  gate ??= new Promise<void>((resolve) => {
    resume = resolve;
  });
  pause.textContent = t('继续下载', 'Resume');
}
function resumeTask() {
  resume?.();
  resume = gate = undefined;
  pause.textContent = t('暂停下载', 'Pause');
}
pause.onclick = () => {
  if (gate) {
    resumeTask();
    report(t('正在下载…', 'Downloading…'));
  } else {
    pauseTask();
    report(t('已暂停，当前请求完成后等待继续。', 'Paused after current requests.'));
  }
};
cancel.onclick = () => {
  controller?.abort();
  resumeTask();
};
function lock(running: boolean) {
  downloading = running;
  input.disabled =
    quality.disabled =
    get<HTMLButtonElement>('[data-read]').disabled =
    get<HTMLFieldSetElement>('fieldset').disabled =
      running;
  pause.disabled = cancel.disabled = !running;
}

button.onclick = async () => {
  if (downloading || !selection.length) return;
  const task = new AbortController();
  controller = task;
  const mp4 = format.value === 'mp4';
  const base =
    nameField.value
      .trim()
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.(ts|mp4)$/i, '') || 'video';
  const filename = base + (mp4 ? '.mp4' : '.ts');
  const chunks: Blob[] = [];
  let file: FileSystemWritableFileStream | undefined;
  lock(true);
  clearOutput();
  resetProgress();
  report(t('正在下载…', 'Downloading…'));
  try {
    if (picker && stream.checked) {
      const handle = await picker.call(window, { suggestedName: filename });
      file = await handle.createWritable();
    }
    await downloadStream({
      segments: selection,
      clipped: first.valueAsNumber > 1,
      mp4,
      signal: task.signal,
      wait: async () => gate,
      retry: async (index) => {
        pauseTask();
        pause.textContent = t('重试失败分片', 'Retry failed');
        report(
          t(
            `分片 ${first.valueAsNumber + index} 多次失败，请检查网络后重试。`,
            `Segment ${first.valueAsNumber + index} failed. Check your network and retry.`
          ),
          true
        );
        await gate;
      },
      state(index, state) {
        const tile = grid.children[Math.floor((index * grid.children.length) / selection.length)];
        if (state === 'done') done++;
        if (
          state !== 'done' ||
          Math.floor(((index + 1) * grid.children.length) / selection.length) !==
            Math.floor((index * grid.children.length) / selection.length)
        )
          tile.className = state;
        updateProgress();
      },
      async write(bytes) {
        task.signal.throwIfAborted();
        if (!file && written + bytes.byteLength > 512 * 1024 * 1024) throw new HlsError('memory');
        const part = new Blob([new Uint8Array(bytes)]);
        if (file) await file.write(part);
        else chunks.push(part);
        written += part.size;
      }
    });
    task.signal.throwIfAborted();
    pause.disabled = cancel.disabled = true;
    if (file) await file.close();
    else {
      resultUrl = URL.createObjectURL(new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/mp2t' }));
      again.href = resultUrl;
      again.download = filename;
      again.hidden = false;
      again.click();
      if (mp4) {
        video.src = resultUrl;
        video.hidden = false;
      }
    }
    report(t('下载完成，已合并所有选中分片。', 'Finished merging the selected segments.'));
  } catch (cause) {
    const cancelled = task.signal.aborted || (cause instanceof DOMException && cause.name === 'AbortError');
    task.abort();
    await file?.abort().catch(() => {});
    report(
      cancelled ? t('已取消下载。', 'Download cancelled.') : errors[cause instanceof HlsError ? cause.reason : 'save'],
      !cancelled
    );
  } finally {
    resumeTask();
    lock(false);
  }
};
