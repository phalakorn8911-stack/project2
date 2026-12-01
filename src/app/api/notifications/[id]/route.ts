export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireAuth } from "@/lib/api-auth"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const body = await request.json().catch(() => ({}))
    const read = body.read === undefined ? true : Boolean(body.read)

    const existing = await prisma.notification.findFirst({
      where: { id, userId: session!.user.id },
      select: { id: true },
    })
    if (!existing) {
      return NextResponse.json({ error: "ไม่พบการแจ้งเตือน" }, { status: 404 })
    }

    const notification = await prisma.notification.update({
      where: { id },
      data: { isRead: read },
    })

    return NextResponse.json({ id: notification.id, read: notification.isRead })
  } catch (error) {
    console.error("Update notification error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params

    const result = await prisma.notification.deleteMany({
      where: { id, userId: session!.user.id },
    })
    if (result.count === 0) {
      return NextResponse.json({ error: "ไม่พบการแจ้งเตือน" }, { status: 404 })
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Delete notification error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
