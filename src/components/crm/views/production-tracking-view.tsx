'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Factory, PackageCheck, RefreshCw, Truck, ArrowRight } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatCurrency } from '@/lib/utils'

interface ProductionOrder {
  id: string
  orderNo: string
  piNo?: string | null
  status: string
  fulfillmentStatus: string
  totalAmount: number
  currency: string
  deliveryDate?: string | null
  notes?: string | null
  customer?: { id: string; companyName: string; country?: string | null } | null
  createdAt: string
}

const STAGES: Array<{
  key: string
  label: string
  badge: string
  next?: string
  nextLabel?: string
}> = [
  { key: 'pending', label: '待排产', badge: 'bg-slate-100 text-slate-700', next: 'in_production', nextLabel: '开始排产' },
  { key: 'in_production', label: '生产中（挤出/绕卷）', badge: 'bg-amber-100 text-amber-800', next: 'ready_to_ship', nextLabel: '质检入库' },
  { key: 'ready_to_ship', label: '质检待发运', badge: 'bg-blue-100 text-blue-800', next: 'shipped', nextLabel: '标记出货' },
  { key: 'shipped', label: '已发运', badge: 'bg-emerald-100 text-emerald-800', next: 'delivered', nextLabel: '确认签收' },
  { key: 'delivered', label: '已签收', badge: 'bg-teal-100 text-teal-800' },
]

const STAGE_MAP = Object.fromEntries(STAGES.map((s) => [s.key, s]))

export function ProductionTrackingView() {
  const [orders, setOrders] = useState<ProductionOrder[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [stageFilter, setStageFilter] = useState('all')
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/orders?pageSize=100')
      const json = await res.json()
      if (json.success) {
        const list = (json.data || []) as ProductionOrder[]
        setOrders(list.filter((o) => o.status !== 'cancelled' && o.fulfillmentStatus !== 'cancelled'))
      }
    } catch {
      toast.error('加载生产排产订单失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const advance = async (order: ProductionOrder, nextStage: string) => {
    setUpdatingId(order.id)
    try {
      const orderStatusMap: Record<string, string> = {
        in_production: 'in_production',
        ready_to_ship: 'ready',
        shipped: 'shipped',
        delivered: 'completed',
      }
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fulfillmentStatus: nextStage,
          status: orderStatusMap[nextStage] || order.status,
        }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '更新失败')
      toast.success(`订单 ${order.orderNo} 已推进至「${STAGE_MAP[nextStage]?.label || nextStage}」`)
      void load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '推进失败')
    } finally {
      setUpdatingId(null)
    }
  }

  const filtered = orders
    .filter((o) => stageFilter === 'all' || (o.fulfillmentStatus || 'pending') === stageFilter)
    .filter((o) => {
      const q = search.trim().toLowerCase()
      if (!q) return true
      return [o.orderNo, o.piNo, o.customer?.companyName, o.customer?.country, o.notes]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    })

  const countBy = (k: string) => orders.filter((o) => (o.fulfillmentStatus || 'pending') === k).length

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Factory className="h-5 w-5 text-amber-700" /> 生产跟踪与排产看板
          </h2>
          <p className="text-xs text-muted-foreground">
            追踪大货订单生产履约进度：待排产 → 生产中（挤出/绕卷）→ 质检待发运 → 已发运 → 已签收
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> 刷新
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="cursor-pointer" onClick={() => setStageFilter('pending')}>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">待排产订单</div>
            <div className="mt-1 text-2xl font-semibold">{countBy('pending')}</div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer border-amber-200" onClick={() => setStageFilter('in_production')}>
          <CardContent className="p-4">
            <div className="text-xs text-amber-700">生产中（挤出/绕卷）</div>
            <div className="mt-1 text-2xl font-semibold text-amber-700">{countBy('in_production')}</div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer border-blue-200" onClick={() => setStageFilter('ready_to_ship')}>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-blue-700">质检待发运</div>
                <div className="mt-1 text-2xl font-semibold text-blue-700">{countBy('ready_to_ship')}</div>
              </div>
              <PackageCheck className="h-6 w-6 text-blue-500" />
            </div>
          </CardContent>
        </Card>
        <Card className="cursor-pointer border-emerald-200" onClick={() => setStageFilter('shipped')}>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-emerald-700">已发运在途</div>
                <div className="mt-1 text-2xl font-semibold text-emerald-700">{countBy('shipped')}</div>
              </div>
              <Truck className="h-6 w-6 text-emerald-500" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索订单号、PI 号、客户公司、国家…"
              className="max-w-xs"
            />
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant={stageFilter === 'all' ? 'default' : 'outline'} onClick={() => setStageFilter('all')}>
                全部 ({orders.length})
              </Button>
              {STAGES.map((s) => (
                <Button
                  key={s.key}
                  size="sm"
                  variant={stageFilter === s.key ? 'default' : 'outline'}
                  onClick={() => setStageFilter(s.key)}
                >
                  {s.label} ({countBy(s.key)})
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">加载排产订单中…</div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">当前筛选条件下暂无生产订单</div>
          ) : (
            <div className="divide-y">
              {filtered.map((o) => {
                const st = STAGE_MAP[o.fulfillmentStatus || 'pending'] || STAGES[0]
                return (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{o.orderNo}</span>
                        {o.piNo && <Badge variant="outline" className="text-[11px]">PI: {o.piNo}</Badge>}
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${st.badge}`}>{st.label}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        客户：{o.customer?.companyName || '未关联客户'}
                        {o.customer?.country ? ` (${o.customer.country})` : ''} · 金额：{formatCurrency(o.totalAmount, o.currency)}
                        {o.deliveryDate ? ` · 计划交期：${o.deliveryDate.slice(0, 10)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {st.next && (
                        <Button
                          size="sm"
                          disabled={updatingId === o.id}
                          onClick={() => void advance(o, st.next!)}
                        >
                          {st.nextLabel} <ArrowRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
