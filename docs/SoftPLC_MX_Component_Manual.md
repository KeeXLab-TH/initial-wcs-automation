# คู่มือการใช้งาน Initial SoftPLC, GX Works3 และ MX Component
**ระบบ Initial WCS Automation — Festo MPS Conveyor & Stacking Magazine 3D Simulator**

คู่มือนี้อธิบายภาพรวมการทำงานและขั้นตอนการตั้งค่าแบบละเอียดทีละขั้น ทั้งกรณี **ใช้งานทันทีโดยไม่ต้องเปิด GX Works3** และกรณี **เขียน Ladder ใน GX Works3 + GX Simulator3 เพื่อควบคุม 3D Simulator เหมือนต่อ PLC จริง**

---

## 1. ภาพรวมระบบ: ทำไมต้องมี MX Component?

เมื่อคุณมี **PLC Mitsubishi FX5U จริง** ตัวเครื่องจะมีพอร์ต LAN เปิด **SLMP 3E Binary (Port 5010)** ให้ `Initial Gateways` เชื่อมต่อผ่านสาย LAN ได้ทันที  
แต่เมื่อจำลองด้วย **GX Simulator3** บนคอมพิวเตอร์ ตัว GX Simulator3 **ไม่ได้เปิดพอร์ตเครือข่าย 5010** ออกมาภายนอก มันสื่อสารผ่านหน่วยความจำภายในเครื่องเท่านั้น

จึงต้องใช้ **MX Component** (ไดรเวอร์อย่างเป็นทางการจาก Mitsubishi) เป็นตัวกลางดึงค่า `X / Y / M / D` ระหว่าง **GX Simulator3** กับ **Initial Gateways**

```mermaid
flowchart LR
    WEB["เว็บ 3D Simulator\n(initial-wcs.vercel.app)"] <-->|"HTTP / Sync\n127.0.0.1:18800"| GW["Initial_Gateways.exe\n(Native Rust Engine)"]
    GW <-->|"แบบที่ 1: SoftPLC ในตัว\nSLMP 3E · 127.0.0.10:5010"| VCPU["Virtual FX5U CPU\n(ไม่ต้องลง MX Component)"]
    GW <-->|"แบบที่ 2: MX Component\n(Logical Station)"| MX["MX Component\n(Communication Settings Utility)"]
    MX <-->|"Shared Memory"| SIM3["GX Simulator3\n(รัน Ladder จาก GX Works3)"]
    GW <-->|"แบบที่ 3: PLC จริง\nSLMP 3E · 192.168.3.10:5010"| REAL["Mitsubishi FX5U\n(ต่อสาย LAN จริง)"]
```

> **สรุปเลือกใช้ให้ถูกงาน:**
> - **อยากลองเล่น 3D / เทส Force I/O ทันที** → ใช้ **แบบที่ 1 (SoftPLC ในตัว)** ไม่ต้องลง MX Component และไม่ต้องเปิด GX Works3
> - **อยากเขียน Ladder เองใน GX Works3 โดยไม่มี PLC จริง** → ใช้ **แบบที่ 2 (GX Simulator3 + MX Component)**
> - **มีตู้ PLC FX5U จริงต่อสาย LAN** → ใช้ **แบบที่ 3 (ต่อผ่าน IP `192.168.3.10:5010`)**

---

## 2. แบบที่ 1: ใช้งาน SoftPLC ในตัวทันที (ไม่ต้องลง MX Component)

1. เปิดโปรแกรม **`Initial_Gateways.exe`** (กด Allow สิทธิ์ Administrator เพื่อให้เปิดพอร์ตและจัดการ IP ได้)
2. คลิกเมนูซ้าย **`SoftPLC · DEMO`** → เลือกการ์ดรุ่น **`Mitsubishi FX5U`**
3. ตรวจสอบสถานะด้านบนให้เป็น **`RUN`** ที่ **`127.0.0.10:5010`**
   - *(ทางเลือก)* หากต้องการให้มี IP เหมือน PLC จริงบนการ์ดแลน เช่น `192.168.3.10` ให้กดปุ่ม **`+ เพิ่มบนการ์ดแลน`**
4. กดปุ่มสีส้ม **`+ เพิ่มเข้า Fleet & ซิงก์เว็บ`** เพื่อให้เว็บ 3D มองเห็น SoftPLC ตัวนี้โดยอัตโนมัติ
5. *(ทางเลือก)* กดปุ่ม **`เปิดโปรแกรม`** ในกรอบ *โปรแกรม Conveyor อัตโนมัติในตัว* หากต้องการให้ SoftPLC รันลอจิกสายพานให้อัตโนมัติ
6. เปิดเว็บ **https://initial-wcs.vercel.app/** → เข้าสู่หน้า 3D Simulator → เปลี่ยนโหมดเป็น **`PROGRAMMER MODE`**
7. ลองคลิก Force บิต **`Y0`–`Y3`** หรือแก้ค่า **`D200`** (ความเร็วสายพาน `0–4000`) ในหน้า SoftPLC ของแอป — ชิ้นงานและสายพานในเว็บ 3D จะขยับตามทันทีแบบเรียลไทม์

---

## 3. แบบที่ 2: ตั้งค่า MX Component เพื่อเชื่อม GX Works3 + GX Simulator3

### ขั้นตอนที่ 3.1 — ตั้งค่าใน Communication Settings Utility (ทำครั้งเดียว)

เปิดโปรแกรม **Communication Settings Utility** (อยู่ในเมนู Start → MELSOFT → MX Component) แล้วทำตามลำดับ:

| ขั้นตอน | หน้าจอ / ช่องที่ต้องกรอก | ค่าที่ต้องเลือก / กรอก |
| :---: | :--- | :--- |
| **1** | หน้าหลักแท็บ `Target setting` | กดปุ่ม **`Wizard...`** ทางขวาบน |
| **2** | **Logical station number** | พิมพ์เลข **`1`** *(จำเลขนี้ไว้)* → กด **Next** |
| **3** | **PC side I/F** | เลือก **`GX Simulator3`** → กด **Next** |
| **4** | **PLC side I/F / CPU type** | เลือก **`FX5UCPU`** *(ให้ตรงรุ่นใน GX Works3)* → กด **Next** |
| **5** | หน้าตั้งค่าอื่นๆ (Network / Station) | คงค่าเริ่มต้น (Default) → กด **Next** ไปเรื่อยๆ |
| **6** | **Comment** *(ใส่หรือไม่ใส่ก็ได้)* | พิมพ์ `Initial WCS FX5U Sim` → กด **Finish** |

### ขั้นตอนที่ 3.2 — รันโปรเจกต์ใน GX Works3 (เปิด GX Simulator3)

1. เปิดโปรแกรม **GX Works3**
2. สร้างโปรเจกต์ใหม่: **Project → New** (`Series: FX5CPU`, `Type: FX5U`, `Language: Ladder`)
3. เขียนโปรแกรม Ladder โดยอ้างอิงตำแหน่ง I/O ตาม **หัวข้อที่ 4** ด้านล่าง
4. กด **Convert → Rebuild All** (`F4`)
5. กด **Debug → Simulation → Start/Stop Simulation**
6. รอจนหน้าต่าง **GX Simulator3** ขึ้นไฟสีเขียว **`RUN`** (เปิดค้างไว้ตลอดการใช้งาน)

### ขั้นตอนที่ 3.3 — ทดสอบการเชื่อมต่อใน Communication Settings Utility

1. กลับมาที่โปรแกรม **Communication Settings Utility**
2. คลิกแท็บ **`Communication test`**
3. ช่อง **Logical station number** เลือกเลข **`1`**
4. กดปุ่ม **`Test`** → หากขึ้น **`Communication test succeeded`** แปลว่าเชื่อมต่อสำเร็จ 100%

### ขั้นตอนที่ 3.4 — ตรวจสอบสถานะใน Initial Gateways

1. เปิด **`Initial_Gateways.exe`** → เมนู **`SoftPLC · DEMO`** → **`Mitsubishi FX5U`**
2. กดปุ่ม **`สแกน`** ที่กล่อง *GX Works3 / Simulator3 & โปรแกรมในตัว*
3. ตรวจสอบว่าทั้ง 3 รายการขึ้นสถานะพร้อมใช้งาน (`GX Works3`, `GX Simulator3 Process`, `MX Component COM`)

---

## 4. ตาราง I/O มาตรฐานสำหรับเขียน Ladder (FX5U)

### Digital & Analog Input (3D Simulator → PLC)

| Address FX5U | ขา Festo | ชนิด | Polarity | ความหมายการทำงาน |
| :---: | :---: | :---: | :---: | :--- |
| **`X0`** | `C.I0` | DI | NO | เซ็นเซอร์ B1 ฝั่งตัวกั้น (Start / Separator) |
| **`X1`** | `C.I1` | DI | NO | เซ็นเซอร์ B2 กึ่งกลางสายพาน (ใต้ Magazine) |
| **`X2`** | `C.I2` | DI | **NC** | เซ็นเซอร์ B3 ปลายสายพาน *(Active-Low: ไม่มีชิ้นงาน = ON, มีชิ้นงาน = OFF)* |
| **`X3`** | `C.I3` | DI | NO | เซ็นเซอร์ตรวจตัวกั้นคัดแยก (Separator Extended) |
| **`X4`** | `M.I0` | DI | NO | ลิมิตกระบอกสูบถีบหดสุด (Magazine Retracted) |
| **`X5`** | `M.I1` | DI | NO | ลิมิตกระบอกสูบถีบยืดสุด (Magazine Extended) |
| **`X6`** | `M.I2` | DI | NO | เซ็นเซอร์เช็คชิ้นงานหมดท่อ (Magazine Empty) |
| **`D100`** | `C.AI0` | AI | `0–4000` | เซ็นเซอร์วัดระยะ/ความสูง `SOEG-RTD-Q20` (`0–10V` เทียบเท่า `0–4000`) |

### Digital & Analog Output (PLC → 3D Simulator)

| Address FX5U | ขา Festo | ชนิด | ช่วงค่า | ความหมายการทำงาน |
| :---: | :---: | :---: | :---: | :--- |
| **`Y0`** | `C.Q0` | DO | `0 / 1` | มอเตอร์สายพานเดินหน้า (Conveyor Forward) |
| **`Y1`** | `C.Q1` | DO | `0 / 1` | มอเตอร์สายพานถอยหลัง (Conveyor Reverse) |
| **`Y2`** | `C.Q2` | DO | `0 / 1` | โซลินอยด์ตัวกั้นคัดแยก (Rotary Separator) |
| **`Y3`** | `M.Q0` | DO | `0 / 1` | โซลินอยด์วาล์วถีบชิ้นงานออกจากท่อ (Magazine Ejector) |
| **`D200`** | `C.AQ0` | AO | `0–4000` | สัญญาณคุมความเร็วสายพาน (`0–10V` แนะนำตั้งไว้ที่ `2400–3200`) |

> **ข้อควรระวังเรื่อง `D200`:** ในโหมด **`PROGRAMMER MODE`** หากสั่ง `Y0 = ON` แต่ `D200 = 0` สายพานจะไม่หมุน อย่าลืมสั่ง `MOV K2600 D200` ใน Ladder ด้วยเสมอ

---

## 5. การแก้ปัญหาที่พบบ่อย (Troubleshooting)

| อาการที่พบ | สาเหตุที่เป็นไปได้ | วิธีแก้ไข |
| :--- | :--- | :--- |
| กด **Test** ใน Communication Settings Utility แล้ว Error | ยังไม่ได้กด **Start Simulation** ใน GX Works3 หรือเลือกรุ่น CPU ไม่ตรง | เปิด GX Works3 → กด **Start Simulation** ให้ขึ้น **RUN** ก่อน และเช็คว่า Wizard เลือก `FX5UCPU` |
| `Initial_Gateways.exe` บอก `MX Component ยังไม่ติดตั้ง` | ติดตั้งคนละเวอร์ชันหรือยังไม่ได้สแกนใหม่ | กดปุ่ม **สแกน** และตรวจสอบว่ารัน `Initial_Gateways.exe` ด้วยสิทธิ์ **Administrator** |
| เว็บขึ้น `ยังไม่ได้เปิด Gateway .exe` | ยังไม่ได้เปิดแอป หรือเบราว์เซอร์บล็อก `127.0.0.1:18800` | เปิด `Initial_Gateways.exe` ค้างไว้ ระบบจะตรวจจับอัตโนมัติใน 1–2 วินาที |
| สั่ง `Y0 = ON` แล้วสายพานไม่วิ่ง | อยู่ในโหมด `DEMO MODE` หรือ `D200 = 0` | สลับเป็น **`PROGRAMMER MODE`** บนเว็บ 3D และตั้งค่า `D200` มากกว่า `0` (เช่น `2600`) |
