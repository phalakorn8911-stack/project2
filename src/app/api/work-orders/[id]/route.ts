export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Client } from "pg"
import { requireAuth, isMechanicLike } from "@/lib/api-auth"
import { notifyUsers, truncateText, workOrderStatusLabels } from "@/lib/notifications"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  const role = (session!.user as any).role
  if (!isMechanicLike(role)) {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลและช่างซ่อมเท่านั้น" }, { status: 403 })
  }
  try {
    const { id } = await params
    const body = await request.json()

    const current = await prisma.workOrder.findUnique({
      where: { id },
      select: {
        woNumber: true,
        status: true,
        mechanicId: true,
        supervisorId: true,
        symptoms: true,
        vehicle: { select: { registrationNumber: true } },
        repairRequest: { select: { requesterId: true } },
      },
    })
    if (!current) {
      return NextResponse.json({ error: "ไม่พบใบงาน" }, { status: 404 })
    }

    const updateData: any = {}
    if (body.status !== undefined) {
      updateData.status = body.status
      if (body.status === "COMPLETED") {
        updateData.endDate = new Date()
      } else if (body.status === "IN_PROGRESS" && !body.startDate) {
        updateData.startDate = new Date()
      }
    }
    if (body.mechanicId !== undefined) updateData.mechanicId = body.mechanicId
    if (body.supervisorId !== undefined) updateData.supervisorId = body.supervisorId
    if (body.woNumber !== undefined) updateData.woNumber = body.woNumber
    if (body.symptoms !== undefined) updateData.symptoms = body.symptoms
    if (body.diagnosis !== undefined) updateData.diagnosis = body.diagnosis

    const wo = await prisma.workOrder.update({
      where: { id },
      data: updateData,
    })

    const actorId = session!.user.id
    const registration = current.vehicle.registrationNumber
    const notified = new Set<string>()

    if (
      body.mechanicId !== undefined &&
      body.mechanicId &&
      body.mechanicId !== current.mechanicId &&
      body.mechanicId !== actorId
    ) {
      notified.add(body.mechanicId)
      const summary = truncateText(current.symptoms)
      await notifyUsers([body.mechanicId], {
        title: `ได้รับมอบหมายใบงาน ${current.woNumber}`,
        message: `รถ ${registration}${summary ? ` — ${summary}` : ""}`,
        type: "info",
      })
    }

    if (body.status !== undefined && body.status !== current.status) {
      const label = workOrderStatusLabels[body.status] ?? body.status
      const type =
        body.status === "CANCELLED"
          ? "warning"
          : body.status === "COMPLETED" || body.status === "CLOSED"
            ? "success"
            : "info"
      const targets = [
        current.supervisorId,
        current.mechanicId,
        current.repairRequest?.requesterId,
      ].filter((uid): uid is string => Boolean(uid) && uid !== actorId && !notified.has(uid!))

      await notifyUsers(targets, {
        title: `อัปเดตใบงาน ${current.woNumber}`,
        message: `สถานะเปลี่ยนเป็น "${label}" — รถ ${registration}`,
        type,
      })
    }

    return NextResponse.json({ id: wo.id, status: wo.status })
  } catch (error) {
    console.error("Update work order error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  const role = (session!.user as any).role
  if (!isMechanicLike(role)) {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลและช่างซ่อมเท่านั้น" }, { status: 403 })
  }
  const pg = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  })
  try {
    const { id } = await params
    await pg.connect()

    await pg.query(`DELETE FROM work_order_parts WHERE "workOrderId" = $1`, [id])
    await pg.query(`DELETE FROM work_order_tasks WHERE "workOrderId" = $1`, [id])
    await pg.query(`DELETE FROM work_orders WHERE id = $1`, [id])

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Delete work order error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally {
    await pg.end()
  }
}
