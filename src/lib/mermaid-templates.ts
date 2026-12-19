/**
 * Starter snippets for the Mermaid editor.
 *
 * Kept as data so the editor, the "insert sample" action and any future tests share one
 * source of truth about which diagram types are advertised.
 */

import type { Locale } from '../data/tools';

export interface MermaidTemplate {
  id: string;
  label: Record<Locale, string>;
  /** Mermaid keyword this template demonstrates. */
  syntax: string;
  code: string;
}

export const mermaidTemplates: MermaidTemplate[] = [
  {
    id: 'flowchart',
    label: { en: 'Flowchart', zh: '流程图' },
    syntax: 'flowchart',
    code: `flowchart TD
    A[开始] --> B{是否登录?}
    B -->|是| C[加载主页]
    B -->|否| D[跳转登录页]
    C --> E[结束]
    D --> E`
  },
  {
    id: 'sequence',
    label: { en: 'Sequence', zh: '序列图' },
    syntax: 'sequenceDiagram',
    code: `sequenceDiagram
    participant U as 用户
    participant A as 应用
    participant D as 数据库
    U->>A: 提交登录
    A->>D: 查询账号
    D-->>A: 返回记录
    A-->>U: 登录成功`
  },
  {
    id: 'class',
    label: { en: 'Class', zh: '类图' },
    syntax: 'classDiagram',
    code: `classDiagram
    class Tool {
        +String slug
        +String title
        +render() String
    }
    class Converter {
        +convert(input) String
    }
    Tool <|-- Converter
    Converter --> Tool : extends`
  },
  {
    id: 'state',
    label: { en: 'State', zh: '状态图' },
    syntax: 'stateDiagram-v2',
    code: `stateDiagram-v2
    [*] --> 待处理
    待处理 --> 进行中: 开始
    进行中 --> 已完成: 通过
    进行中 --> 待处理: 打回
    已完成 --> [*]`
  },
  {
    id: 'er',
    label: { en: 'ER diagram', zh: 'ER 图' },
    syntax: 'erDiagram',
    code: `erDiagram
    USER ||--o{ ORDER : places
    ORDER ||--|{ ORDER_ITEM : contains
    USER {
        string email
        string name
    }
    ORDER {
        int id
        date created_at
    }`
  },
  {
    id: 'gantt',
    label: { en: 'Gantt', zh: '甘特图' },
    syntax: 'gantt',
    code: `gantt
    title 项目排期
    dateFormat YYYY-MM-DD
    section 设计
    需求梳理      :a1, 2026-01-05, 4d
    原型评审      :a2, after a1, 3d
    section 开发
    前端实现      :b1, after a2, 10d
    后端实现      :b2, after a2, 12d
    联调          :b3, after b1, 4d`
  },
  {
    id: 'pie',
    label: { en: 'Pie', zh: '饼图' },
    syntax: 'pie',
    code: `pie showData
    title 流量来源
    "搜索引擎" : 52
    "直接访问" : 24
    "外部链接" : 16
    "社交媒体" : 8`
  },
  {
    id: 'journey',
    label: { en: 'User journey', zh: '用户旅程' },
    syntax: 'journey',
    code: `journey
    title 下单流程
    section 浏览
      打开首页: 5: 用户
      搜索商品: 4: 用户
    section 下单
      加入购物车: 5: 用户
      支付: 3: 用户, 系统`
  },
  {
    id: 'gitgraph',
    label: { en: 'Git graph', zh: 'Git 图' },
    syntax: 'gitGraph',
    code: `gitGraph
    commit id: "init"
    branch feature
    checkout feature
    commit id: "add tool"
    commit id: "add tests"
    checkout main
    merge feature
    commit id: "release"`
  },
  {
    id: 'mindmap',
    label: { en: 'Mind map', zh: '思维导图' },
    syntax: 'mindmap',
    code: `mindmap
  root((Toolstack))
    图片工具
      压缩
      裁剪
      去水印
    文本工具
      编码解码
      文本对比
    开发者工具
      Token 计算
      证件照`
  }
];

export const findTemplate = (id: string): MermaidTemplate | undefined => mermaidTemplates.find((template) => template.id === id);

export const DEFAULT_TEMPLATE = 'flowchart';

/** Mermaid themes paired with the site's own theme switch. */
export const mermaidTheme = (siteTheme: string | undefined): string => (siteTheme === 'light' ? 'default' : 'dark');

export interface RenderResult {
  svg: string;
  /** Largest width/height declared by the diagram, used for the PNG export. */
  width?: number;
  height?: number;
}

/**
 * Pulls the viewBox out of rendered SVG so the PNG export can size its canvas.
 * Mermaid writes `viewBox="0 0 W H"` and no explicit width/height attributes.
 */
export const readSvgSize = (svg: string): { width?: number; height?: number } => {
  const viewBox = /viewBox="([\d.\-\s]+)"/.exec(svg);
  if (!viewBox) return {};
  const parts = viewBox[1].trim().split(/\s+/).map(Number);
  if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) return {};
  return { width: parts[2], height: parts[3] };
};

/** A file name that will not collide when several diagrams are exported. */
export const exportFileName = (kind: 'svg' | 'png', stamp: string): string => `mermaid-${stamp}.${kind}`;
