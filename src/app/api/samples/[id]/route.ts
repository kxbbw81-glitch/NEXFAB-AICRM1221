import { db } from '@/lib/db'
import { requireAuth } from '@/lib/auth'
import { NextRequest, NextResponse } from 'next/server'

const VALID_STATUSES = [
  'pending',
  'approved',
  'sent',
  'in_transit',
  'delivered',
  'testing',
  'confirmed',
  'rejected',
]

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const sample = await db.sample.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, companyName: true, country: true } },
        inquiry: { select: { id: true, inquiryNo: true, subject: true } },
      },
    })

    if (!sample) {
      return NextResponse.json({ success: false, error: '样品不存在' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data: sample })
  } catch (error) {
    console.error('Sample GET by ID error:', error)
    return NextResponse.json({ success: false, error: '获取样品详情失败' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  try {
    const { id } = await params
    const existing = await db.sample.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ success: false, error: '样品不存在' }, { status: 404 })
    }

    const body = await request.json()
    const nextStatus =
      body.status && VALID_STATUSES.includes(String(body.status))
        ? String(body.status)
        : existing.status

    const now = new Date()
    let sentAt = existing.sentAt
    let deliveredAt = existing.deliveredAt
    if ((nextStatus === 'sent' || nextStatus === 'in_transit') && !sentAt) {
      sentAt = now
    }
    if (['delivered', 'testing', 'confirmed'].includes(nextStatus) && !deliveredAt) {
      deliveredAt = now
    }

    const updated = await db.sample.update({
      where: { id },
      data: {
        productName: body.productName !== undefined ? String(body.productName).trim() || existing.productName : existing.productName,
        quantity: body.quantity !== undefined ? Math.max(1, Number(body.quantity) || 1) : existing.quantity,
        status: nextStatus,
        trackingNo: body.trackingNo !== undefined ? (body.trackingNo ? String(body.trackingNo).trim() : null) : existing.trackingNo,
        shippingMethod: body.shippingMethod !== undefined ? (body.shippingMethod ? String(body.shippingMethod).trim() : null) : existing.shippingMethod,
        testResult: body.testResult !== undefined ? (body.testResult ? String(body.testResult).trim() : null) : existing.testResult,
        notes: body.notes !== undefined ? (body.notes ? String(body.notes).trim() : null) : existing.notes,
        sentAt,
        deliveredAt,
      },
      include: {
        customer: { select: { id: true, companyName: true, country: true } },
        inquiry: { select: { id: true, inquiryNo: true, subject: true } },
      },
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error('Sample PATCH error:', error)
    return NextResponse.json({ success: false, error: '更新样品失败' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  try {
    const { id } = await params
    const existing = await db.sample.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ success: false, error: '样品不存在' }, { status: 404 })
    }
    await db.sample.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Sample DELETE error:', error)
    return NextResponse.json({ success: false, error: '删除样品失败' }, { status: 500 })
  }
}
