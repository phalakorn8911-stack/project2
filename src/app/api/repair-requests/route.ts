export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { Client } from "pg"
import { requireAuth } from "@/lib/api-auth"
import { notifyRoles, notifyUsers, truncateText, urgencyLabels } from "@/lib/notifications"

export async function GET() {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  })
  try {
    await pg.connect()
    const result = await pg.query(
      `SELECT rr.id, rr."requestNumber", rr."vehicleId", rr."requesterId", rr.symptoms,
              rr."systemCategory", rr.urgency, rr.mileage, rr.status, rr."photoUrl",
              v."registrationNumber" as "vehicleName"
       FROM "repair_requests" rr
       LEFT JOIN vehicles v ON v.id = rr."vehicleId"
       ORDER BY rr."requestNumber" DESC`
    )
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error("Repair requests API error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally {
    await pg.end()
  }
}

export async function POST(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  })
  try {
    const body = await request.json()
    const { vehicleId, requesterId, symptoms, systemCategory, urgency, mileage, photoUrl } = body

    if (!vehicleId || !requesterId || !symptoms || !systemCategory) {
      return NextResponse.json({ error: "กรุณากรอกยานพาหนะ, อาการ, ประเภทระบบ, ความเร่งด่วน" }, { status: 400 })
    }

    await pg.connect()

    // สร้าง requestNumber แบบ UUID 4 หลักท้าย
    const year = new Date().getFullYear()
    const suffix = crypto.randomUUID().slice(0, 4).toUpperCase()
    const requestNumber = `RR-${year}-${suffix}`

    const id = crypto.randomUUID()
    const result = await pg.query(
      `INSERT INTO "repair_requests" ("id", "requestNumber", "vehicleId", "requesterId", "symptoms", "systemCategory", "urgency", "mileage", "status", "photoUrl")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING "id", "requestNumber"`,
      [id, requestNumber, vehicleId, requesterId, symptoms, systemCategory, urgency || "MEDIUM", mileage || 0, "PENDING", photoUrl || null]
    )

    const vehicleRes = await pg.query('SELECT "registrationNumber" FROM vehicles WHERE id = $1', [vehicleId])
    const registration = vehicleRes.rows[0]?.registrationNumber ?? "ไม่ทราบทะเบียน"
    const urgencyCode = urgency || "MEDIUM"

    await notifyRoles(
      ["admin", "commander", "mechanic", "head_mechanic"],
      {
        title: `แจ้งซ่อมใหม่ ${requestNumber}`,
        message: `รถ ${registration} — ${truncateText(symptoms)} (ความเร่งด่วน: ${urgencyLabels[urgencyCode] ?? urgencyCode})`,
        type: urgencyCode === "HIGH" || urgencyCode === "EMERGENCY" ? "urgent" : "info",
      },
      [requesterId]
    )

    await notifyUsers([requesterId], {
      title: "ส่งคำขอแจ้งซ่อมสำเร็จ",
      message: `คำขอ ${requestNumber} ของรถ ${registration} ถูกส่งเข้าระบบแล้ว`,
      type: "success",
    })

    return NextResponse.json({ id: result.rows[0].id, requestNumber: result.rows[0].requestNumber, message: "สร้างบันทึกซ่อมสำเร็จ" }, { status: 201 })
  } catch (error: any) {
    console.error("Repair request create error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally {
    await pg.end()
  }
}
