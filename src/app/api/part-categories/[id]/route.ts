export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { requireAuth } from "@/lib/api-auth"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const body = await request.json()
    const name = typeof body.name === "string" ? body.name.trim() : ""
    if (!name) {
      return NextResponse.json({ error: "กรุณากรอกชื่อหมวดหมู่" }, { status: 400 })
    }
    const category = await prisma.partCategory.update({ where: { id }, data: { name } })
    return NextResponse.json({ id: category.id, name: category.name })
  } catch (error: any) {
    console.error("Update part category error:", error)
    if (error.code === "P2025") {
      return NextResponse.json({ error: "ไม่พบหมวดหมู่ที่ต้องการแก้ไข" }, { status: 404 })
    }
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuth()
  if (error) return error
  try {
    const { id } = await params
    const inUse = await prisma.part.count({ where: { categoryId: id } })
    if (inUse > 0) {
      return NextResponse.json(
        { error: `ไม่สามารถลบได้ มีอะไหล่ใช้หมวดนี้อยู่ ${inUse} รายการ` },
        { status: 409 }
      )
    }
    await prisma.partCategory.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error("Delete part category error:", error)
    if (error.code === "P2025") {
      return NextResponse.json({ error: "ไม่พบหมวดหมู่ที่ต้องการลบ" }, { status: 404 })
    }
    if (error.code === "P2003") {
      return NextResponse.json({ error: "ไม่สามารถลบได้ มีรายการที่เกี่ยวข้อง" }, { status: 409 })
    }
    return NextResponse.json({ error: "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์" }, { status: 500 })
  }
}
