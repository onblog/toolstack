type Label = { zh: string; en: string };

export const templateGroups = {
  general: { zh: '通用', en: 'General' },
  tech: { zh: '互联网与技术', en: 'Technology' },
  finance: { zh: '金融与咨询', en: 'Finance & consulting' },
  creative: { zh: '设计与传媒', en: 'Design & media' },
  commerce: { zh: '市场与电商', en: 'Marketing & retail' },
  industry: { zh: '工程与制造', en: 'Engineering' },
  education: { zh: '教育与科研', en: 'Education & research' },
  health: { zh: '医疗与医药', en: 'Healthcare' },
  business: { zh: '法律与职能', en: 'Corporate & law' }
};

type Group = keyof typeof templateGroups;
export const layouts = {
  portrait: { zh: '图文精选', en: 'Portrait collection' },
  paper: { zh: '简约单栏', en: 'Classic' },
  aside: { zh: '个人侧栏', en: 'Sidebar' },
  path: { zh: '时间轴', en: 'Timeline' },
  margin: { zh: '侧边标题', en: 'Margin titles' },
  columns: { zh: '分栏排版', en: 'Columns' },
  studio: { zh: '作品集', en: 'Portfolio' },
  number: { zh: '数字索引', en: 'Numbered' },
  record: { zh: '履历表', en: 'Records' },
  panel: { zh: '模块分区', en: 'Panels' },
  lead: { zh: '重点摘要', en: 'Highlights' }
};

type Layout = keyof typeof layouts;

// Local font stacks keep the gallery and selection independent of CDN loading.
export function typography(
  fontId: 'system' | 'songti' | 'heiti' | 'kaiti' | 'fangsong',
  globalFontSize: number, h1FontSize: number, h2FontSize: number, h3FontSize: number,
  lineHeight: number, paragraphSpacing: number
) {
  return { fontId, globalFontSize, h1FontSize, h2FontSize, h3FontSize, lineHeight, paragraphSpacing };
}

export interface ResumeTheme {
  typography: ReturnType<typeof typography>;
  pageMargin?: number;
  alignDates?: boolean;
  id: string;
  accent: string;
  label: Label;
  note: Label;
  group?: Group;
  layout: Layout;
  outline?: Label;
  keywords?: string;
}

function role(group: Exclude<Group, 'general'>, id: string, zh: string, en: string, accent: string,
  layout: Layout, typography: ResumeTheme['typography'], cn: string, english: string, keywords: string): ResumeTheme {
  return {
    group, id, label: { zh, en }, accent, layout, typography, keywords,
    outline: { zh: cn, en: english },
    note: { zh: '建议章节：' + cn, en: 'Suggested sections: ' + english }
  };
}

export const portraitTemplates = [
  role('creative', 'peony', '产品设计师', 'Product designer', '#c8417c', 'portrait', typography('heiti', 13, 30, 18, 15, 1.5, .5),
    '个人简介 · 教育背景 · 专业技能 · 工作经历', 'Profile · Education · Skills · Experience', '玫粉 作品集 交互 双栏'),
  role('commerce', 'linen', '品牌传播', 'Communications', '#755b43', 'portrait', typography('system', 13, 27, 16, 15, 1.4, .25),
    '专业技能 · 个人优势 · 工作经历 · 教育经历', 'Skills · Strengths · Experience · Education', '奶咖 公关 时间轴'),
  role('business', 'clay', '项目协调', 'Project coordinator', '#895b48', 'portrait', typography('system', 13, 30, 17, 15, 1.4, .25),
    '教育背景 · 工作经历 · 语言能力 · 专业技能', 'Education · Experience · Languages · Skills', '陶土 棕色 侧栏'),
  role('creative', 'sakura', '平面设计实习', 'Graphic design intern', '#ac5752', 'portrait', typography('system', 13, 28, 16, 15, 1.5, .5),
    '自我评价 · 教育背景 · 实习经历 · 个人技能', 'Profile · Education · Internships · Skills', '樱花 粉色 校招 视觉'),
  role('tech', 'aurora', '软件开发实习', 'Software intern', '#66569e', 'portrait', typography('system', 13, 27, 17, 15, 1.4, .25),
    '教育经历 · 实习经历 · 专业技能 · 兴趣爱好', 'Education · Internships · Skills · Interests', '极光 渐变 程序员 校招'),
  role('creative', 'graphite', '美术指导', 'Art director', '#242424', 'portrait', typography('heiti', 13, 30, 17, 15, 1.5, .5),
    '教育背景 · 工作经历 · 个人技能 · 自我评价', 'Education · Experience · Skills · Profile', '炭黑 创意 深色 侧栏'),
  role('tech', 'origami', '移动端测试', 'Mobile QA', '#484548', 'portrait', typography('system', 13, 30, 17, 15, 1.4, .25),
    '求职意向 · 技能特长 · 教育经历 · 工作经历', 'Objective · Skills · Education · Experience', '折纸 Android 测试工程师'),
  role('education', 'cobalt', '数学教师', 'Math teacher', '#406695', 'portrait', typography('system', 13, 26, 17, 15, 1.4, .25),
    '教育背景 · 实习经历 · 技能证书 · 自我评价', 'Education · Internships · Certificates · Profile', '靛蓝 师范 校园经历'),
  role('creative', 'silver', '视觉传达', 'Visual communication', '#252525', 'portrait', typography('heiti', 13, 30, 17, 15, 1.5, .5),
    '教育背景 · 实习经历 · 兴趣爱好 · 个人技能', 'Education · Internships · Interests · Skills', '银灰 黑白 极简'),
  role('finance', 'mocha', '金融分析师', 'Financial analyst', '#785944', 'portrait', typography('system', 13, 28, 18, 15, 1.4, .25),
    '教育背景 · 求职意向 · 工作经历 · 技能特长', 'Education · Objective · Experience · Skills', '摩卡 咖啡色 证券 时间轴')
];

export const industryTemplates = [
  role('tech', 'backend', '后端开发', 'Backend engineer', '#164d76', 'path', typography('system', 14, 25, 18, 16, 1.4, 0.5),
    '技术栈 · 系统架构 · 项目经验 · 性能优化', 'Tech stack · Architecture · Projects · Performance', '程序员 Java Python Go 软件开发'),
  role('tech', 'frontend', '前端开发', 'Frontend engineer', '#006d77', 'aside', typography('system', 13, 22, 17, 15, 1.5, 0.5),
    '核心技能 · 代表作品 · 工程实践 · 用户体验', 'Skills · Portfolio · Engineering · UX', '程序员 Web React Vue JavaScript'),
  role('tech', 'data', '数据分析', 'Data analyst', '#285699', 'columns', typography('system', 13, 25, 17, 15, 1.4, 0.5),
    '分析工具 · 业务洞察 · 分析项目 · 决策成果', 'Tools · Insights · Projects · Impact', 'BI SQL Python 数据科学'),
  role('tech', 'ml', '算法工程', 'ML engineer', '#514493', 'number', typography('system', 13, 25, 18, 15, 1.5, 0.25),
    '研究方向 · 模型与指标 · 工程落地 · 论文专利', 'Research · Benchmarks · Deployment · Papers', 'AI 算法工程师 机器学习 人工智能'),
  role('tech', 'product', '产品经理', 'Product manager', '#126256', 'columns', typography('system', 14, 28, 18, 16, 1.5, 0.25),
    '产品方向 · 用户研究 · 产品迭代 · 增长成果', 'Focus · User research · Releases · Growth', 'PM 互联网 需求 B端'),
  role('finance', 'bank', '商业银行', 'Banking', '#233e63', 'record', typography('system', 14, 25, 18, 16, 1.4, 0.25),
    '从业资格 · 客户服务 · 业务业绩 · 合规记录', 'Licences · Clients · Results · Compliance', '柜员 客户经理 信贷'),
  role('finance', 'invest', '证券投研', 'Equity research', '#204e46', 'paper', typography('system', 14, 25, 18, 16, 1.4, 0.25),
    '覆盖行业 · 研究报告 · 估值建模 · 实习经历', 'Coverage · Reports · Valuation · Internships', '券商 投资 基金 CFA'),
  role('finance', 'audit', '审计会计', 'Audit & accounting', '#36405b', 'margin', typography('system', 13, 24, 16, 15, 1.4, 0.25),
    '专业资质 · 审计项目 · 财务核算 · 内控经验', 'Credentials · Audits · Accounting · Controls', '四大 财务 CPA 注册会计师'),
  role('finance', 'consult', '管理咨询', 'Consulting', '#24446c', 'margin', typography('system', 14, 26, 17, 16, 1.5, 0.25),
    '行业专长 · 咨询项目 · 解决方案 · 客户成果', 'Expertise · Cases · Solutions · Results', '战略 分析师 MBA'),
  role('finance', 'risk', '风险管理', 'Risk management', '#68364c', 'record', typography('system', 13, 24, 17, 15, 1.5, 0.25),
    '风险领域 · 量化模型 · 风控策略 · 监测成效', 'Risk profile · Models · Controls · Monitoring', '保险 精算 FRM 风控'),
  role('creative', 'ux', '交互设计', 'UX designer', '#764289', 'studio', typography('system', 14, 29, 19, 16, 1.5, 0.5),
    '作品集 · 用户研究 · 交互案例 · 设计系统', 'Portfolio · Research · Case studies · Design systems', 'UI UX Figma 体验设计'),
  role('creative', 'visual', '视觉设计', 'Visual designer', '#993a26', 'aside', typography('heiti', 14, 23, 19, 16, 1.5, 0.5),
    '作品精选 · 品牌项目 · 设计工具 · 获奖经历', 'Portfolio · Branding · Tools · Awards', '平面设计 美工 插画'),
  role('creative', 'editor', '出版编辑', 'Editor', '#6b3347', 'number', typography('songti', 15, 29, 20, 17, 1.6, 0.75),
    '编辑方向 · 代表出版物 · 选题策划 · 文字作品', 'Editorial focus · Books · Pitches · Writing', '媒体 记者 文化 文案'),
  role('creative', 'film', '影视制作', 'Video producer', '#283142', 'studio', typography('heiti', 14, 30, 20, 17, 1.5, 0.75),
    '作品链接 · 制作经历 · 后期技能 · 播放表现', 'Showreel · Credits · Editing · Reach', '视频 剪辑 摄影 导演'),
  role('creative', 'game', '游戏策划', 'Game designer', '#58449a', 'studio', typography('heiti', 14, 27, 18, 16, 1.5, 0.5),
    '游戏作品 · 玩法设计 · 数值平衡 · 上线反馈', 'Games · Mechanics · Balancing · Feedback', '游戏设计 关卡 Unity'),
  role('commerce', 'retail', '电商运营', 'E-commerce', '#984711', 'columns', typography('system', 13, 26, 17, 15, 1.5, 0.25),
    '店铺规模 · 活动策划 · 转化优化 · 销售业绩', 'Store profile · Campaigns · Conversion · Sales', '淘宝 京东 跨境 直播'),
  role('commerce', 'brand', '品牌营销', 'Brand marketing', '#942f53', 'studio', typography('system', 14, 30, 19, 16, 1.6, 0.5),
    '品牌定位 · 营销案例 · 媒介投放 · 传播效果', 'Positioning · Campaigns · Media · Impact', '广告 公关 快消 市场'),
  role('commerce', 'sales', '销售管理', 'Sales lead', '#1b5488', 'aside', typography('system', 13, 20, 17, 15, 1.4, 0.5),
    '销售业绩 · 大客户开发 · 渠道建设 · 团队管理', 'Sales · Key accounts · Channels · Leadership', '销售总监 客户经理 BD 商务'),
  role('commerce', 'social', '新媒体运营', 'Social media', '#00695e', 'lead', typography('system', 14, 29, 19, 16, 1.6, 0.5),
    '账号矩阵 · 内容策划 · 代表作品 · 用户增长', 'Channels · Content · Work samples · Growth', '自媒体 公众号 小红书 社群'),
  role('commerce', 'trade', '国际贸易', 'Global trade', '#136085', 'lead', typography('system', 14, 26, 18, 16, 1.5, 0.25),
    '语言能力 · 海外市场 · 订单履约 · 客户拓展', 'Languages · Markets · Delivery · Accounts', '外贸 英语 进出口 海外销售'),
  role('industry', 'mechanical', '机械设计', 'Mechanical design', '#3e5364', 'number', typography('heiti', 14, 26, 18, 16, 1.4, 0.5),
    '设计工具 · 设备项目 · 工艺改进 · 专利成果', 'CAD tools · Equipment · Processes · Patents', '机械工程师 CAD 制造业 汽车'),
  role('industry', 'embedded', '电子与嵌入式', 'Embedded systems', '#12586c', 'panel', typography('system', 13, 25, 17, 15, 1.5, 0.25),
    '软硬件平台 · 研发项目 · 调试验证 · 量产经验', 'Platforms · R&D · Validation · Production', '芯片 通信 硬件 单片机 PCB'),
  role('industry', 'civil', '建筑工程', 'Construction', '#765133', 'panel', typography('heiti', 14, 26, 18, 16, 1.5, 0.25),
    '执业资格 · 工程概况 · 现场管理 · 竣工验收', 'Licences · Projects · Site work · Handover', '土木 施工 建造师 房地产'),
  role('industry', 'quality', '质量管理', 'Quality engineer', '#225891', 'record', typography('system', 13, 24, 16, 14, 1.4, 0.25),
    '质量体系 · 检测标准 · 缺陷分析 · 改进成效', 'Systems · Testing · Root causes · Improvements', '品控 质检 ISO QA'),
  role('industry', 'supply', '供应链物流', 'Supply chain', '#356334', 'path', typography('system', 14, 24, 18, 16, 1.5, 0.25),
    '供应商管理 · 采购项目 · 库存周转 · 成本优化', 'Vendors · Sourcing · Inventory · Savings', '仓储 配送 运输 采购'),
  role('education', 'teacher', '中小学教师', 'School teacher', '#246157', 'path', typography('kaiti', 15, 28, 19, 17, 1.6, 0.5),
    '教师资格 · 教学经历 · 课程设计 · 育人成果', 'Credentials · Teaching · Lessons · Outcomes', '老师 教招 班主任'),
  role('education', 'research', '学术研究', 'Academic CV', '#31394a', 'paper', typography('songti', 14, 26, 19, 16, 1.6, 0.5),
    '教育背景 · 研究课题 · 发表论文 · 学术会议', 'Education · Research · Publications · Conferences', '科研 博士 高校 博士后'),
  role('education', 'graduate', '应届生校招', 'New graduate', '#22598c', 'columns', typography('system', 14, 26, 18, 16, 1.4, 0.25),
    '教育背景 · 实习经历 · 校园实践 · 荣誉奖项', 'Education · Internships · Campus · Honours', '大学生 学生 社团 暑期实习'),
  role('education', 'admission', '升学申请', 'Graduate study', '#683d73', 'lead', typography('songti', 15, 27, 19, 17, 1.5, 0.5),
    '教育背景 · 核心课程 · 科研实践 · 竞赛奖项', 'Education · Coursework · Research · Awards', '留学 保研 考研复试 研究生'),
  role('education', 'training', '培训讲师', 'Trainer', '#90511e', 'number', typography('system', 14, 27, 19, 17, 1.6, 0.5),
    '授课领域 · 课程研发 · 培训项目 · 学员反馈', 'Expertise · Courses · Workshops · Feedback', '职业教育 培训师 人才发展'),
  role('health', 'clinical', '临床医生', 'Physician', '#085c76', 'margin', typography('system', 14, 25, 17, 16, 1.5, 0.5),
    '执业资质 · 规培经历 · 临床技能 · 科研成果', 'Licences · Residency · Clinical skills · Research', '医院 医师 住院医'),
  role('health', 'nursing', '护理健康', 'Nursing', '#116e68', 'aside', typography('system', 14, 22, 18, 16, 1.5, 0.25),
    '护理资质 · 科室轮转 · 专科护理 · 患者服务', 'Licences · Rotations · Nursing skills · Patient care', '护士 健康管理'),
  role('health', 'pharma', '药物研发', 'Drug development', '#46549a', 'lead', typography('system', 14, 25, 17, 16, 1.5, 0.25),
    '研究领域 · 实验技术 · 研发课题 · 申报成果', 'Research · Lab skills · Studies · Submissions', '药学 制药 药剂 生物'),
  role('health', 'trial', '临床研究', 'Clinical research', '#22586a', 'panel', typography('system', 14, 25, 18, 16, 1.5, 0.25),
    '项目阶段 · 中心管理 · 质量控制 · 合规培训', 'Trials · Sites · Quality · Training', 'CRA CRC 临床试验'),
  role('health', 'device', '医疗器械', 'Medical devices', '#27644a', 'panel', typography('system', 14, 27, 18, 16, 1.4, 0.5),
    '产品方向 · 研发验证 · 注册经验 · 上市支持', 'Products · Validation · Registration · Launch', '器械研发 医疗设备 注册专员'),
  role('business', 'legal', '律师法务', 'Legal counsel', '#463344', 'paper', typography('songti', 15, 27, 19, 17, 1.6, 0.5),
    '执业资格 · 业务领域 · 代表案件 · 合规经验', 'Admission · Practice · Cases · Compliance', '律所 法律 合同'),
  role('business', 'hr', '人力资源', 'Human resources', '#793951', 'lead', typography('system', 14, 28, 19, 16, 1.5, 0.5),
    '负责模块 · 招聘成果 · 组织发展 · 员工关系', 'HR scope · Hiring · Talent · Relations', 'HRBP 人事 猎头'),
  role('business', 'office', '行政文秘', 'Administration', '#445372', 'margin', typography('songti', 14, 26, 18, 16, 1.5, 0.5),
    '办公技能 · 行政经历 · 会议组织 · 流程优化', 'Tools · Operations · Events · Processes', '助理 秘书 文员'),
  role('business', 'public', '公共服务', 'Public service', '#703438', 'record', typography('fangsong', 15, 26, 17, 16, 1.5, 0.25),
    '教育背景 · 基层经历 · 公共项目 · 表彰奖励', 'Education · Fieldwork · Projects · Honours', '公务员 事业单位 国企 社工'),
  role('business', 'manager', '项目管理', 'Project manager', '#285068', 'path', typography('heiti', 14, 27, 19, 16, 1.5, 0.5),
    '管理规模 · 重点项目 · 交付成果 · 团队建设', 'Scope · Projects · Delivery · Leadership', 'PMP 项目经理 管理层 PMO')
] satisfies ResumeTheme[];

export const templateClasses = (theme: ResumeTheme) => `theme-${theme.id} layout-${theme.layout}`;

export function templateSections(template: ResumeTheme, locale: 'zh' | 'en'): string[] {
  if (template.outline) return template.outline[locale].split(' · ');
  return locale === 'zh'
    ? ['工作经历', '教育背景', '专业技能', '项目经验']
    : ['Experience', 'Education', 'Skills', 'Projects'];
}

export function templateOutline(template: ResumeTheme, locale: 'zh' | 'en'): string {
  const zh = locale === 'zh';
  const name = zh ? '# 姓名' : '# Name';
  const contact = zh ? 'icon:phone 电话    icon:email 邮箱    icon:location 城市'
    : 'icon:phone Phone    icon:email Email    icon:location City';
  const role = template.group ? template.label[locale] : (zh ? '目标岗位' : 'Target role');
  const sections = templateSections(template, locale).map(section => '## ' + section + '\n\n- ');
  return [name, contact, 'icon:target ' + role, ...sections].join('\n\n');
}
