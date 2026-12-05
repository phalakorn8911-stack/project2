export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { Client } from "pg"
import { requireAuth } from "@/lib/api-auth"

function toNonNegative(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return 0
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export async function GET(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  try {
    const { searchParams } = new URL(request.url)
    const status = searchParams.get("status")
    const driverId = searchParams.get("driverId")
    await pg.connect()
    let query = `
      SELECT vt.*, d.first_name, d.last_name, d.rank, v."registrationNumber", v.brand, v.model
      FROM vehicle_trips vt
      JOIN drivers d ON d.id = vt."driverId"
      JOIN vehicles v ON v.id = vt."vehicleId"
      WHERE 1=1
    `
    const params: any[] = []; let idx = 1
    if (status) { query += ` AND vt.status = $${idx++}`; params.push(status) }
    if (driverId) { query += ` AND vt."driverId" = $${idx++}`; params.push(driverId) }
    query += ` ORDER BY vt."started_at" DESC`
    const result = await pg.query(query, params)
    return NextResponse.json(result.rows)
  } catch (error) {
    console.error("Vehicle trips API error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally { await pg.end() }
}

export async function POST(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  try {
    const body = await request.json()
    const { driverId, vehicleId, originTambon, originAmphoe, originProvince, destTambon, destAmphoe, destProvince, purpose, distanceOut, distanceReturn, fuelLiters } = body
    if (!driverId || !vehicleId) return NextResponse.json({ error: "กรุณากรอกข้อมูลให้ครบถ้วน" }, { status: 400 })
    const dOut = toNonNegative(distanceOut)
    const dReturn = toNonNegative(distanceReturn)
    const fuel = toNonNegative(fuelLiters)
    if (dOut === null || dReturn === null || fuel === null) {
      return NextResponse.json({ error: "ระยะทาง/น้ำมันต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" }, { status: 400 })
    }
    await pg.connect()
    const id = crypto.randomUUID()
    await pg.query(
      `INSERT INTO vehicle_trips (id, "driverId", "vehicleId", origin_tambon, origin_amphoe, origin_province, dest_tambon, dest_amphoe, dest_province, purpose, distance_out, distance_return, total_distance, fuel_liters)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, driverId, vehicleId, originTambon || "", originAmphoe || "", originProvince || "", destTambon || "", destAmphoe || "", destProvince || "", purpose || "", dOut, dReturn, dOut + dReturn, fuel]
    )
    return NextResponse.json({ id, message: "บันทึกสำเร็จ" }, { status: 201 })
  } catch (error) {
    console.error("Create trip error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally { await pg.end() }
}

export async function PATCH(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  try {
    const body = await request.json()
    const { id, status: newStatus, distanceOut, distanceReturn, fuelLiters } = body
    if (!id) return NextResponse.json({ error: "ไม่พบรหัส" }, { status: 400 })
    const hasDistanceUpdate = distanceOut !== undefined || distanceReturn !== undefined || fuelLiters !== undefined
    if (!newStatus && !hasDistanceUpdate) {
      return NextResponse.json({ error: "ไม่มีข้อมูลที่จะอัปเดต" }, { status: 400 })
    }
    const dOut = distanceOut === undefined ? undefined : toNonNegative(distanceOut)
    const dReturn = distanceReturn === undefined ? undefined : toNonNegative(distanceReturn)
    const fuel = fuelLiters === undefined ? undefined : toNonNegative(fuelLiters)
    if (dOut === null || dReturn === null || fuel === null) {
      return NextResponse.json({ error: "ระยะทาง/น้ำมันต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" }, { status: 400 })
    }
    await pg.connect()
    await pg.query(
      `UPDATE vehicle_trips SET
         distance_out = COALESCE($2::double precision, distance_out),
         distance_return = COALESCE($3::double precision, distance_return),
         total_distance = COALESCE($2::double precision, distance_out) + COALESCE($3::double precision, distance_return),
         fuel_liters = COALESCE($4::double precision, fuel_liters),
         status = COALESCE($5::text, status),
         "ended_at" = CASE WHEN $5::text = 'completed' THEN NOW() ELSE "ended_at" END,
         "updatedAt" = NOW()
       WHERE id = $1`,
      [id, dOut ?? null, dReturn ?? null, fuel ?? null, newStatus ?? null]
    )
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Update trip error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally { await pg.end() }
}

export async function DELETE(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const pg = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get("id")
    if (!id) return NextResponse.json({ error: "ไม่พบรหัส" }, { status: 400 })
    await pg.connect()
    await pg.query(`DELETE FROM vehicle_trips WHERE id = $1`, [id])
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Delete trip error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  } finally { await pg.end() }
}
