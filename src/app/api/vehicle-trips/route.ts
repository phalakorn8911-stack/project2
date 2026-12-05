export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { Client } from "pg"
import { requireAuth } from "@/lib/api-auth"

function toNonNegative(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return 0
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

async function getFuelRate(pg: Client, vehicleId: string): Promise<number | null> {
  const own = await pg.query(
    `SELECT "fuelRate" FROM fuel_consumption WHERE "vehicleId" = $1 AND "fuelRate" > 0 ORDER BY "recordedAt" DESC LIMIT 1`,
    [vehicleId]
  )
  if (own.rows.length > 0) return Number(own.rows[0].fuelRate)
  const byModel = await pg.query(
    `SELECT fc."fuelRate"
       FROM fuel_consumption fc
       JOIN vehicles v2 ON v2.id = fc."vehicleId"
       JOIN vehicles v ON v.id = $1
      WHERE v2.brand = v.brand AND v2.model = v.model AND fc."fuelRate" > 0
      ORDER BY fc."recordedAt" DESC LIMIT 1`,
    [vehicleId]
  )
  return byModel.rows.length > 0 ? Number(byModel.rows[0].fuelRate) : null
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
      SELECT vt.*, d.first_name, d.last_name, d.rank, v."registrationNumber", v.brand, v.model,
        COALESCE(
          (SELECT fc."fuelRate" FROM fuel_consumption fc
            WHERE fc."vehicleId" = v.id AND fc."fuelRate" > 0
            ORDER BY fc."recordedAt" DESC LIMIT 1),
          (SELECT fc."fuelRate" FROM fuel_consumption fc
             JOIN vehicles v2 ON v2.id = fc."vehicleId"
            WHERE v2.brand = v.brand AND v2.model = v.model AND fc."fuelRate" > 0
            ORDER BY fc."recordedAt" DESC LIMIT 1)
        ) AS model_fuel_rate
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
    const total = dOut + dReturn
    let fuelUsed = fuel
    if (fuelUsed === 0 && total > 0) {
      const rate = await getFuelRate(pg, vehicleId)
      if (rate && rate > 0) fuelUsed = round2(total / rate)
    }
    const id = crypto.randomUUID()
    await pg.query(
      `INSERT INTO vehicle_trips (id, "driverId", "vehicleId", origin_tambon, origin_amphoe, origin_province, dest_tambon, dest_amphoe, dest_province, purpose, distance_out, distance_return, total_distance, fuel_liters)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, driverId, vehicleId, originTambon || "", originAmphoe || "", originProvince || "", destTambon || "", destAmphoe || "", destProvince || "", purpose || "", dOut, dReturn, total, fuelUsed]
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
    const current = await pg.query(
      `SELECT "vehicleId", distance_out, distance_return, fuel_liters FROM vehicle_trips WHERE id = $1`,
      [id]
    )
    if (current.rows.length === 0) return NextResponse.json({ error: "ไม่พบรายการ" }, { status: 404 })
    const cur = current.rows[0]
    const newOut = dOut === undefined ? Number(cur.distance_out) || 0 : dOut
    const newRet = dReturn === undefined ? Number(cur.distance_return) || 0 : dReturn
    const total = newOut + newRet
    const distanceChanged = dOut !== undefined || dReturn !== undefined
    let newFuel: number
    if (fuel !== undefined && fuel > 0) {
      newFuel = fuel
    } else if (distanceChanged) {
      const rate = await getFuelRate(pg, cur.vehicleId)
      newFuel = rate && rate > 0 ? round2(total / rate) : Number(cur.fuel_liters) || 0
    } else {
      newFuel = Number(cur.fuel_liters) || 0
    }
    await pg.query(
      `UPDATE vehicle_trips SET
         distance_out = $2,
         distance_return = $3,
         total_distance = $4,
         fuel_liters = $5,
         status = COALESCE($6::text, status),
         "ended_at" = CASE WHEN $6::text = 'completed' THEN NOW() ELSE "ended_at" END,
         "updatedAt" = NOW()
       WHERE id = $1`,
      [id, newOut, newRet, total, newFuel, newStatus ?? null]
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
