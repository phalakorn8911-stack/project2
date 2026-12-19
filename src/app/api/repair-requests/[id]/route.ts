export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireAuth } from "@/lib/api-auth"
import { notifyUsers, repairRequestStatusLabels } from "@/lib/notifications"

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const req = await prisma.repairRequest.findUnique({
      where: { id },
      include: {
        vehicle: true,
        requester: true,
        workOrder: true,
      },
    })

    if (!req) {
      return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 })
    }

    return NextResponse.json(req)
  } catch (error) {
    console.error("Get repair request error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const body = await request.json()

    const current = await prisma.repairRequest.findUnique({
      where: { id },
      select: {
        requesterId: true,
        status: true,
        requestNumber: true,
        vehicle: { select: { registrationNumber: true } },
      },
    })
    if (!current) {
      return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 })
    }

    const req = await prisma.repairRequest.update({
      where: { id },
      data: {
        ...(body.symptoms !== undefined && { symptoms: body.symptoms }),
        ...(body.systemCategory !== undefined && { systemCategory: body.systemCategory }),
        ...(body.urgency !== undefined && { urgency: body.urgency }),
        ...(body.mileage !== undefined && { mileage: body.mileage }),
        ...(body.status !== undefined && { status: body.status }),
        ...(body.photoUrl !== undefined && { photoUrl: body.photoUrl }),
      },
      include: {
        vehicle: true,
        requester: true,
      },
    })

    if (
      body.status !== undefined &&
      body.status !== current.status &&
      current.requesterId !== session!.user.id
    ) {
      const label = repairRequestStatusLabels[body.status] ?? body.status
      const type =
        body.status === "REJECTED"
          ? "warning"
          : body.status === "APPROVED" || body.status === "WORK_ORDER_CREATED"
            ? "success"
            : "info"

      await notifyUsers([current.requesterId], {
        title: `อัปเดตคำขอแจ้งซ่อม ${current.requestNumber}`,
        message: `สถานะเปลี่ยนเป็น "${label}" — รถ ${current.vehicle.registrationNumber}`,
        type,
      })
    }

    return NextResponse.json(req)
  } catch (error) {
    console.error("Update repair request error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    await prisma.workOrder.updateMany({ where: { repairRequestId: id }, data: { repairRequestId: null } })
    await prisma.repairRequest.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error("Delete repair request error:", error)
    if (error.code === "P2025") {
      return NextResponse.json({ error: "ไม่พบรายการที่ต้องการลบ" }, { status: 404 })
    }
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
