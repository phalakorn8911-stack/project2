export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireAuth } from "@/lib/api-auth"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const schedule = await prisma.maintenanceSchedule.findUnique({
      where: { id },
      include: {
        vehicle: true,
        plan: true,
      },
    })

    if (!schedule) {
      return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 })
    }

    return NextResponse.json(schedule)
  } catch (error) {
    console.error("Get maintenance schedule error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const body = await request.json()

    const schedule = await prisma.maintenanceSchedule.update({
      where: { id },
      data: {
        ...(body.lastPerformedDate !== undefined && { lastPerformedDate: body.lastPerformedDate ? new Date(body.lastPerformedDate) : null }),
        ...(body.lastPerformedMileage !== undefined && { lastPerformedMileage: body.lastPerformedMileage }),
        ...(body.nextDueDate !== undefined && { nextDueDate: body.nextDueDate ? new Date(body.nextDueDate) : null }),
        ...(body.nextDueMileage !== undefined && { nextDueMileage: body.nextDueMileage }),
        ...(body.status !== undefined && { status: body.status }),
      },
      include: {
        vehicle: true,
        plan: true,
      },
    })

    return NextResponse.json(schedule)
  } catch (error) {
    console.error("Update maintenance schedule error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    await prisma.maintenanceSchedule.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error("Delete maintenance schedule error:", error)
    if (error.code === "P2025") {
      return NextResponse.json({ error: "ไม่พบรายการที่ต้องการลบ" }, { status: 404 })
    }
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
