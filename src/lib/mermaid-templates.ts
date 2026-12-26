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
    P[生产者] -->|计算执行时间<br/>写入延迟任务| Z["ZSET 延迟队列<br/>delay:order"]
    S[扫描线程] -->|拉取到期任务| Z
    Z -->|移除到期任务<br/>加入待处理队列| Q["List 待处理队列<br/>queue:order"]

    R[兜底扫描线程] -->|定时扫描| L["List 处理中队列<br/>processing:order"]
    R -->|检测超时消息| T["移除已超时任务<br/>重新投递到待处理队列"]
    T --> Q
    Q -->|取出任务| W
    W[消费线程] -->|处理前暂存| L
    W -->|执行业务逻辑| F{处理成功？}
    F -->|是| G[移除已处理消息]
    G --> H[消费结束]
    G -->|记录处理耗时| O[更新监控指标]
    F -->|否| I{达到重试上限？}
    I -->|否| J["更新重试计数<br/>retry:order + 1"]
    J --> K[重新入队]
    K --> B["List 待处理队列<br/>queue:order"]
    I -->|是| M[转移失败消息]
    M --> D["List 死信队列<br/>dead:order"]
    D --> A[人工排查与重试]

    classDef source fill:#e1f3ff,stroke:#2196ee
    classDef worker fill:#ed9afa,stroke:#5485ff
    classDef queue fill:#fff3df,stroke:#ff892d
    classDef ready fill:#e7f6ea,stroke:#459557
    classDef failed fill:#ffebed,stroke:#ec454c
    classDef delay fill:#f5e9fa,stroke:#ac47cc
    class P source
    class S,R,W worker
    class Z delay
    class L queue
    class Q,B ready
    class D failed`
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
