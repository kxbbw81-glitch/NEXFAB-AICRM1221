'use client'

import { useEffect, useState } from 'react'
import { BookOpenCheck, FileText, Quote, SendHorizonal, ShieldAlert } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'

interface Citation {
  index: number
  sourceType: 'PRODUCT_SKU' | 'PRODUCT_DOC'
  sourceId: string
  title: string
  snippet: string
}

interface RagResponse {
  grounded: boolean
  refused: boolean
  mode: string
  answer: string
  citations: Citation[]
}

interface RagSummary {
  productCount: number
  reviewedDocCount: number
  sampleQuestions: string[]
}

export function RagQaView() {
  const [summary, setSummary] = useState<RagSummary | null>(null)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<RagResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/rag/query')
      .then((r) => r.json())
      .then((j) => {
        if (j.success) setSummary(j.data)
      })
      .catch(() => {})
  }, [])

  const ask = async (q: string) => {
    const trimmed = q.trim()
    if (!trimmed || loading) return
    setInput(trimmed)
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/rag/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      })
      const json = await res.json()
      if (!json.success) throw new Error(json.error || '检索失败')
      setResult(json.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : '检索失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpenCheck className="h-5 w-5 text-amber-700" /> RAG 产品知识库问答（91-SKU 实时溯源）
            </CardTitle>
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="secondary">在线产品 SKU：{summary?.productCount ?? '-'}</Badge>
              <Badge variant="secondary">已审核有效文档：{summary?.reviewedDocCount ?? '-'}</Badge>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            自然语言问 3D 耗材参数、HS 编码、装箱规格或出口认证：严格基于产品库与已审核未过期文档作答，资料不足或未登记认证明确拒答，绝不编造。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(summary?.sampleQuestions || [
              'PLA+ 高速耗材的 HS 编码、装箱规格和认证信息是什么？',
              'PETG / ABS / ASA 耗材有什么特点？起订量与净毛重是多少？',
              'TPU 耗材有 FDA 食品接触认证吗？',
            ]).map((q) => (
              <Button
                key={q}
                size="sm"
                variant="outline"
                className="h-auto py-1.5 text-left text-xs"
                onClick={() => void ask(q)}
              >
                {q}
              </Button>
            ))}
          </div>

          <div className="flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void ask(input)
                }
              }}
              placeholder="输入产品型号、材质、HS 编码、装箱规格或出口认证问题…"
            />
            <Button onClick={() => void ask(input)} disabled={loading || !input.trim()}>
              <SendHorizonal className="mr-1.5 h-4 w-4" />
              {loading ? '检索中…' : '溯源问答'}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="py-4 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      {result && (
        <Card className={result.refused ? 'border-red-200' : 'border-emerald-200'}>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                {result.refused ? (
                  <>
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                    <span>资料不足 / 未登记认证拒答</span>
                  </>
                ) : (
                  <>
                    <Quote className="h-4 w-4 text-emerald-600" />
                    <span>严格溯源回答</span>
                  </>
                )}
              </CardTitle>
              <Badge variant={result.refused ? 'destructive' : 'secondary'}>
                引用来源 {result.citations.length} 条
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              className={`whitespace-pre-wrap rounded-lg border p-3.5 text-sm leading-relaxed ${
                result.refused ? 'border-red-200 bg-red-50/70 text-red-900' : 'border-slate-200 bg-slate-50/70 text-slate-900'
              }`}
            >
              {result.answer}
            </div>

            {result.citations.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">原始溯源证据</div>
                <div className="grid gap-2">
                  {result.citations.map((c) => (
                    <details key={c.sourceId + c.index} className="rounded-md border bg-card p-2.5 text-xs">
                      <summary className="flex cursor-pointer items-center gap-2 font-medium">
                        <FileText className="h-3.5 w-3.5 text-amber-700" />
                        <span>[来源 {c.index}] {c.title}</span>
                        <Badge variant="outline" className="ml-auto text-[10px]">
                          {c.sourceType}
                        </Badge>
                      </summary>
                      <pre className="mt-2 whitespace-pre-wrap font-sans text-muted-foreground leading-relaxed">
                        {c.snippet}
                      </pre>
                    </details>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
