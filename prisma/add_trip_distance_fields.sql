-- ============================================================
-- Migration: เพิ่มฟิลด์ระยะทาง/น้ำมันในตาราง vehicle_trips
-- (ตารางนี้ไม่อยู่ใน Prisma schema — ใช้ raw SQL ผ่าน pg)
-- ============================================================
-- total_distance คำนวณจาก distance_out + distance_return ใน API
-- ============================================================

ALTER TABLE vehicle_trips
  ADD COLUMN IF NOT EXISTS distance_out     double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS distance_return  double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_distance   double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fuel_liters      double precision NOT NULL DEFAULT 0;
