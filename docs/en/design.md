# Toolstack design notes

Toolstack uses a single light theme and a restrained, content-first visual language.

- Brand: `Toolstack` in English, `工具栈` in Chinese. The brand name has one source in `src/lib/i18n.ts`.
- Each tool page puts the workspace in the first viewport; explanations, FAQ, related tools, and comments follow below.
- Category colour is used only for small accents (section dots and icon backgrounds), never for large card fills.
- Spacing, radius, colour, and typography use the tokens in `src/styles/global.css`.
- Navigation uses six high-frequency categories in the header; all seven categories are listed on the home page.
- Icons are SVG; the runtime icon set is authored for the site and favicons are generated from the SVG source.

See `docs/zh-CN/design.md` for the detailed Chinese design specification.
