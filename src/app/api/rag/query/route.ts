import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'

interface Citation {
  index: number
  sourceType: 'PRODUCT_SKU' | 'PRODUCT_DOC'
  sourceId: string
  title: string
  snippet: string
}

function tokenize(query: string): string[] {
  const lower = query.toLowerCase()
  const base = lower
    .replace(/[^\w\u4e00-\u9fa5.+\-/]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
  const extras: string[] = []
  const patterns = [
    /pla\+?/g, /petg/g, /abs/g, /asa/g, /tpu/g, /pa\d*/g, /nylon/g, /pc\b/g, /peek/g, /cf\b/g, /gf\b/g,
    /resin/g, /silk/g, /matte/g, /hs/g, /moq/g, /reach/g, /rohs/g, /ce\b/g, /fda/g, /sds/g, /tds/g,
    /树脂|碳纤|玻纤|耐温|认证|海关|编码|包装|毛重|净重|起订量|食品|环保|阻燃/g,
  ]
  for (const re of patterns) {
    const m = lower.match(re)
    if (m) extras.push(...m)
  }
  return [...new Set([...base, ...extras])]
}

function scoreText(haystack: string, tokens: string[]): number {
  const lower = haystack.toLowerCase()
  let score = 0
  for (const t of tokens) {
    if (lower.includes(t)) score += t.length >= 4 ? 3 : 2
  }
  return score
}

export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  const now = new Date()
  const [productCount, reviewedDocCount] = await Promise.all([
    db.product.count({ where: { isActive: true } }),
    db.productDoc.count({
      where: {
        status: 'REVIEWED',
        OR: [{ validUntil: null }, { validUntil: { gt: now } }],
      },
    }),
  ])

  return NextResponse.json({
    success: true,
    data: {
      productCount,
      reviewedDocCount,
      sampleQuestions: [
        'PLA+ 高速耗材的 HS 编码、装箱规格和认证信息是什么？',
        'PETG / ABS / ASA 耗材有什么特点？起订量与净毛重是多少？',
        '405nm 光敏树脂的规格参数和包装信息是什么？',
        'TPU 耗材有 FDA 食品接触认证吗？',
      ],
    },
  })
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const question = String(body?.question || '').trim()
    if (!question) {
      return NextResponse.json({ success: false, error: '请输入产品技术或认证问题' }, { status: 400 })
    }

    const tokens = tokenize(question)
    const now = new Date()
    const products = await db.product.findMany({
      where: { isActive: true },
      include: {
        docs: {
          where: {
            status: 'REVIEWED',
            OR: [{ validUntil: null }, { validUntil: { gt: now } }],
          },
        },
      },
      take: 300,
    })

    const scored: Array<{ score: number; cite: Omit<Citation, 'index'> }> = []
    for (const p of products) {
      const specsStr = p.specs ? JSON.stringify(p.specs) : ''
      const packingStr = p.packing ? JSON.stringify(p.packing) : ''
      const docsStr = p.docs.map((d) => `${d.type}:${d.fileUrl}`).join(', ')
      const blob = [
        p.productCode,
        p.name,
        p.nameEn,
        p.category,
        p.specification,
        p.description,
        p.keywords,
        specsStr,
        packingStr,
        docsStr,
      ]
        .filter(Boolean)
        .join(' ')

      const score = scoreText(blob, tokens)
      if (score > 0) {
        const snippet = [
          `SKU: ${p.productCode} | 名称: ${p.name}${p.nameEn ? ` (${p.nameEn})` : ''}`,
          `分类: ${p.category || '-'} | 规格: ${p.specification || '-'} | 单位: ${p.unit}`,
          `参考价: $${p.standardPrice} (底价 $${p.minPrice} / 成本 ¥${p.costPrice})`,
          specsStr && specsStr !== '{}' ? `技术参数/HS/认证: ${specsStr}` : '',
          packingStr && packingStr !== '{}' ? `包装/毛重/MOQ: ${packingStr}` : '',
          p.description ? `说明: ${p.description}` : '',
          p.docs.length ? `已审核有效文档: ${p.docs.map((d) => d.type).join(' / ')}` : '已审核文档: 暂无挂载（仅基于产品主档参数）',
        ]
          .filter(Boolean)
          .join('\n')

        scored.push({
          score,
          cite: {
            sourceType: p.docs.length ? 'PRODUCT_DOC' : 'PRODUCT_SKU',
            sourceId: p.productCode,
            title: `${p.productCode} · ${p.name}`,
            snippet,
          },
        })
      }
    }

    scored.sort((a, b) => b.score - a.score)
    const top = scored.slice(0, 6)

    if (!top.length) {
      return NextResponse.json({
        success: true,
        data: {
          grounded: false,
          refused: true,
          mode: 'strict_refusal',
          answer:
            '知识库中没有检索到与该问题直接相关的已审核产品参数或 TDS/SDS 文档。为避免对外报价或回复客户时误报技术参数，系统拒绝猜测——请先在「产品库（PIM）」中导入 91-SKU 目录或补充并审核对应文档后再提问。',
          citations: [],
        },
      })
    }

    const citations: Citation[] = top.map((item, idx) => ({
      index: idx + 1,
      ...item.cite,
    }))

    const asksUnverifiedCert = /fda|食品接触|food\s*contact|医疗|medical|ul94/i.test(question)
    const certHit = citations.some((c) => /fda|food\s*contact|medical|ul94/i.test(c.snippet))

    const lines: string[] = []
    if (asksUnverifiedCert && !certHit) {
      lines.push(
        '⚠️ 风险提示（资料不足拒答）：已检索到的产品主档与已审核文档中，均未记载该专项认证（如 FDA / 食品接触 / 医疗 / UL94）。严禁向客户口头承诺，建议联系工厂获取正式检测报告并上传审核后再答复。'
      )
      lines.push('')
    }

    lines.push(`已从产品库实时检索到 ${citations.length} 条最相关 SKU 与已审核资料：`)
    for (const c of citations.slice(0, 4)) {
      lines.push(`\n[来源 ${c.index}] ${c.title}\n${c.snippet}`)
    }

    return NextResponse.json({
      success: true,
      data: {
        grounded: true,
        refused: asksUnverifiedCert && !certHit,
        mode: 'pim_grounded',
        answer: lines.join('\n'),
        citations,
      },
    })
  } catch (error) {
    console.error('RAG query error:', error)
    return NextResponse.json({ success: false, error: '产品知识库检索失败' }, { status: 500 })
  }
}
