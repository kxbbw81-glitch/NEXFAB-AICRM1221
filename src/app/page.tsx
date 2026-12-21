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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [showQuickRoles, setShowQuickRoles] = useState(false)

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) {
      setErrorMsg('请输入工作账号与登录密码')
      return
    }
    setSubmitting(true)
    setErrorMsg('')
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', email: email.trim(), password }),
      })
      const data = await res.json()
      if (data.success && data.data) {
        if (data.rememberToken) {
          localStorage.setItem('nexfab_remember', data.rememberToken)
        }
        onSelect(data.data)
      } else {
        setErrorMsg(data.error || data.message || '账号或密码错误，请核对后重试')
      }
    } catch {
      setErrorMsg('网络请求失败，请检查服务连接后重试')
    } finally {
      setSubmitting(false)
    }
  }

  const handleQuickRole = async (card: (typeof roleCards)[number]) => {
    setSubmitting(true)
    setErrorMsg('')
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', email: card.email, password: 'admin' }),
      })
      const data = await res.json()
      if (data.success && data.data) {
        if (data.rememberToken) {
          localStorage.setItem('nexfab_remember', data.rememberToken)
        }
        onSelect(data.data)
      } else {
        setErrorMsg(data.error || '演示账号未启用，请使用上方正式工作账号密码登录')
      }
    } catch {
      setErrorMsg('网络请求失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  // === nexfab Official VI Split-Screen Login (1:1 restored from previous GoodJob nexfab VI) ===
  return (
    <section className="nf-login" aria-label="登录">
      <div className="nf-login-visual">
        <div className="nf-login-grid" aria-hidden="true" />

        <div className="nf-brand-lockup" aria-label="nexfab CRM">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M16 2l12 7v14l-12 7L4 23V9z" fill="#0c1220" />
            <path d="M16 2l12 7-12 7L4 9z" fill="#2f6bff" />
            <path d="M16 16l12-7v14l-12 7z" fill="#ffb81c" opacity=".95" />
          </svg>
          <div className="nf-brand-wordmark">
            <strong>nex<b>fab</b></strong>
            <span className="nf-brand-tag">CRM Workspace</span>
          </div>
        </div>

        <div className="nf-hero-main">
          <div className="nf-eyebrow">
            <span className="nf-eyebrow-dot" />
            Factory-Direct · 3D Printing Materials CRM
          </div>

          <h1 className="nf-hero-title">
            Engineered for<br /><em>every layer &amp; every deal.</em>
          </h1>

          <p className="nf-hero-lead">
            nexfab 内部外贸增长与核价协同中台 —— 统一管理 91-SKU 3D 耗材快速报价、15 邮箱客户往来 AI 洞察、WhatsApp 沟通与全球订单履约。
          </p>

          <div className="nf-spec-card">
            <div className="nf-spec-head">
              <span>// nexfab workspace — live specs</span>
              <span className="nf-spec-pill">PRIVATE MYSQL</span>
            </div>
            <div className="nf-spec-row">
              <span>Product catalog</span>
              <span className="nf-spec-val">91 SKU · PLA / PETG / PA-CF</span>
            </div>
            <div className="nf-spec-row">
              <span>Diameter tolerance</span>
              <span className="nf-spec-val blue">1.75 ± 0.02 mm</span>
            </div>
            <div className="nf-spec-row">
              <span>Mail collaboration</span>
              <span className="nf-spec-val">15 Mailboxes · AI Thread Analysis</span>
            </div>
            <div className="nf-spec-row">
              <span>Export quote engine</span>
              <span className="nf-spec-val amber">EXW / FOB / CIF / DDP · PI</span>
            </div>
            <div className="nf-spec-row">
              <span>Compliance &amp; docs</span>
              <span className="nf-spec-val">ISO 9001 · RoHS · REACH · TDS</span>
            </div>
          </div>

          <div className="nf-swatches-bar" aria-hidden="true">
            <span className="nf-swatches-label">Filament Palette</span>
            <div className="nf-swatches">
              <i style={{ background: '#ff5a1f' }} />
              <i style={{ background: '#ffb81c' }} />
              <i style={{ background: '#1fb5a5' }} />
              <i style={{ background: '#2f6bff' }} />
              <i style={{ background: '#8b5cf6' }} />
              <i style={{ background: '#ec4899' }} />
              <i style={{ background: '#16181d' }} />
              <i style={{ background: '#9aa0a6' }} />
              <i style={{ background: '#f4f4f1' }} />
              <i style={{ background: '#c08457' }} />
            </div>
          </div>
        </div>

        <div className="nf-visual-foot">
          <span>© 2026 nexfab · Factory-Direct 3D Materials</span>
          <span>Internal Enterprise Edition</span>
        </div>
      </div>

      <div className="nf-login-panel">
        <div className="nf-login-card">
          <div className="nf-panel-badge"><i />INTERNAL SECURE WORKSPACE</div>
          <div className="nf-panel-head">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M16 2l12 7v14l-12 7L4 23V9z" fill="#0c1220" />
              <path d="M16 2l12 7-12 7L4 9z" fill="#2f6bff" />
              <path d="M16 16l12-7v14l-12 7z" fill="#ffb81c" opacity=".95" />
            </svg>
            <h2>登录 nex<b>fab</b> CRM</h2>
          </div>

          <p className="nf-panel-sub">请使用公司分配的邮箱账号和密码进入工作台。</p>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="nfLoginEmail" className="block text-[13px] font-semibold text-[#2a3347]">
                工作账号
              </label>
              <input
                id="nfLoginEmail"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@nexfab3d.com"
                autoComplete="username"
                className="w-full h-11 px-3.5 rounded-[10px] border border-[#cbd3e1] bg-white text-[#0c1220] text-sm outline-none transition focus:border-[#2f6bff] focus:ring-[3px] focus:ring-[#2f6bff]/15"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="nfLoginPassword" className="block text-[13px] font-semibold text-[#2a3347]">
                登录密码
              </label>
              <input
                id="nfLoginPassword"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                autoComplete="current-password"
                className="w-full h-11 px-3.5 rounded-[10px] border border-[#cbd3e1] bg-white text-[#0c1220] text-sm outline-none transition focus:border-[#2f6bff] focus:ring-[3px] focus:ring-[#2f6bff]/15"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-2 text-xs text-[#be123c]">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-[45px] mt-1 rounded-[10px] bg-[#2f6bff] hover:bg-[#1d4fd8] active:translate-y-0 hover:-translate-y-px text-white font-semibold text-[15px] shadow-[0_8px_20px_rgba(47,107,255,0.26)] transition cursor-pointer disabled:opacity-60"
            >
              {submitting ? '正在验证登录…' : '进入工作台'}
            </button>
          </form>

          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowQuickRoles((v) => !v)}
              className="text-xs text-[#5c667a] hover:text-[#2f6bff] transition cursor-pointer"
            >
              {showQuickRoles ? '收起内部快捷角色入口 ▲' : '切换内部演示角色登录 ▾'}
            </button>
            {showQuickRoles && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                {roleCards.map((card) => {
                  const Icon = card.icon
                  return (
                    <button
                      key={card.role}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleQuickRole(card)}
                      className="flex items-center gap-2 rounded-lg border border-[#e3e8f0] bg-[#f8fafc] px-2.5 py-2 text-left text-xs font-medium text-[#0c1220] hover:border-[#2f6bff] hover:bg-[#eef3ff] hover:text-[#1d4fd8] transition cursor-pointer"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-[#2f6bff]" />
                      <span className="truncate">{card.label}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="nf-login-foot">
            <span>仅限 nexfab 内部授权访问</span>
            <span className="font-mono text-xs text-[#5c667a]">nexfab CRM</span>
          </div>
        </div>
      </div>
    </section>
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
