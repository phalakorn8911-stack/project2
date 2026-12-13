export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import bcrypt from "bcryptjs"
import { requireAuth, isAdminLike } from "@/lib/api-auth"

export async function GET(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  const role = (session!.user as any).role
  const isAdmin = isAdminLike(role)
  try {
    const url = new URL(request.url)
    
    // GET /api/users?roles=true -> return roles only (เฉพาะผู้ดูแลระบบ)
    if (url.searchParams.get("roles") === "true") {
      if (!isAdmin) {
        return NextResponse.json({ error: "ไม่มีสิทธิ์เข้าถึง" }, { status: 403 })
      }
      const roles = await prisma.role.findMany({
        orderBy: { name: "asc" },
      })
      return NextResponse.json(roles.map((r) => ({ id: r.id, name: r.name, description: r.description })))
    }

    const users = await prisma.user.findMany({
      include: { role: true, unit: true },
      orderBy: { name: "asc" },
    })

    // ผู้ใช้ทั่วไปเห็นเฉพาะข้อมูลพื้นฐานที่จำเป็นต่อการเลือกช่าง/ผู้ดูแล
    if (!isAdmin) {
      return NextResponse.json(
        users.map((u) => ({
          id: u.id, name: u.name, rank: u.rank,
          firstName: u.firstName, lastName: u.lastName,
          role: u.role.name, photoUrl: u.photoUrl,
        }))
      )
    }

    return NextResponse.json(
      users.map((u) => ({
        id: u.id, name: u.name, rank: u.rank,
        firstName: u.firstName, lastName: u.lastName, email: u.email,
        roleId: u.roleId, role: u.role.name, unitId: u.unitId,
        unit: u.unit?.name ?? "-", status: u.status,
        address: u.address, maritalStatus: u.maritalStatus,
        education: u.education, nationalId: u.nationalId,
        civilianLicense: u.civilianLicense, armyLicense: u.armyLicense,
        photoUrl: u.photoUrl,
      }))
    )
  } catch (error) {
    console.error("Users API error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const { session, error } = await requireAuth()
  if (error) return error
  // กันสร้าง admin มั่ว: เฉพาะ admin สร้างผู้ใช้ได้
  if (!isAdminLike((session!.user as any).role)) {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบเท่านั้น" }, { status: 403 })
  }
  try {
    const body = await request.json()

    // Batch create: { items: [...users] }
    if (Array.isArray(body.items)) {
      const items = body.items.slice(0, 20)
      const results: any[] = []

      for (const item of items) {
        if (!item.email || !item.password || !item.name || !item.roleId) continue

        const existing = await prisma.user.findUnique({ where: { email: item.email } })
        if (existing) continue

        const hashedPassword = await bcrypt.hash(item.password, 10)
        const user = await prisma.user.create({
          data: {
            email: item.email,
            password: hashedPassword,
            name: item.name,
            rank: item.rank || null,
            firstName: item.firstName || null,
            lastName: item.lastName || null,
            roleId: item.roleId,
            unitId: item.unitId || null,
          },
        })
        results.push({ id: user.id, name: user.name, email: user.email })
      }

      return NextResponse.json({ created: results.length })
    }

    // Single create (legacy)
    const { email, password, name, rank, firstName, lastName, roleId, unitId } = body

    if (!email || !password || !name || !roleId) {
      return NextResponse.json({ error: "กรุณากรอกอีเมล, รหัสผ่าน, ชื่อ, และบทบาท" }, { status: 400 })
    }

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return NextResponse.json({ error: "อีเมลซ้ำ" }, { status: 400 })
    }

    const role = await prisma.role.findUnique({ where: { id: roleId } })
    if (role?.name === "admin") {
      const adminCount = await prisma.user.count({
        where: { role: { name: "admin" } },
      })
      if (adminCount >= 2) {
        return NextResponse.json({ error: "มีผู้ดูแลระบบ admin แล้ว 2 คน ไม่สามารถเพิ่มได้" }, { status: 400 })
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10)

    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        rank: rank || null,
        firstName: firstName || null,
        lastName: lastName || null,
        roleId,
        unitId: unitId || null,
      },
    })

    return NextResponse.json({ id: user.id, name: user.name, email: user.email })
  } catch (error) {
    console.error("Create user error:", error)
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
