import { prisma } from "@/lib/prisma"

export type NotificationType = "info" | "success" | "warning" | "urgent"

export const workOrderStatusLabels: Record<string, string> = {
  OPEN: "รับงาน",
  PENDING_APPROVAL: "รออนุมัติ",
  ASSIGNED: "มอบหมายแล้ว",
  DIAGNOSING: "กำลังตรวจ",
  IN_PROGRESS: "กำลังซ่อม",
  WAITING_PARTS: "รออะไหล่",
  READY_FOR_QC: "รอตรวจงาน",
  COMPLETED: "ซ่อมเสร็จ",
  CLOSED: "ปิดงาน",
  CANCELLED: "ยกเลิก",
}

export const repairRequestStatusLabels: Record<string, string> = {
  PENDING: "รอดำเนินการ",
  ACKNOWLEDGED: "รับทราบแล้ว",
  APPROVED: "อนุมัติแล้ว",
  WORK_ORDER_CREATED: "สร้างใบสั่งซ่อมแล้ว",
  REJECTED: "ปฏิเสธ",
}

export const urgencyLabels: Record<string, string> = {
  LOW: "ปกติ",
  MEDIUM: "ปานกลาง",
  HIGH: "สูง",
  EMERGENCY: "ด่วนมาก",
}

export function truncateText(text: string | null | undefined, max = 80) {
  if (!text) return ""
  const clean = text.replace(/\s+/g, " ").trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

// สร้าง notification ให้ผู้ใช้ที่ระบุ (ข้ามค่าว่าง/ซ้ำ) — ล้มเหลวไม่ทำให้ action หลักล้ม
export async function notifyUsers(
  userIds: (string | null | undefined)[],
  input: { title: string; message: string; type?: NotificationType }
) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return
  try {
    await prisma.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        title: input.title,
        message: input.message,
        type: input.type ?? "info",
      })),
    })
  } catch (error) {
    console.error("[notifications] create failed:", error)
  }
}

// สร้าง notification ให้ทุกคนในบทบาทที่ระบุ
export async function notifyRoles(
  roles: string[],
  input: { title: string; message: string; type?: NotificationType },
  excludeUserIds: (string | null | undefined)[] = []
) {
  try {
    const users = await prisma.user.findMany({
      where: { role: { name: { in: roles } }, status: "ACTIVE" },
      select: { id: true },
    })
    const excluded = new Set(excludeUserIds.filter((id): id is string => Boolean(id)))
    await notifyUsers(
      users.map((u) => u.id).filter((id) => !excluded.has(id)),
      input
    )
  } catch (error) {
    console.error("[notifications] notifyRoles failed:", error)
  }
}
