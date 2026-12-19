/**
 * App icon size sets and the manifest / markup they imply.
 *
 * Kept free of the DOM so the tables and generated output can be verified with plain
 * Node (see `scripts/verify-app-icon.mts`); the workspace only renders PNGs from
 * `renderSquare` using the sizes listed here.
 */

export interface IconEntry {
  /** File name without extension, as the platform expects it. */
  name: string;
  /** Square edge length in pixels. */
  size: number;
  /** Optional note shown next to the entry. */
  note?: { en: string; zh: string };
}

export interface IconGroup {
  id: 'ios' | 'android' | 'web';
  label: string;
  entries: IconEntry[];
}

/** Sizes Apple lists for a universal iOS app icon. */
export const iconGroups: IconGroup[] = [
  {
    id: 'ios',
    label: 'iOS',
    entries: [
      { name: 'icon-20@2x', size: 40, note: { en: 'notification', zh: '通知' } },
      { name: 'icon-20@3x', size: 60, note: { en: 'notification', zh: '通知' } },
      { name: 'icon-29@2x', size: 58, note: { en: 'settings', zh: '设置' } },
      { name: 'icon-29@3x', size: 87, note: { en: 'settings', zh: '设置' } },
      { name: 'icon-40@2x', size: 80, note: { en: 'spotlight', zh: '聚焦' } },
      { name: 'icon-40@3x', size: 120, note: { en: 'spotlight', zh: '聚焦' } },
      { name: 'icon-60@2x', size: 120, note: { en: 'home screen', zh: '主屏幕' } },
      { name: 'icon-60@3x', size: 180, note: { en: 'home screen', zh: '主屏幕' } },
      { name: 'icon-76@2x', size: 152, note: { en: 'iPad', zh: 'iPad' } },
      { name: 'icon-83.5@2x', size: 167, note: { en: 'iPad Pro', zh: 'iPad Pro' } },
      { name: 'icon-1024', size: 1024, note: { en: 'App Store', zh: 'App Store' } }
    ]
  },
  {
    id: 'android',
    label: 'Android',
    entries: [
      { name: 'mipmap-mdpi', size: 48 },
      { name: 'mipmap-hdpi', size: 72 },
      { name: 'mipmap-xhdpi', size: 96 },
      { name: 'mipmap-xxhdpi', size: 144 },
      { name: 'mipmap-xxxhdpi', size: 192 }
    ]
  },
  {
    id: 'web',
    label: 'Web / PWA',
    entries: [
      { name: 'apple-touch-icon', size: 180 },
      { name: 'icon-192', size: 192 },
      { name: 'icon-512', size: 512 }
    ]
  }
];

/** Several iOS slots share a pixel size (120 appears twice), so render each once. */
export const uniqueSizes = (groups: IconGroup[] = iconGroups): number[] =>
  [...new Set(groups.flatMap((group) => group.entries.map((entry) => entry.size)))].sort((a, b) => a - b);

export const groupById = (id: IconGroup['id']): IconGroup => {
  const found = iconGroups.find((group) => group.id === id);
  if (!found) throw new Error(`unknown icon group: ${id}`);
  return found;
};

export interface ManifestInput {
  name: string;
  shortName: string;
  themeColor: string;
  background: string;
}

export const buildManifest = (input: ManifestInput, group: IconGroup = groupById('web')): string =>
  `${JSON.stringify(
    {
      name: input.name,
      short_name: input.shortName,
      // Only PWA icons belong here; apple-touch-icon is an iOS <link>, not a manifest entry.
      icons: group.entries
        .filter((entry) => entry.name.startsWith('icon-'))
        .map((entry) => ({
          src: `/${entry.name}.png`,
          sizes: `${entry.size}x${entry.size}`,
          type: 'image/png'
        })),
      theme_color: input.themeColor,
      background_color: input.background,
      display: 'standalone',
      start_url: '/'
    },
    null,
    2
  )}\n`;

export const buildHtmlSnippet = (group: IconGroup = groupById('web')): string =>
  [
    ...group.entries
      .filter((entry) => entry.name.startsWith('apple-touch'))
      .map((entry) => `<link rel="apple-touch-icon" sizes="${entry.size}x${entry.size}" href="/${entry.name}.png" />`),
    '<link rel="manifest" href="/manifest.webmanifest" />'
  ].join('\n');

export const buildIosNote = (zh: boolean): string =>
  zh ? 'App Store 的 1024 图标不能带透明通道，iOS 会自行加圆角。' : 'The 1024 App Store icon must be opaque; iOS applies the rounded corners itself.';
