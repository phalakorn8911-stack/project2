export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Client } from "pg"
import { requireAuth, isMechanicLike } from "@/lib/api-auth"
import { notifyUsers, truncateText } from "@/lib/notifications"

export async function GET() {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const workOrders = await prisma.workOrder.findMany({
      include: {
        vehicle: true,
        mechanic: true,
        supervisor: true,
        repairRequest: true,
      },
      orderBy: { woNumber: "desc" },
    })

    return NextResponse.json(
      workOrders.map((wo) => ({
        id: wo.id,
        woNumber: wo.woNumber,
        vehicleId: wo.vehicleId,
        vehicleRegistration: wo.vehicle.registrationNumber,
        issueDescription: wo.repairRequest?.symptoms ?? wo.symptoms ?? "ไม่ระบุอาการ",
        symptoms: wo.symptoms ?? "",
        diagnosis: wo.diagnosis ?? "",
        urgency: wo.repairRequest?.urgency ?? "MEDIUM",
        mechanicId: wo.mechanicId ?? null,
        mechanicName: wo.mechanic?.name ?? "-",
        mechanicPhotoUrl: wo.mechanic?.photoUrl ?? null,
        supervisorId: wo.supervisorId ?? null,
        supervisorName: wo.supervisor?.name ?? "-",
        status: wo.status,
      }))
    )
  } catch (error) {
    console.error("Work Orders API error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function POST(request: Request) {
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
    const { vehicleId, supervisorId, repairRequestId, mechanicId, issueDescription, symptoms } = await request.json()

    if (!vehicleId || !supervisorId) {
      return NextResponse.json({ error: "กรุณากรอกยานพาหนะ, ผู้ควบคุม" }, { status: 400 })
    }

    await pg.connect()

    const year = new Date().getFullYear()
    const suffix = crypto.randomUUID().slice(0, 4).toUpperCase()
    const woNumber = `WO-${year}-${suffix}`

    const id = crypto.randomUUID()
    const result = await pg.query(
      `INSERT INTO "work_orders" ("id", "woNumber", "vehicleId", "supervisorId", "repairRequestId", "mechanicId", "status", "symptoms")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING "id", "woNumber"`,
      [id, woNumber, vehicleId, supervisorId, repairRequestId || null, mechanicId || null, "OPEN", symptoms || ""]
    )

    if (repairRequestId) {
      await pg.query(`UPDATE "repair_requests" SET "status" = 'WORK_ORDER_CREATED' WHERE id = $1`, [repairRequestId])
    }

    const actorId = session!.user.id
    const vehicleRes = await pg.query('SELECT "registrationNumber" FROM vehicles WHERE id = $1', [vehicleId])
    const registration = vehicleRes.rows[0]?.registrationNumber ?? "ไม่ทราบทะเบียน"
    const summary = truncateText(symptoms || issueDescription)
    const notified = new Set<string>()

    if (mechanicId && mechanicId !== actorId) {
      notified.add(mechanicId)
      await notifyUsers([mechanicId], {
        title: `ได้รับมอบหมายใบงาน ${woNumber}`,
        message: `รถ ${registration}${summary ? ` — ${summary}` : ""}`,
        type: "info",
      })
    }

    if (supervisorId !== actorId && !notified.has(supervisorId)) {
      await notifyUsers([supervisorId], {
        title: `มีใบงานใหม่ ${woNumber}`,
        message: `รถ ${registration}${summary ? ` — ${summary}` : ""}`,
        type: "info",
      })
    }

    if (repairRequestId) {
      const rrRes = await pg.query('SELECT "requesterId", "requestNumber" FROM repair_requests WHERE id = $1', [repairRequestId])
      const rr = rrRes.rows[0]
      if (rr?.requesterId && rr.requesterId !== actorId) {
        await notifyUsers([rr.requesterId], {
          title: `สร้างใบสั่งซ่อมแล้ว ${woNumber}`,
          message: `รถ ${registration} — คำขอ ${rr.requestNumber} ได้รับการเปิดใบงานซ่อมแล้ว`,
          type: "success",
        })
      }
    }

    return NextResponse.json({ id: result.rows[0].id, woNumber: result.rows[0].woNumber, message: "สร้างใบสั่งซ่อมสำเร็จ" }, { status: 201 })
  } catch (error: any) {
    console.error("Create work order error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally {
    await pg.end()
  }
}
