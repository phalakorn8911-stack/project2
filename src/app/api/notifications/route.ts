export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { requireAuth } from "@/lib/api-auth"

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 })
    }

    const notifications = await prisma.notification.findMany({
      where: {
        userId: session.user.id,
        type: { notIn: ["warning", "low_stock", "out_of_stock"] },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    })

    return NextResponse.json(
      notifications.map((n) => ({
        id: n.id,
        title: n.title,
        message: n.message,
        type: n.type,
        read: n.isRead,
        createdAt: n.createdAt.toISOString(),
      }))
    )
  } catch (error) {
    console.error("Notifications API error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function PATCH() {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: session!.user.id, isRead: false },
      data: { isRead: true },
    })
    return NextResponse.json({ ok: true, updated: result.count })
  } catch (error) {
    console.error("Mark all notifications read error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
