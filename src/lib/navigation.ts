import type { ModuleKey, UserRole } from '@/lib/types'

// ============ 导航色系与角标（对照 HTML 原型 V3.12） ============
export type NavPhase = 'blue' | 'teal' | 'amber' | 'purple' | 'gray'
export type NavBadgeType = 'red' | 'blue' | 'amber'
export interface NavBadge {
  n: number
  type: NavBadgeType
}

// 模块色板（与 HTML 原型 phaseColors 完全一致）
export const PHASE_COLORS: Record<NavPhase, string> = {
  blue: '#185FA5',
  teal: '#0F6E56',
  amber: '#854F0B',
  purple: '#534AB7',
  gray: '#5F5E5A',
}

export type NavigationSubItem = {
  key: string
  label: string
  description: string
  existingView?: ModuleKey
  ai?: boolean // 是否嵌入 AI 能力（侧栏显示 AI 标签）
  demo?: boolean // 原型标记为已有完整实现的演示页（侧栏显示 ▶）
  badge?: NavBadge // 角标：运行时由后端计算，此处仅预留类型，不硬编码演示数字
}

export type NavigationModule = {
  key: ModuleKey
  label: string
  icon: string
  phase: NavPhase
  roles: UserRole[]
  items: NavigationSubItem[]
}

// AI Agent 模块下「Agent 对话」是唯一硬编码二级菜单。
// 销售打法/业务记忆/自动触发/运行质量 4 个预置 skills 分类及任意自定义分类，
// 由侧栏从 /api/agent/skills 动态追加（见 crm-sidebar.tsx 的 AihubDynamicItems）。
// 导航数据源共 43 条硬编码二级菜单 + aihub 动态分类。
export const AIHUB_MODULE_KEY: ModuleKey = 'aihub'

// HTML 原型（V3.12）的 43 条硬编码二级菜单是导航验收基准（aihub 4 条预置分类改为动态）。
export const NAVIGATION_MODULES: NavigationModule[] = [
  {
    key: 'workbench', label: '工作台', icon: 'LayoutDashboard', phase: 'blue',
    roles: ['sales', 'sales_manager', 'finance', 'management', 'super_admin'],
    items: [
      { key: 'role-workbench', label: '角色工作台', description: '按当前角色进入既有工作台。', existingView: 'workbench', ai: true },
      { key: 'morning-view', label: '晨会视图', description: '晨会四卡：优先级结论、高风险金额、待协同、今日动作 + 客户动态明细。', existingView: 'morning_view', ai: true },
      { key: 'operating-brief', label: '经营简报', description: '按角色聚合的经营简报：核心 KPI、销售管道、团队业绩、回款与风险、行动项。', existingView: 'operating_brief', ai: true },
      { key: 'todo-list', label: '待办清单', description: '复用既有活动记录与待办列表。', existingView: 'activities' },
      { key: 'followup-pipeline', label: '跟进与管道', description: '商机阶段管道与跟进推进一体化看板。', existingView: 'opportunities', ai: true },
      { key: 'approval-center', label: '审批中心', description: '待我审批（报价/折扣/低毛利/单证/放行）与审批历史。AI 只标注风险，不做决定。', existingView: 'approvals' },
    ],
  },
  {
    key: 'acquisition', label: '获客中心', icon: 'Funnel', phase: 'teal',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'lead-pool', label: '线索池', description: '复用既有询盘与线索列表。', existingView: 'inquiries' },
      { key: 'lead-finder', label: 'AI 找客户', description: '海外目标官网邮箱/社媒探测雷达，一键去重转入客户库。', existingView: 'lead_finder', ai: true },
      { key: 'outreach-sequences', label: '多轮开发信', description: '3 轮外贸开发信模板序列，一键推送至 Hostinger 15 邮箱发信队列。', existingView: 'outreach', ai: true },
      { key: 'website-inquiries', label: '网站询盘', description: '接收 nexfab3d.com 官网表单 HMAC Webhook，自动建客与入池。', existingView: 'website_leads', ai: true },
      { key: 'social-operations', label: '社媒运营', description: '复用既有社媒运营页面。', existingView: 'social_media', ai: true },
    ],
  },
  {
    key: 'customer', label: '客户管理', icon: 'Users', phase: 'teal',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'customer-records', label: '客户档案与公池', description: '未成交客户 / 已成交客户 / 客户公池（认领与退回）/ 全部客户。', existingView: 'customers', ai: true },
      { key: 'customer-profile', label: '客户画像', description: '客户全维度画像：商机阶段分布、订单回款、活动时间线、AI 评分。', existingView: 'customer_profile', ai: true },
      { key: 'peer-management', label: '同行管理', description: '独立管理行业竞争对手、可调货工厂与外贸同行档案。', existingView: 'peers' },
    ],
  },
  {
    key: 'pipeline', label: '商机中心', icon: 'Target', phase: 'teal',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'sales-pipeline', label: '销售管道', description: '商机管道看板：阶段拖拽流转、金额与赢单率统计。', existingView: 'opportunities', ai: true },
      { key: 'followup-tasks', label: '跟进任务', description: '跟进任务列表、状态流转与到期提醒。', existingView: 'followup_tasks', ai: true },
      { key: 'aftersales-retention', label: '售后与复购', description: '成交客户复购窗口与售后跟进。', existingView: 'aftersales', ai: true },
    ],
  },
  {
    key: 'comms', label: '沟通中心', icon: 'MessageSquare', phase: 'teal',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'email-management', label: '邮件协同分析', description: 'Hostinger 15 邮箱同步 + Muse AI 多邮件客户分析 + 直连发信队列。', existingView: 'mail_collab', ai: true },
      { key: 'whatsapp', label: 'WhatsApp', description: '独立 WhatsApp 外贸沟通插件（Baileys/Meta + AI 实时翻译）。', existingView: 'whatsapp', ai: true },
      { key: 'auto-reply', label: '自动回复与企微推送', description: 'AI 关键词自动回复草稿规则与企业微信群机器人高意向通知。', existingView: 'auto_reply', ai: true },
    ],
  },
  {
    key: 'product', label: '产品知识库', icon: 'PackageSearch', phase: 'amber',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'product-pim', label: '产品库（PIM）', description: '复用既有产品资料库。', existingView: 'products', ai: true },
      { key: 'supplier-center', label: '供应商与批量导入', description: '公司共享供应商库、Excel/CSV 批量导入与邮件客户分级导入。', existingView: 'suppliers' },
      { key: 'share-bundles', label: '资料打包分享', description: '勾选多款 3D 耗材生成免登录公开产品与 TDS 链接并统计浏览次数。', existingView: 'share_bundles' },
      { key: 'rag-qa', label: 'RAG 知识库问答', description: '自然语言问产品问题，答案只引用已审核、未过期文档并标注来源，资料不足明确拒答。', existingView: 'rag_qa', ai: true },
    ],
  },
  {
    key: 'quote', label: '报价中心', icon: 'Tag', phase: 'amber',
    roles: ['sales', 'sales_manager', 'management', 'super_admin'],
    items: [
      { key: 'quick-quote', label: 'NexFab 快速报价', description: '91-SKU 3D耗材目录、颜色级联、FX=7、双击改出厂成本、TDS弹窗与PI导出。', existingView: 'quick_quote', ai: true },
      { key: 'quotation-management', label: '报价管理', description: '复用既有报价管理页面。', existingView: 'quotations', ai: true },
    ],
  },
  {
    key: 'fulfillment', label: '订单履约', icon: 'Truck', phase: 'amber',
    roles: ['sales', 'sales_manager', 'finance', 'management', 'super_admin'],
    items: [
      { key: 'sample-management', label: '样品管理', description: '复用既有样品管理页面。', existingView: 'samples', ai: true },
      { key: 'contract-orders', label: '合同订单', description: '复用既有订单管理页面。', existingView: 'orders', ai: true },
      { key: 'production-tracking', label: '生产跟踪', description: '大货订单排产、挤出/绕卷生产、质检入库与发运进度看板。', existingView: 'production_tracking', ai: true },
      { key: 'logistics-management', label: '物流与装柜', description: '国际快递/海运运单追踪 + 20GP/40GP/40HQ 3D耗材装柜体积重量计算器。', existingView: 'logistics', ai: true },
      { key: 'document-management', label: '单证管理', description: '一键从报价/订单生成 PI 形式发票、CI 商业发票、PL 装箱单与外贸合同并打印导出。', existingView: 'trade_documents', ai: true },
    ],
  },
  {
    key: 'finance', label: '财务经营', icon: 'CircleDollarSign', phase: 'amber',
    roles: ['sales_manager', 'finance', 'management', 'super_admin'],
    items: [
      { key: 'orders-collections', label: '订单与回款', description: '复用既有收款管理页面。', existingView: 'payments', ai: true },
      { key: 'commission-reconciliation', label: '提成与对账', description: '按销售聚合成交订单与回款，按可配置提成率核算预计提成。', existingView: 'commission', ai: true },
    ],
  },
  {
    key: 'aihub', label: 'AI Agent', icon: 'Bot', phase: 'purple',
    roles: ['sales', 'sales_manager', 'finance', 'management', 'super_admin'],
    // 仅硬编码「Agent 对话」；预置 4 分类 + 自定义分类由侧栏动态追加。
    items: [
      { key: 'agent-chat', label: 'Agent 对话', description: '目标驱动的执行型 Agent 对话入口。', existingView: 'aihub', ai: true },
    ],
  },
  {
    key: 'tools', label: '工具中心', icon: 'Wrench', phase: 'purple',
    roles: ['sales', 'sales_manager', 'finance', 'management', 'super_admin'],
    items: [
      { key: 'business-card-ocr', label: '名片 OCR 识别', description: '上传名片 → OCR 识别字段 → 重复检查 → 人工确认后同步到线索池。', existingView: 'business_card_ocr', ai: true },
      { key: 'customer-deduplication', label: '客户查重合并', description: '自动扫描相似公司名与相同官网域名，一键无损合并客户档案。', existingView: 'customer_dedupe' },
      { key: 'world-clock', label: '全球世界时钟', description: '欧美澳亚主要 3D 打印外贸市场实时当地时间与黄金外联时段提示。', existingView: 'world_clock' },
      { key: 'exchange-converter', label: '汇率换算', description: '常用外贸币种实时汇率换算（USD/CNY/EUR/GBP/JPY/HKD）。', existingView: 'exchange_converter' },
      { key: 'followup-copy', label: '跟进话术生成', description: '按场景（首封/催复/唤醒/节日）AI 生成多语言跟进话术。', existingView: 'followup_copy', ai: true },
      { key: 'hs-lookup', label: 'HS 编码速查', description: '外贸常用 HS 编码分类速查与退税率参考。', existingView: 'hs_lookup' },
    ],
  },
  {
    key: 'insight', label: '数据洞察', icon: 'BarChart3', phase: 'purple',
    roles: ['sales_manager', 'finance', 'management', 'super_admin'],
    items: [
      { key: 'data-analysis', label: '数据分析', description: '复用既有数据分析页面。', existingView: 'analytics' },
      { key: 'data-screen', label: '数据大屏', description: '复用既有数据大屏页面。', existingView: 'data_screen' },
    ],
  },
  {
    key: 'system', label: '系统管理', icon: 'Settings', phase: 'gray',
    roles: ['super_admin'],
    items: [
      { key: 'accounts-permissions', label: '账号与权限', description: '复用既有权限管理页面。', existingView: 'user_management' },
      { key: 'ai-configuration', label: 'AI 配置', description: '配置 Agent 对话使用的 OpenAI 兼容 AI 服务。', existingView: 'ai_config', ai: true, demo: true },
      { key: 'system-settings', label: '系统设置', description: '公司资料与系统更新：组织架构/流程配置/模板管理/外部集成等扩展设置，仅超级管理员。', existingView: 'system_settings', demo: true },
      { key: 'database-maintenance', label: '数据库维护', description: '迁移数据与本地备份双模式，操作需授权码，仅超级管理员。', existingView: 'database_maintenance', demo: true },
    ],
  },
]

export const ROLE_DEFAULT_EXPANDED: Record<UserRole, ModuleKey[]> = {
  sales: ['workbench', 'pipeline', 'quote', 'comms'],
  sales_manager: ['workbench', 'pipeline', 'fulfillment'],
  finance: ['workbench', 'finance', 'insight'],
  management: ['workbench', 'insight', 'pipeline'],
  super_admin: ['workbench', 'system'],
}

export function getNavigationModule(key: ModuleKey) {
  return NAVIGATION_MODULES.find((module) => module.key === key)
}

export function getNavigationSubItem(moduleKey: ModuleKey, subKey: string) {
  return getNavigationModule(moduleKey)?.items.find((item) => item.key === subKey)
}

export function canAccessModule(role: UserRole | undefined, module: NavigationModule) {
  return Boolean(role && module.roles.includes(role))
}
