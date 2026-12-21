'use client'

import { useEffect, useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ThemeProvider } from 'next-themes'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Shield, Crown, Users, UserCheck, Wallet,
  ArrowRight, Zap,
} from 'lucide-react'
import { useCRMStore } from '@/store/use-crm-store'
import type { User } from '@prisma/client'
import type { ModuleKey } from '@/lib/types'
import { ROLE_LABELS } from '@/lib/types'
import { cn } from '@/lib/utils'

// Components
import { useCRMKeyboard } from '@/hooks/use-crm-keyboard'
import { CRMSidebar } from '@/components/crm/crm-sidebar'
import { CRMHeader } from '@/components/crm/crm-header'
import { WorkbenchView } from '@/components/crm/views/workbench-view'
import { CustomerListView } from '@/components/crm/views/customer-list-view'
import { CustomerDetailDrawer } from '@/components/crm/views/customer-detail-drawer'
import { CustomerFormDialog } from '@/components/crm/views/customer-form-dialog'
import { InquiryListView } from '@/components/crm/views/inquiry-list-view'
import { OpportunityKanbanView } from '@/components/crm/views/opportunity-kanban-view'
import { InquiryDetailDrawer } from '@/components/crm/views/inquiry-detail-drawer'
import { InquiryFormDialog } from '@/components/crm/views/inquiry-form-dialog'
import { ProductListView } from '@/components/crm/views/product-list-view'
import { ProductFormDialog } from '@/components/crm/views/product-form-dialog'
import { QuotationListView } from '@/components/crm/views/quotation-list-view'
import { QuotationDetailDrawer } from '@/components/crm/views/quotation-detail-drawer'
import { QuotationFormDialog } from '@/components/crm/views/quotation-form-dialog'
import { OrderListView } from '@/components/crm/views/order-list-view'
import { OrderDetailDrawer } from '@/components/crm/views/order-detail-drawer'
import { SampleDetailDrawer } from '@/components/crm/views/sample-detail-drawer'
import { OrderFormDialog } from '@/components/crm/views/order-form-dialog'
import { SampleListView } from '@/components/crm/views/sample-list-view'
import { PaymentListView } from '@/components/crm/views/payment-list-view'
import { PaymentFormDialog } from '@/components/crm/views/payment-form-dialog'
import { AnalyticsView } from '@/components/crm/views/analytics-view'
import { DataScreenView } from '@/components/crm/views/data-screen-view'
import { SocialMediaView } from '@/components/crm/views/social-media-view'
import { AIAssistantDrawer } from '@/components/crm/views/ai-assistant-drawer'
import { AgentHubView } from '@/components/crm/views/agent-hub-view'
import { AiConfigView } from '@/components/crm/views/ai-config-view'
import { FollowupTaskView } from '@/components/crm/views/followup-task-view'
import { AftersalesRetentionView } from '@/components/crm/views/aftersales-retention-view'
import { CustomerProfileView } from '@/components/crm/views/customer-profile-view'
import { CommissionView } from '@/components/crm/views/commission-view'
import { OperatingBriefView } from '@/components/crm/views/operating-brief-view'
import { ExchangeConverterView } from '@/components/crm/views/exchange-converter-view'
import { HsLookupView } from '@/components/crm/views/hs-lookup-view'
import { FollowupCopyView } from '@/components/crm/views/followup-copy-view'
import { SettingsView } from '@/components/crm/views/settings-view'
import { UserManagementView } from '@/components/crm/views/user-management-view'
import { ActivityListView } from '@/components/crm/views/activity-list-view'
import { CustomerMapView } from '@/components/crm/views/customer-map-view'
import { ApprovalCenterView } from '@/components/crm/views/approval-center-view'
import { MorningView } from '@/components/crm/views/morning-view'
import { RagQaView } from '@/components/crm/views/rag-qa-view'
import { BusinessCardOcrView } from '@/components/crm/views/business-card-ocr-view'
import { DatabaseMaintenanceView } from '@/components/crm/views/database-maintenance-view'
import { SystemSettingsView } from '@/components/crm/views/system-settings-view'
import { QuickQuoteView } from '@/components/crm/views/quick-quote-view'
import { MailCollabView } from '@/components/crm/views/mail-collab-view'
import { WhatsAppEmbedView } from '@/components/crm/views/whatsapp-embed-view'
import { SupplierImportView } from '@/components/crm/views/supplier-import-view'
import { TradeDocumentsView } from '@/components/crm/views/trade-documents-view'
import { LogisticsView } from '@/components/crm/views/logistics-view'
import { PeerManagementView } from '@/components/crm/views/peer-management-view'
import { LeadFinderView } from '@/components/crm/views/lead-finder-view'
import { OutreachView } from '@/components/crm/views/outreach-view'
import { WebsiteLeadsView } from '@/components/crm/views/website-leads-view'
import { CustomerDedupeView } from '@/components/crm/views/customer-dedupe-view'
import { WorldClockView } from '@/components/crm/views/world-clock-view'
import { ShareBundlesView } from '@/components/crm/views/share-bundles-view'
import { AutoReplyView } from '@/components/crm/views/auto-reply-view'
import { ProductionTrackingView } from '@/components/crm/views/production-tracking-view'
import { NavigationPlaceholderView } from '@/components/crm/views/navigation-placeholder-view'
import { getNavigationModule, getNavigationSubItem } from '@/lib/navigation'

// UI Components
import { SidebarProvider, SidebarInset, SidebarTrigger } from '@/components/ui/sidebar'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})


function installApiBasePathPatch() {
  if (typeof window === 'undefined') return
  const w = window as typeof window & {
    __nexfabApiFetchPatched?: boolean
    __nexfabOriginalFetch?: typeof window.fetch
  }
  if (w.__nexfabApiFetchPatched) return

  const originalFetch = window.fetch.bind(window)
  w.__nexfabOriginalFetch = originalFetch
  w.__nexfabApiFetchPatched = true

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const basePath = window.location.pathname === '/new' || window.location.pathname.startsWith('/new/') ? '/new' : ''
    if (basePath) {
      if (typeof input === 'string') {
        if (input === '/api' || input.startsWith('/api/')) {
          input = `${basePath}${input}`
        }
      } else if (input instanceof URL) {
        if (input.origin === window.location.origin && (input.pathname === '/api' || input.pathname.startsWith('/api/'))) {
          input = new URL(`${basePath}${input.pathname}${input.search}${input.hash}`, window.location.origin)
        }
      } else if (input instanceof Request) {
        const url = new URL(input.url)
        if (url.origin === window.location.origin && (url.pathname === '/api' || url.pathname.startsWith('/api/'))) {
          input = new Request(new URL(`${basePath}${url.pathname}${url.search}${url.hash}`, window.location.origin), input)
        }
      }
    }
    return originalFetch(input, init)
  }) as typeof window.fetch
}

const roleCards = [
  { role: 'super_admin', email: 'admin@nexfab.test', label: '超级管理员', desc: '拥有系统全部权限，可查看所有数据和系统配置', icon: Shield, color: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300', borderColor: 'role-card-border-emerald' },
  { role: 'management', email: 'exec@nexfab.test', label: '管理层', desc: '查看整体业务数据、营收分析、团队绩效和风险预警', icon: Crown, color: 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300', borderColor: 'role-card-border-amber' },
  { role: 'sales_manager', email: 'manager@nexfab.test', label: '销售经理', desc: '管理销售团队、分配询盘、审批报价、追踪团队目标', icon: Users, color: 'bg-teal-100 text-teal-700 dark:bg-teal-900 dark:text-teal-300', borderColor: 'role-card-border-teal' },
  { role: 'sales', email: 'sales@nexfab.test', label: '销售专员', desc: '跟进询盘、管理客户、创建报价、处理订单和样品', icon: UserCheck, color: 'bg-sky-100 text-sky-700 dark:bg-sky-900 dark:text-sky-300', borderColor: 'role-card-border-sky' },
  { role: 'finance', email: 'finance@nexfab.test', label: '财务人员', desc: '管理收款、跟踪付款、查看利润率和财务报表', icon: Wallet, color: 'bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300', borderColor: 'role-card-border-rose' },
]

function RoleSelectionScreen({ onSelect }: { onSelect: (user: User) => void }) {
  // NexFab 3D 官方 VI 视觉规范：深海工业蓝 + 3D 立方体标识 + 91-SKU/15邮箱规格卡
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-[#0b1f3a] to-slate-900 text-slate-50 flex items-center justify-center p-4">
      <motion.div
        className="max-w-5xl w-full"
        initial={false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        {/* NexFab 3D VI Brand Header & Spec Card */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 mb-8 p-6 rounded-2xl border border-sky-500/20 bg-slate-900/60 backdrop-blur">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-xl bg-gradient-to-br from-sky-500 via-blue-600 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-sky-500/30 shrink-0">
              <svg viewBox="0 0 32 32" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="16,3 28,10 28,22 16,29 4,22 4,10" />
                <polyline points="4,10 16,17 28,10" />
                <line x1="16" y1="17" x2="16" y2="29" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-white">
                  NexFab 3D AI CRM
                </h1>
                <Badge className="bg-sky-500/20 text-sky-300 border-sky-400/30">MySQL Edition</Badge>
              </div>
              <p className="text-sm text-slate-300 mt-0.5">
                3D 打印耗材外贸智能业务系统 · 获客 · 协同 · 快报价 · 履约复购闭环
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center text-xs w-full md:w-auto">
            <div className="px-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="font-mono font-bold text-sky-400 text-base">91 SKU</div>
              <div className="text-slate-400 mt-0.5">3D 耗材快报价</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="font-mono font-bold text-teal-400 text-base">15 邮箱</div>
              <div className="text-slate-400 mt-0.5">Hostinger+Muse</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="font-mono font-bold text-amber-400 text-base">AI 风控</div>
              <div className="text-slate-400 mt-0.5">审批/复购/TDS</div>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 mb-3 px-1">选择角色身份进入 NexFab 3D AI CRM 工作台：</p>

        {/* Role Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {roleCards.map((card, i) => {
            const Icon = card.icon
            return (
              <motion.div
                key={card.role}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 + i * 0.1, duration: 0.4 }}
              >
                <Card
                  className={cn(
                    'cursor-pointer role-card-gradient-border crm-card-hover transition-all',
                    card.borderColor,
                  )}
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/auth', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ email: card.email, password: 'admin' }),
                      })
                      const data = await res.json()
                      if (data.success && data.data) {
                        // 记住我令牌：会话过期后静默重登用（30 天，绑定密码哈希）
                        if (data.rememberToken) {
                          localStorage.setItem('nexfab_remember', data.rememberToken)
                        }
                        onSelect(data.data)
                      }
                    } catch {
                      // fallback: create a mock user
                      const mockUser: User = {
                        id: `mock-${card.role}`,
                        email: card.email,
                        name: card.label,
                        primaryRole: card.role,
                        department: card.role === 'finance' ? '财务部' : card.role === 'sales_manager' ? '销售部' : '总经办',
                        tenantId: 1,
                        passwordHash: null,
                        avatar: null,
                        additionalRoles: '[]',
                        dataScope: 'global',
                        teamId: null,
                        permissionTemplateId: null,
                        isActive: true,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                      }
                      onSelect(mockUser)
                    }
                  }}
                >
                  <CardContent className="p-6">
                    <div className="flex items-start gap-4">
                      <div className={cn('p-2.5 rounded-lg shrink-0', card.color)}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-base mb-1">{card.label}</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">{card.desc}</p>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between">
                      <Badge variant="secondary" className="text-xs">
                        {ROLE_LABELS[card.role as keyof typeof ROLE_LABELS] || card.role}
                      </Badge>
                      <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-emerald-600 transition-colors" />
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )
          })}
        </div>

        {/* Footer */}
        <motion.p
          className="text-center text-xs text-muted-foreground mt-8"
          initial={false}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.1 }}
        >
          NexFab AI CRM — Powered by AI · 智能外贸客户关系管理
        </motion.p>
      </motion.div>
    </div>
  )
}

function ModuleView() {
  const { currentModule, currentSubView } = useCRMStore()
  const navigationModule = getNavigationModule(currentModule)
  const navigationItem = navigationModule
    ? getNavigationSubItem(currentModule, currentSubView || navigationModule.items[0]?.key || '')
    : undefined
  const resolvedModule = navigationItem?.existingView || currentModule

  const renderView = () => {
    if (navigationModule && !navigationItem?.existingView) {
      return (
        <NavigationPlaceholderView
          moduleKey={navigationModule.key}
          moduleLabel={navigationModule.label}
          itemLabel={navigationItem?.label || navigationModule.label}
          description={navigationItem?.description || '该模块页面待接入。'}
        />
      )
    }

    switch (resolvedModule) {
      case 'workbench': return <WorkbenchView />
      case 'customers': return <CustomerListView />
      case 'inquiries': return <InquiryListView />
      case 'opportunities': return <OpportunityKanbanView />
      case 'followup_tasks': return <FollowupTaskView />
      case 'aftersales': return <AftersalesRetentionView />
      case 'customer_profile': return <CustomerProfileView />
      case 'commission': return <CommissionView />
      case 'operating_brief': return <OperatingBriefView />
      case 'exchange_converter': return <ExchangeConverterView />
      case 'hs_lookup': return <HsLookupView />
      case 'followup_copy': return <FollowupCopyView />
      case 'products': return <ProductListView />
      case 'quotations': return <QuotationListView />
      case 'orders': return <OrderListView />
      case 'samples': return <SampleListView />
      case 'payments': return <PaymentListView />
      case 'analytics': return <AnalyticsView />
      case 'data_screen': return <DataScreenView />
      case 'social_media': return <SocialMediaView />
      case 'aihub': return <AgentHubView />
      case 'ai_config': return <AiConfigView />
      case 'settings': return <SettingsView />
      case 'activities': return <ActivityListView />
      case 'user_management': return <UserManagementView />
      case 'customer_map': return <CustomerMapView />
      case 'approvals': return <ApprovalCenterView />
      case 'morning_view': return <MorningView />
      case 'rag_qa': return <RagQaView />
      case 'business_card_ocr': return <BusinessCardOcrView />
      case 'database_maintenance': return <DatabaseMaintenanceView />
      case 'system_settings': return <SystemSettingsView />
      case 'quick_quote': return <QuickQuoteView />
      case 'mail_collab': return <MailCollabView />
      case 'whatsapp': return <WhatsAppEmbedView />
      case 'suppliers': return <SupplierImportView />
      case 'trade_documents': return <TradeDocumentsView />
      case 'logistics': return <LogisticsView />
      case 'peers': return <PeerManagementView />
      case 'lead_finder': return <LeadFinderView />
      case 'outreach': return <OutreachView />
      case 'website_leads': return <WebsiteLeadsView />
      case 'customer_dedupe': return <CustomerDedupeView />
      case 'world_clock': return <WorldClockView />
      case 'share_bundles': return <ShareBundlesView />
      case 'auto_reply': return <AutoReplyView />
      case 'production_tracking': return <ProductionTrackingView />
      default: return <WorkbenchView />
    }
  }

  // Data screen renders as a full-screen overlay
  if (resolvedModule === 'data_screen') {
    return (
      <AnimatePresence mode="wait">
        <motion.div
          key={`${currentModule}-${currentSubView}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          {renderView()}
        </motion.div>
      </AnimatePresence>
    )
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={`${currentModule}-${currentSubView}`}
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -10 }}
        transition={{ duration: 0.2 }}
        className="p-4 lg:p-6"
      >
        {renderView()}
      </motion.div>
    </AnimatePresence>
  )
}

function CRMApp() {
  const { currentUser, setCurrentUser } = useCRMStore()

  // Global keyboard shortcuts (only when user is logged in)
  useCRMKeyboard()

  useEffect(() => {
    // Check localStorage for saved user, then heal the server session cookie:
    // 1. try GET /api/auth/me — if the session cookie is still valid, sync the latest user data
    // 2. if 401, silently refresh with the remember token (nexfab_remember, 30 天，绑定密码哈希)
    // 3. if refresh fails (token missing/expired/password changed), fall back to role selection
    const saved = localStorage.getItem('nexfab_user')
    if (!saved) return
    let savedUser: User | null = null
    try {
      savedUser = JSON.parse(saved) as User
    } catch {
      localStorage.removeItem('nexfab_user')
      return
    }
    if (!savedUser?.email) {
      localStorage.removeItem('nexfab_user')
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        const meRes = await fetch('/api/auth/me')
        if (meRes.ok) {
          const meData = await meRes.json()
          if (!cancelled && meData.success && meData.data) {
            setCurrentUser(meData.data)
            localStorage.setItem('nexfab_user', JSON.stringify(meData.data))
          }
          return
        }
        // Session expired — silently refresh with the remember token
        const rememberToken = localStorage.getItem('nexfab_remember')
        if (!rememberToken) {
          // 从未登录过或已登出 → 回角色卡
          if (!cancelled) {
            localStorage.removeItem('nexfab_user')
            setCurrentUser(null)
          }
          return
        }
        const refreshRes = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rememberToken }),
        })
        if (refreshRes.ok) {
          const refreshData = await refreshRes.json()
          if (!cancelled && refreshData.success && refreshData.data) {
            setCurrentUser(refreshData.data)
            localStorage.setItem('nexfab_user', JSON.stringify(refreshData.data))
          }
        } else if (!cancelled) {
          // Remember token invalid (改密/停用/过期) — back to role selection
          localStorage.removeItem('nexfab_user')
          localStorage.removeItem('nexfab_remember')
          setCurrentUser(null)
        }
      } catch {
        // Network failure: keep the cached user so the UI stays usable
      }
    })()

    // Show the cached user immediately (don't block on session healing)
    setCurrentUser(savedUser)
    return () => {
      cancelled = true
    }
  }, [setCurrentUser])

  const handleSelectRole = useCallback((user: User) => {
    setCurrentUser(user)
    localStorage.setItem('nexfab_user', JSON.stringify(user))
  }, [setCurrentUser])

  // Show role selection if no user
  if (!currentUser) {
    return <RoleSelectionScreen onSelect={handleSelectRole} />
  }

  return (
    <SidebarProvider>
      <CRMSidebar />
      <SidebarInset>
        <CRMHeader />
        <main className="flex-1 overflow-auto">
          <ModuleView />
        </main>
      </SidebarInset>

      {/* Detail Drawers */}
      <CustomerDetailDrawer />
      <InquiryDetailDrawer />
      <QuotationDetailDrawer />
      <OrderDetailDrawer />
      <SampleDetailDrawer />

      {/* Form Dialogs */}
      <CustomerFormDialog />
      <InquiryFormDialog />
      <QuotationFormDialog />
      <ProductFormDialog />
      <OrderFormDialog />
      <PaymentFormDialog />

      {/* AI Assistant */}
      <AIAssistantDrawer />
    </SidebarProvider>
  )
}

export default function CRMPage() {
  installApiBasePathPatch()
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
        <CRMApp />
      </ThemeProvider>
    </QueryClientProvider>
  )
}
