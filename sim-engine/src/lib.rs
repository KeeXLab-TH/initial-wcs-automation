use serde::Serialize;
use std::collections::VecDeque;
use wasm_bindgen::prelude::*;

// Exact CAD Conveyor Coordinates in SI meters (measured from Conveyor_Station.STEP -> GLB)
const MAG_X: f32 = -0.1858;
const BELT_EXIT_X: f32 = -0.352;
const BELT_LEFT_EXIT_X: f32 = -0.010;
const MAX_BELT_SPEED: f32 = 0.14; // 140 mm/s realistic benchtop Festo conveyor speed

// Exact 3 Through-Beam Optical Laser Sensors on the Conveyor (Festo 8032692 — 350.4 mm)
const SENSOR_B1_LEFT_X: f32 = -0.0449;  // C.I0: Workpiece at start/separator end
const SENSOR_B2_MID_X: f32 = -0.1752;   // C.I1: Workpiece at middle (Magazine discharge)
const SENSOR_B3_RIGHT_X: f32 = -0.3031; // C.I2: No workpiece at end (Active-Low NC!)

// Exact WorldSkills Nation 2027 Workpiece Dimensions (WS2027-WP-001 & WS2027-WP-002 Coin)
const CUP_RADIUS: f32 = 0.0200;         // Ø40.0 mm outer diameter
const CUP_INNER_RADIUS: f32 = 0.0180;   // Ø36.0 mm inner bore (2.0 mm wall)
const CUP_HEIGHT_MM: f32 = 25.0;        // 25.0 mm tall
const CUP_FLOOR_MM: f32 = 2.5;          // 2.5 mm bottom thickness (22.5 mm deep cavity)
const COIN_HEIGHT_MM: f32 = 7.0;        // Ø32.0 x 7.0 mm Coin inside cup -> 9.5 mm inner floor!

// Exact Festo SOEG-RTD-Q20 Overhead Analog Distance Sensor (20..80 mm -> 0..10 V, mounted 72.8 mm above belt)
const SENSOR_HEIGHT_X: f32 = -0.0605;
const SOEG_MOUNT_HEIGHT_MM: f32 = 72.8;
const SOEG_MIN_MM: f32 = 20.0;
const SOEG_MAX_MM: f32 = 80.0;
const MAG_CAPACITY: usize = 7;          // Festo 8032171 Stacking Magazine holds up to 7 workpieces

const PUSHER_SPEED: f32 = 1.45;
const MAG_PUSHER_SPEED: f32 = 1.25;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MachineState {
    Idle,
    Running,
    Manual,
    Stopped,
    Estop,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum AutoStep {
    FeedFromMag,
    MoveToHeightSensor,
    MeasureHeight,
    TransportToExit,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PartKind {
    Metal,
    RedPlastic,
    BlackPlastic,
}

impl PartKind {
    fn from_u8(v: u8) -> Self {
        match v {
            0 => PartKind::Metal,
            1 => PartKind::RedPlastic,
            _ => PartKind::BlackPlastic,
        }
    }

    fn label_th(&self) -> &'static str {
        match self {
            PartKind::Metal => "โลหะ (Metal)",
            PartKind::RedPlastic => "พลาสติกแดง (Red)",
            PartKind::BlackPlastic => "พลาสติกดำ (Black)",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PartPhase {
    Ejecting,
    OnBelt,
    BeingPushed,
    RejectChute,
    PassChute,
}

#[derive(Clone, Copy, Serialize)]
pub struct MagazineItem {
    pub kind: PartKind,
    pub has_coin: bool,
}

#[derive(Clone, Serialize)]
pub struct Workpiece {
    pub id: u32,
    pub kind: PartKind,
    pub has_coin: bool,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub phase: PartPhase,
    pub inspected: bool,
    pub flagged_reject: bool,
    pub age: f32,
}

#[derive(Clone, Serialize)]
pub struct SensorState {
    pub mag_empty: bool,
    pub conv_s1_left: bool,
    pub conv_s2_mid: bool,
    pub conv_s3_right: bool,
    pub inductive_metal: bool,
    pub sort_pusher_retracted: bool,
    pub sort_pusher_extended: bool,
    pub mag_pusher_retracted: bool,
    pub mag_pusher_extended: bool,
}

#[derive(Clone, Serialize)]
pub struct ActuatorState {
    pub conveyor_fwd: bool,
    pub conveyor_rev: bool,
    pub solenoid_mag_eject: bool,
    pub solenoid_sort_push: bool,
    pub light_red: bool,
    pub light_yellow: bool,
    pub light_green: bool,
}

#[derive(Clone, Serialize)]
pub struct EventLogItem {
    pub id: u32,
    pub time_sec: f32,
    pub level: String,
    pub message: String,
}

#[derive(Serialize)]
pub struct SimSnapshot {
    pub state: MachineState,
    pub is_auto: bool,
    pub estop_engaged: bool,
    pub speed_percent: f32,
    pub belt_speed_mms: f32,
    pub belt_offset: f32,
    pub motor_angle: f32,
    pub air_pressure_bar: f32,
    pub sorting_rule: u8,
    pub auto_feed: bool,
    pub magazine_stack: Vec<MagazineItem>,
    pub mag_capacity: usize,
    pub mag_pusher_pos: f32,  // 0.0..1.0
    pub mag_stack_drop: f32,  // 0.0..1.0 gravity drop animation offset
    pub sort_pusher_pos: f32, // 0.0..1.0
    pub workpieces: Vec<Workpiece>,
    pub sensors: SensorState,
    pub actuators: ActuatorState,
    pub analog_height_mm: f32,
    pub analog_distance_mm: f32,
    pub analog_voltage_v: f32,
    pub analog_aq0_v: f32,
    pub analog_raw_counts: u16,
    pub analog_forced_v: f32,
    pub forced_inputs: Vec<i8>,   // -1 = normal, 0 = forced OFF, 1 = forced ON
    pub forced_outputs: Vec<bool>, // [Y0 fwd, Y1 rev, Y2 mag_eject, Y3 rotary_gate]
    pub total_processed: u32,
    pub pass_count: u32,
    pub reject_count: u32,
    pub metal_count: u32,
    pub plastic_count: u32,
    pub uptime_sec: f32,
    pub run_time_sec: f32,
    pub throughput_ppm: f32,
    pub events: Vec<EventLogItem>,
}

#[wasm_bindgen]
pub struct AutomationSimulator {
    state: MachineState,
    is_auto: bool,
    estop_engaged: bool,
    speed_percent: f32,
    belt_offset: f32,
    motor_angle: f32,
    air_pressure_bar: f32,
    sorting_rule: u8, // 0 = Reject Plastic, 1 = Reject Metal, 2 = Reject Black Only
    auto_feed: bool,

    // Manual overrides & PLC Force I/O
    manual_jog_dir: i8,
    manual_sort_cmd: bool,
    forced_inputs: [i8; 7],    // X0..X6: -1 = normal, 0 = force OFF, 1 = force ON
    forced_outputs: [bool; 4], // Y0..Y3: [conveyor_fwd, conveyor_rev, mag_eject, rotary_gate]
    forced_analog_v: f32,      // < 0.0 = Auto/normal, 0.0..=10.0 = forced AI0 voltage

    // Magazine & cylinders (Festo 8032171 holds up to 7 workpieces)
    magazine_stack: VecDeque<MagazineItem>,
    mag_pusher_pos: f32,
    mag_stack_drop: f32,
    mag_eject_active: bool,
    mag_eject_holding: f32,
    mag_ejecting_part_id: Option<u32>,
    auto_feed_cooldown: f32,

    // Auto Sequence SFC state
    auto_step: AutoStep,
    measure_timer: f32,
    mag_empty_logged: bool,

    sort_pusher_pos: f32,
    sort_push_active: bool,
    sort_push_hold_timer: f32,

    // Workpieces
    next_part_id: u32,
    workpieces: Vec<Workpiece>,

    // Telemetry
    total_processed: u32,
    pass_count: u32,
    reject_count: u32,
    metal_count: u32,
    plastic_count: u32,
    uptime_sec: f32,
    run_time_sec: f32,

    // Deterministic PRNG (xorshift32)
    rng_state: u32,

    // Event log
    next_event_id: u32,
    events: VecDeque<EventLogItem>,
}

#[wasm_bindgen]
impl AutomationSimulator {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        let mut sim = Self {
            state: MachineState::Idle,
            is_auto: true,
            estop_engaged: false,
            speed_percent: 65.0,
            belt_offset: 0.0,
            motor_angle: 0.0,
            air_pressure_bar: 6.0,
            sorting_rule: 0,
            auto_feed: true,

            manual_jog_dir: 0,
            manual_sort_cmd: false,
            forced_inputs: [-1; 7],
            forced_outputs: [false; 4],
            forced_analog_v: -1.0,

            magazine_stack: VecDeque::new(),
            mag_pusher_pos: 0.0,
            mag_stack_drop: 0.0,
            mag_eject_active: false,
            mag_eject_holding: 0.0,
            mag_ejecting_part_id: None,
            auto_feed_cooldown: 0.25,

            auto_step: AutoStep::FeedFromMag,
            measure_timer: 0.0,
            mag_empty_logged: false,

            sort_pusher_pos: 0.0,
            sort_push_active: false,
            sort_push_hold_timer: 0.0,

            next_part_id: 1,
            workpieces: Vec::new(),

            total_processed: 0,
            pass_count: 0,
            reject_count: 0,
            metal_count: 0,
            plastic_count: 0,
            uptime_sec: 0.0,
            run_time_sec: 0.0,

            rng_state: 0x1A2B_3C4D,

            next_event_id: 1,
            events: VecDeque::with_capacity(32),
        };
        sim.refill_magazine_internal(false);
        sim.push_event("info", "ระบบพร้อมทำงาน (Conveyor Sorting Station Ready)");
        sim
    }

    fn next_rand(&mut self) -> u32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        x
    }

    fn random_part_kind(&mut self) -> PartKind {
        match self.next_rand() % 3 {
            0 => PartKind::Metal,
            1 => PartKind::RedPlastic,
            _ => PartKind::BlackPlastic,
        }
    }

    fn push_event(&mut self, level: &str, msg: &str) {
        let id = self.next_event_id;
        self.next_event_id += 1;
        if self.events.len() >= 25 {
            self.events.pop_back();
        }
        self.events.push_front(EventLogItem {
            id,
            time_sec: self.uptime_sec,
            level: level.to_string(),
            message: msg.to_string(),
        });
    }

    fn refill_magazine_internal(&mut self, log: bool) {
        // Festo 8032171 Stacking Magazine: up to 7 workpieces (mix of cups WITH Ø32x7 Coin and Empty cups!)
        let pattern = [
            MagazineItem { kind: PartKind::RedPlastic, has_coin: true },
            MagazineItem { kind: PartKind::BlackPlastic, has_coin: false },
            MagazineItem { kind: PartKind::Metal, has_coin: true },
            MagazineItem { kind: PartKind::RedPlastic, has_coin: false },
            MagazineItem { kind: PartKind::BlackPlastic, has_coin: true },
            MagazineItem { kind: PartKind::Metal, has_coin: false },
            MagazineItem { kind: PartKind::RedPlastic, has_coin: true },
        ];
        let mut idx = self.magazine_stack.len();
        while self.magazine_stack.len() < MAG_CAPACITY {
            self.magazine_stack.push_back(pattern[idx % pattern.len()]);
            idx += 1;
        }
        self.mag_empty_logged = false;
        if log {
            self.push_event("info", "เติมชิ้นงานใน Magazine เรียบร้อยแล้ว (7 ชิ้น — คละถ้วยมีเหรียญ/ถ้วยเปล่า)");
        }
    }

    pub fn cmd_start(&mut self) {
        if self.estop_engaged {
            self.push_event("error", "ไม่สามารถเริ่มทำงานได้: กรุณาปลด Emergency Stop และกด Reset");
            return;
        }
        if !self.is_auto {
            self.is_auto = true;
        }
        self.manual_jog_dir = 0;
        self.manual_sort_cmd = false;
        self.forced_inputs = [-1; 7];
        self.forced_outputs = [false; 4];
        self.forced_analog_v = -1.0;
        self.state = MachineState::Running;
        self.push_event("success", "เริ่มการทำงานอัตโนมัติ (AUTO START)");
    }

    pub fn cmd_stop(&mut self) {
        if self.estop_engaged {
            return;
        }
        self.manual_jog_dir = 0;
        self.manual_sort_cmd = false;
        self.forced_outputs = [false; 4];
        self.state = MachineState::Stopped;
        self.push_event("warn", "หยุดการทำงานปกติ (CYCLE STOP)");
    }

    pub fn cmd_reset(&mut self) {
        if self.estop_engaged {
            self.push_event("warn", "กรุณาหมุนปลดปุ่ม E-Stop ก่อนกด Reset");
            return;
        }
        self.manual_jog_dir = 0;
        self.manual_sort_cmd = false;
        self.forced_inputs = [-1; 7];
        self.forced_outputs = [false; 4];
        self.forced_analog_v = -1.0;
        self.mag_eject_active = false;
        self.mag_ejecting_part_id = None;
        self.mag_stack_drop = 0.0;
        self.auto_step = AutoStep::FeedFromMag;
        self.measure_timer = 0.0;
        self.mag_empty_logged = false;
        self.sort_push_active = false;
        self.sort_push_hold_timer = 0.0;
        self.total_processed = 0;
        self.pass_count = 0;
        self.reject_count = 0;
        self.metal_count = 0;
        self.plastic_count = 0;
        self.run_time_sec = 0.0;
        self.workpieces.clear();
        self.magazine_stack.clear();
        self.refill_magazine_internal(false);
        self.state = if self.is_auto {
            MachineState::Idle
        } else {
            MachineState::Manual
        };
        self.push_event("info", "รีเซ็ตระบบและตัวนับทั้งหมดเรียบร้อย (SYSTEM RESET)");
    }

    pub fn cmd_estop(&mut self, engaged: bool) {
        self.estop_engaged = engaged;
        if engaged {
            self.state = MachineState::Estop;
            self.manual_jog_dir = 0;
            self.manual_sort_cmd = false;
            self.forced_outputs = [false; 4];
            self.mag_eject_active = false;
            self.sort_push_active = false;
            self.push_event("error", "EMERGENCY STOP ทำงาน! ตัดไฟมอเตอร์และลมนิวเมติกส์");
        } else {
            self.state = MachineState::Stopped;
            self.push_event("warn", "ปลดปุ่ม Emergency Stop แล้ว — พร้อมกด Start หรือ Reset");
        }
    }

    pub fn set_mode(&mut self, is_auto: bool) {
        if self.estop_engaged {
            return;
        }
        self.is_auto = is_auto;
        self.manual_jog_dir = 0;
        self.manual_sort_cmd = false;
        if is_auto {
            self.forced_inputs = [-1; 7];
            self.forced_outputs = [false; 4];
            self.forced_analog_v = -1.0;
            self.state = MachineState::Idle;
            self.push_event("info", "เปลี่ยนโหมดเป็น AUTO MODE (ปลด Force I/O อัตโนมัติ)");
        } else {
            self.state = MachineState::Manual;
            self.push_event("info", "เปลี่ยนโหมดเป็น MANUAL MODE (พร้อมใช้งาน Force I/O)");
        }
    }

    pub fn set_speed_percent(&mut self, pct: f32) {
        self.speed_percent = pct.clamp(0.0, 100.0);
    }

    pub fn set_sorting_rule(&mut self, rule: u8) {
        self.sorting_rule = rule.min(2);
        let desc = match self.sorting_rule {
            0 => "ตรวจเหรียญด้วย SOEG-RTD-Q20 (Pass มีเหรียญ / Reject ถ้วยเปล่า)",
            1 => "คัดแยกชิ้นงานอโลหะ (Reject Plastic)",
            _ => "คัดแยกชิ้นงานสีดำเท่านั้น (Reject Black)",
        };
        self.push_event("info", &format!("เปลี่ยนเงื่อนไขการคัดแยก: {}", desc));
    }

    pub fn set_auto_feed(&mut self, enabled: bool) {
        self.auto_feed = enabled;
    }

    pub fn refill_magazine(&mut self) {
        self.refill_magazine_internal(true);
    }

    pub fn clear_workpieces(&mut self) {
        self.workpieces.clear();
        self.push_event("info", "เคลียร์ชิ้นงานบนสายพานทั้งหมด");
    }

    pub fn manual_feed_part(&mut self, kind_code: u8) {
        self.manual_feed_part_with_coin(kind_code, (kind_code % 2) == 0);
    }

    pub fn manual_feed_part_with_coin(&mut self, kind_code: u8, has_coin: bool) {
        if self.estop_engaged {
            self.push_event("error", "ไม่สามารถป้อนชิ้นงานได้ขณะ E-Stop");
            return;
        }
        let kind = if kind_code >= 3 {
            self.random_part_kind()
        } else {
            PartKind::from_u8(kind_code)
        };
        if !self.is_entry_clear() {
            self.push_event("warn", "บริเวณจุดป้อนชิ้นงานไม่ว่าง กรุณารอสักครู่");
            return;
        }
        self.magazine_stack.push_front(MagazineItem { kind, has_coin });
        while self.magazine_stack.len() > MAG_CAPACITY {
            self.magazine_stack.pop_back();
        }
        self.start_mag_eject();
        let coin_txt = if has_coin { " + เหรียญ Coin" } else { " (ถ้วยเปล่า)" };
        self.push_event("info", &format!("ป้อนชิ้นงานเข้าสายพาน: {}{}", kind.label_th(), coin_txt));
    }

    fn start_mag_eject(&mut self) {
        if let Some(item) = self.magazine_stack.pop_front() {
            let id = self.next_part_id;
            self.next_part_id += 1;
            self.workpieces.push(Workpiece {
                id,
                kind: item.kind,
                has_coin: item.has_coin,
                x: MAG_X,
                y: 0.0,
                z: 0.0,
                phase: PartPhase::Ejecting,
                inspected: false,
                flagged_reject: false,
                age: 0.0,
            });
            self.mag_ejecting_part_id = Some(id);
            self.mag_eject_active = true;
            self.mag_eject_holding = 0.14;
            self.mag_stack_drop = 1.0;
        }
    }

    pub fn manual_jog_belt(&mut self, dir: i8) {
        if self.estop_engaged || self.is_auto {
            return;
        }
        self.manual_jog_dir = dir.clamp(-1, 1);
    }

    pub fn manual_sort_pusher(&mut self, extend: bool) {
        if self.estop_engaged || self.is_auto {
            return;
        }
        self.manual_sort_cmd = extend;
    }

    pub fn force_output(&mut self, idx: u8, active: bool) {
        if self.estop_engaged || self.is_auto {
            return;
        }
        let i = idx as usize;
        if i >= self.forced_outputs.len() {
            return;
        }
        let was_active = self.forced_outputs[i];
        if was_active == active {
            return;
        }
        self.forced_outputs[i] = active;
        // Safety interlock between Conveyor Forward (C.Q0) and Reverse (C.Q1)
        if i == 0 && active {
            self.forced_outputs[1] = false;
        } else if i == 1 && active {
            self.forced_outputs[0] = false;
        }
        // M.Q0 / Y3 (Magazine Ejector Solenoid):
        // - Rising edge (OFF -> ON) while retracted: pop bottom cup from magazine & push onto belt!
        // - Falling edge (ON -> OFF): release solenoid immediately so cylinder retracts & next cup drops!
        if i == 2 {
            if active {
                if self.mag_pusher_pos < 0.35
                    && self.mag_ejecting_part_id.is_none()
                    && self.is_entry_clear()
                    && !self.magazine_stack.is_empty()
                {
                    self.start_mag_eject();
                }
            } else {
                self.mag_eject_active = false;
            }
        }
        let tag = match i {
            0 => "C.Q0 Conveyor Forward",
            1 => "C.Q1 Conveyor Reverse",
            2 => "M.Q0 Magazine Ejector",
            _ => "C.Q2 Rotary Separator",
        };
        self.push_event(
            "info",
            &format!("FORCE {} → {}", tag, if active { "ON" } else { "OFF" }),
        );
    }

    pub fn force_input(&mut self, idx: u8, mode: i8) {
        if self.is_auto {
            return;
        }
        let i = idx as usize;
        if i >= self.forced_inputs.len() {
            return;
        }
        self.forced_inputs[i] = mode.clamp(-1, 1);
        let state_str = match self.forced_inputs[i] {
            1 => "FORCE ON (1)",
            0 => "FORCE OFF (0)",
            _ => "AUTO",
        };
        self.push_event("info", &format!("FORCE X{} → {}", i, state_str));
    }

    pub fn force_analog_input(&mut self, voltage: f32) {
        if self.is_auto {
            return;
        }
        if voltage < 0.0 {
            self.forced_analog_v = -1.0;
            self.push_event("info", "ปลด Force AI0 (Laser Height Sensor → AUTO)");
        } else {
            self.forced_analog_v = voltage.clamp(0.0, 10.0);
        }
    }

    pub fn clear_all_forces(&mut self) {
        self.forced_inputs = [-1; 7];
        self.forced_outputs = [false; 4];
        self.forced_analog_v = -1.0;
        self.manual_jog_dir = 0;
        self.push_event("info", "ปลด Force I/O ทั้งหมดแล้ว");
    }

    fn is_entry_clear(&self) -> bool {
        !self.workpieces.iter().any(|p| {
            p.phase == PartPhase::Ejecting
                || (p.phase == PartPhase::OnBelt && (p.x - MAG_X).abs() < 0.068)
        })
    }

    pub fn step(&mut self, raw_dt: f32) {
        let dt = raw_dt.clamp(0.0, 0.05);
        self.uptime_sec += dt;

        // 1. Air supply pressure simulation (Valve & Regulator module)
        let target_pressure = if self.estop_engaged { 0.0 } else { 6.0 };
        let diff = target_pressure - self.air_pressure_bar;
        self.air_pressure_bar += diff * (dt * 6.0).min(1.0);

        // 2. Auto Sequence State Machine (SFC):
        //    Step 1 (FeedFromMag): Eject 1 cup from Magazine onto belt
        //    Step 2 (MoveToHeightSensor): Separator stays OFF (open); run belt Leftward (+X, Y1) until Sensor B1 (X0) detects cup under Height Sensor!
        //    Step 3 (MeasureHeight): Triggered by B1 -> stop belt, hold ~1.15s while AI0 (0-10V) measures height & logs result
        //    Step 4 (TransportToExit): Run belt Rightward (-X, Y0) to the other end until cup exits!
        let mut auto_belt_dir: f32 = 0.0; // +1.0 = -X (Right/Exit), -1.0 = +X (Left/Sensor)
        let auto_gate_close = false;      // Separator stays OPEN in Auto measurement cycle (B1 sensor stops the belt)

        if self.state == MachineState::Running && !self.estop_engaged {
            self.run_time_sec += dt;

            match self.auto_step {
                AutoStep::FeedFromMag => {
                    if self.workpieces.iter().any(|p| p.phase == PartPhase::OnBelt) {
                        self.auto_step = AutoStep::MoveToHeightSensor;
                    } else if self.auto_feed
                        && !self.mag_eject_active
                        && self.mag_pusher_pos <= 0.02
                        && self.workpieces.is_empty()
                    {
                        if self.magazine_stack.is_empty() {
                            if !self.mag_empty_logged {
                                self.mag_empty_logged = true;
                                self.push_event(
                                    "warn",
                                    "ชิ้นงานใน Magazine หมดแล้ว! กรุณากดปุ่ม 'เติม Magazine' เพื่อทำงานต่อ",
                                );
                            }
                        } else {
                            self.mag_empty_logged = false;
                            self.auto_feed_cooldown -= dt;
                            if self.auto_feed_cooldown <= 0.0 {
                                self.start_mag_eject();
                                self.auto_feed_cooldown = 0.35;
                            }
                        }
                    }
                }
                AutoStep::MoveToHeightSensor => {
                    // Wait until magazine pusher has cleared before running belt leftward (+X)
                    if self.mag_pusher_pos < 0.25 {
                        auto_belt_dir = -1.0; // Move in +X toward Sensor B1 & Analog Height Sensor
                    }
                    if let Some(wp) = self.workpieces.iter().find(|p| p.phase == PartPhase::OnBelt) {
                        // Stop immediately when Sensor B1 (C.I0 at -0.0449) detects the workpiece!
                        if (wp.x - SENSOR_B1_LEFT_X).abs() <= CUP_RADIUS {
                            self.auto_step = AutoStep::MeasureHeight;
                            self.measure_timer = 1.15;
                            // Inside Ø36mm bore under SOEG-RTD-Q20: Floor = 2.5mm (70.3mm -> 8.38V), With Coin = 9.5mm (63.3mm -> 7.22V)
                            let inner_h = if wp.has_coin {
                                CUP_FLOOR_MM + COIN_HEIGHT_MM
                            } else {
                                CUP_FLOOR_MM
                            };
                            let dist_mm = SOEG_MOUNT_HEIGHT_MM - inner_h;
                            let v_out = ((dist_mm - SOEG_MIN_MM) / (SOEG_MAX_MM - SOEG_MIN_MM) * 10.0)
                                .clamp(0.0, 10.0);
                            let coin_status = if wp.has_coin { "พบเหรียญ Coin" } else { "ถ้วยเปล่า" };
                            self.push_event(
                                "info",
                                &format!(
                                    "C.I0 หยุดชิ้นงาน #{} — SOEG-RTD-Q20: {:.1} mm ({:.2} V) → {}",
                                    wp.id, dist_mm, v_out, coin_status
                                ),
                            );
                        }
                    } else {
                        self.auto_step = AutoStep::FeedFromMag;
                    }
                }
                AutoStep::MeasureHeight => {
                    auto_belt_dir = 0.0; // Stopped by B1 sensor while AI0 measures height
                    self.measure_timer -= dt;
                    if self.measure_timer <= 0.0 {
                        if let Some(wp) = self.workpieces.iter_mut().find(|p| p.phase == PartPhase::OnBelt) {
                            wp.inspected = true;
                            let reject = match self.sorting_rule {
                                0 => !wp.has_coin,                   // Pass with Coin, Reject empty cup
                                1 => wp.kind != PartKind::Metal,     // Reject Plastic
                                _ => wp.kind == PartKind::BlackPlastic,
                            };
                            wp.flagged_reject = reject;
                            let verdict = if reject { "คัดแยก (REJECT)" } else { "ผ่าน (PASS)" };
                            let id = wp.id;
                            let kind_label = wp.kind.label_th();
                            self.push_event(
                                if reject { "warn" } else { "success" },
                                &format!("วัดเสร็จสิ้น #{} [{}] → {} | ลำเลียงไปอีกฝั่ง", id, kind_label, verdict),
                            );
                        }
                        self.auto_step = AutoStep::TransportToExit;
                    }
                }
                AutoStep::TransportToExit => {
                    auto_belt_dir = 1.0; // Run conveyor rightward (-X) to the other end
                    if self.workpieces.is_empty() {
                        self.auto_step = AutoStep::FeedFromMag;
                        self.auto_feed_cooldown = 0.35;
                    }
                }
            }
        }

        // Determine final conveyor velocity
        let mut belt_dir: f32 = 0.0;
        if !self.estop_engaged {
            match self.state {
                MachineState::Running => {
                    belt_dir = auto_belt_dir;
                }
                MachineState::Manual => {
                    if self.manual_jog_dir != 0 {
                        belt_dir = self.manual_jog_dir as f32;
                    } else if self.forced_outputs[0] {
                        belt_dir = 1.0;
                    } else if self.forced_outputs[1] {
                        belt_dir = -1.0;
                    }
                }
                _ => {}
            }
        }
        let belt_vel = belt_dir * (self.speed_percent / 100.0) * MAX_BELT_SPEED;
        self.belt_offset = (self.belt_offset + belt_vel * dt).rem_euclid(1.0);
        self.motor_angle = (self.motor_angle + belt_vel * dt * 28.0) % std::f32::consts::TAU;

        // 4. Magazine Ejector Cylinder Kinematics (M.Q0 / Y3 — smooth real-time push onto belt + gravity drop)
        let force_mag_extend = self.state == MachineState::Manual && self.forced_outputs[2];
        if !self.estop_engaged && self.air_pressure_bar > 2.5 {
            if self.mag_eject_active || force_mag_extend {
                self.mag_pusher_pos = (self.mag_pusher_pos + MAG_PUSHER_SPEED * dt * 1.9).min(1.0);
                // Move the ejecting cup smoothly with the CAD ejector slider
                if let Some(eid) = self.mag_ejecting_part_id {
                    if let Some(wp) = self.workpieces.iter_mut().find(|w| w.id == eid) {
                        wp.z = self.mag_pusher_pos;
                    }
                }
                if self.mag_pusher_pos >= 0.99 {
                    if force_mag_extend {
                        // Release cup onto belt once fully extended; hold cylinder extended while M.Q0/Y3 stays ON
                        if let Some(eid) = self.mag_ejecting_part_id.take() {
                            if let Some(wp) = self.workpieces.iter_mut().find(|w| w.id == eid) {
                                wp.phase = PartPhase::OnBelt;
                                wp.x = MAG_X;
                                wp.z = 0.0;
                            }
                        }
                        self.mag_eject_active = false;
                    } else {
                        self.mag_eject_holding -= dt;
                        if self.mag_eject_holding <= 0.0 {
                            if let Some(eid) = self.mag_ejecting_part_id.take() {
                                if let Some(wp) = self.workpieces.iter_mut().find(|w| w.id == eid) {
                                    wp.phase = PartPhase::OnBelt;
                                    wp.x = MAG_X;
                                    wp.z = 0.0;
                                }
                            }
                            self.mag_eject_active = false;
                        }
                    }
                }
            } else {
                // Retract cylinder cleanly when M.Q0 / Y3 is OFF
                if let Some(eid) = self.mag_ejecting_part_id.take() {
                    if let Some(wp) = self.workpieces.iter_mut().find(|w| w.id == eid) {
                        wp.phase = PartPhase::OnBelt;
                        wp.x = MAG_X;
                        wp.z = 0.0;
                    }
                }
                self.mag_pusher_pos = (self.mag_pusher_pos - MAG_PUSHER_SPEED * dt * 2.1).max(0.0);
                if self.mag_pusher_pos < 0.35 && self.mag_stack_drop > 0.0 {
                    self.mag_stack_drop = (self.mag_stack_drop - dt * 5.2).max(0.0);
                }
            }
        }

        // 6. Rotary Sorting Gate / Separator Kinematics (Y3)
        let want_sort_extend = if self.estop_engaged {
            false
        } else if self.is_auto {
            auto_gate_close
        } else {
            self.manual_sort_cmd || self.forced_outputs[3]
        };

        if !self.estop_engaged && self.air_pressure_bar > 2.5 {
            if want_sort_extend {
                self.sort_pusher_pos = (self.sort_pusher_pos + PUSHER_SPEED * dt * 3.8).min(1.0);
            } else {
                self.sort_pusher_pos = (self.sort_pusher_pos - PUSHER_SPEED * dt * 3.8).max(0.0);
            }
        }

        // 7. Update Workpiece Physics (Real CAD SI meters: Forward = -X toward Valve/FRL exit)
        let mut completed_pass: Vec<PartKind> = Vec::new();
        let mut completed_reject: Vec<PartKind> = Vec::new();

        for p in &mut self.workpieces {
            p.age += dt;
            match p.phase {
                PartPhase::Ejecting => {
                    // Position driven directly by Magazine Ejector cylinder above
                }
                PartPhase::OnBelt => {
                    // Forward belt_vel moves toward -X (exit end), Reverse moves toward +X (separator end)
                    let prev_x = p.x;
                    p.x -= belt_vel * dt;

                    // Realistic Stacking Magazine Ejector Pusher collision (exact CAD slider X span: [-0.208, -0.130]):
                    // While the ejector pusher/guide arm is extended across the belt (mag_pusher_pos > 0.25),
                    // workpieces CANNOT clip through the guide arm (-0.130) or pusher edge (-0.208) and must wait to retract!
                    const MAG_LEFT_STOP_X: f32 = -0.106;  // -0.130 (guide arm) + 0.020 (cup radius) + 0.004 clearance
                    const MAG_RIGHT_STOP_X: f32 = -0.232; // -0.208 (pusher edge) - 0.020 (cup radius) - 0.004 clearance
                    if self.mag_pusher_pos > 0.25 {
                        if prev_x >= MAG_LEFT_STOP_X - 0.004 && p.x < MAG_LEFT_STOP_X {
                            p.x = MAG_LEFT_STOP_X;
                        } else if prev_x <= MAG_RIGHT_STOP_X + 0.004 && p.x > MAG_RIGHT_STOP_X {
                            p.x = MAG_RIGHT_STOP_X;
                        } else if prev_x < MAG_LEFT_STOP_X - 0.004 && prev_x > MAG_RIGHT_STOP_X + 0.004 {
                            // Cup currently inside magazine discharge slot waits until pusher rod retracts
                            p.x = prev_x;
                        }
                    }

                    // Realistic Festo Rotary Separator contact physics (ZERO dead zone, never clips into cup!):
                    // - Resting wing (gate_pos = 0.0): stops cup cleanly at X = -0.060 (dead-center under Distance Sensor!)
                    // - Rotated wing (gate_pos = 1.0): sweeps cup in front cleanly to X = -0.022;
                    //   blocks any cup behind the wing at X = -0.092 (completely clear of the triangular wing tip!)
                    const SEP_REST_X: f32 = -0.060;
                    const SEP_SWEPT_X: f32 = -0.022;
                    const SEP_BACK_BLOCK_X: f32 = -0.092;
                    const SEP_SPLIT_X: f32 = -0.066;

                    if self.sort_pusher_pos < 0.15 {
                        if p.x > SEP_REST_X {
                            p.x = SEP_REST_X;
                        }
                    } else if self.sort_pusher_pos > 0.85 {
                        if p.x > SEP_SWEPT_X {
                            p.x = SEP_SWEPT_X;
                        } else if p.x > SEP_BACK_BLOCK_X && p.x < SEP_SWEPT_X {
                            // Zero dead zone: push any cup out of the rotated butterfly wing's swept volume
                            if prev_x <= SEP_BACK_BLOCK_X + 0.005 || p.x < SEP_SPLIT_X {
                                p.x = SEP_BACK_BLOCK_X;
                            } else {
                                p.x = SEP_SWEPT_X;
                            }
                        }
                    } else {
                        let t = ((self.sort_pusher_pos - 0.15) / 0.70).clamp(0.0, 1.0);
                        let front_x = SEP_REST_X + t * (SEP_SWEPT_X - SEP_REST_X);
                        let back_x = SEP_REST_X + t * (SEP_BACK_BLOCK_X - SEP_REST_X);
                        if p.x >= SEP_SPLIT_X {
                            p.x = front_x;
                        } else if p.x > back_x {
                            p.x = back_x;
                        }
                    }

                    if p.x <= BELT_EXIT_X {
                        p.phase = PartPhase::PassChute;
                    }
                }
                PartPhase::BeingPushed | PartPhase::RejectChute => {
                    // Slide off left (+X) end of conveyor & drop cleanly
                    p.x += 0.16 * dt;
                    p.y -= 0.24 * dt;
                }
                PartPhase::PassChute => {
                    p.x -= 0.18 * dt;
                    p.y -= 0.22 * dt;
                }
            }
        }

        // Remove workpieces that have exited either end of the conveyor & update counters
        self.workpieces.retain(|p| {
            if p.phase == PartPhase::PassChute && p.x < BELT_EXIT_X - 0.055 {
                if p.flagged_reject {
                    completed_reject.push(p.kind);
                } else {
                    completed_pass.push(p.kind);
                }
                false
            } else if p.phase == PartPhase::RejectChute && p.x > BELT_LEFT_EXIT_X + 0.055 {
                completed_reject.push(p.kind);
                false
            } else {
                true
            }
        });

        for kind in completed_pass {
            self.total_processed += 1;
            self.pass_count += 1;
            if kind == PartKind::Metal {
                self.metal_count += 1;
            } else {
                self.plastic_count += 1;
            }
        }
        for kind in completed_reject {
            self.total_processed += 1;
            self.reject_count += 1;
            if kind == PartKind::Metal {
                self.metal_count += 1;
            } else {
                self.plastic_count += 1;
            }
        }
    }

    fn compute_sensors(&self) -> SensorState {
        let mut conv_s1_left = false;
        let mut conv_s2_mid = false;
        let mut conv_s3_right = false;
        let mut inductive_metal = false;

        for p in &self.workpieces {
            if p.phase == PartPhase::OnBelt || (p.phase == PartPhase::Ejecting && p.z > 0.72) {
                if (p.x - SENSOR_B1_LEFT_X).abs() <= CUP_RADIUS {
                    conv_s1_left = true;
                }
                if (p.x - SENSOR_B2_MID_X).abs() <= CUP_RADIUS {
                    conv_s2_mid = true;
                    if p.kind == PartKind::Metal {
                        inductive_metal = true;
                    }
                }
                if (p.x - SENSOR_B3_RIGHT_X).abs() <= CUP_RADIUS {
                    conv_s3_right = true;
                }
            }
        }

        let apply_force = |idx: usize, physical: bool| -> bool {
            if !self.is_auto {
                match self.forced_inputs[idx] {
                    1 => true,
                    0 => false,
                    _ => physical,
                }
            } else {
                physical
            }
        };

        SensorState {
            conv_s1_left: apply_force(0, conv_s1_left),
            conv_s2_mid: apply_force(1, conv_s2_mid),
            conv_s3_right: apply_force(2, conv_s3_right),
            inductive_metal: apply_force(3, inductive_metal),
            mag_pusher_retracted: apply_force(4, self.mag_pusher_pos <= 0.05),
            mag_pusher_extended: apply_force(5, self.mag_pusher_pos >= 0.95),
            mag_empty: apply_force(6, self.magazine_stack.is_empty()),
            sort_pusher_retracted: self.sort_pusher_pos <= 0.05,
            sort_pusher_extended: self.sort_pusher_pos >= 0.95,
        }
    }

    fn compute_actuators(&self) -> ActuatorState {
        let conveyor_fwd = !self.estop_engaged
            && ((self.state == MachineState::Running
                && self.auto_step == AutoStep::TransportToExit
                && self.sort_pusher_pos < 0.4)
                || (self.state == MachineState::Manual
                    && (self.manual_jog_dir > 0 || self.forced_outputs[0])));
        let conveyor_rev = !self.estop_engaged
            && ((self.state == MachineState::Running
                && self.auto_step == AutoStep::MoveToHeightSensor
                && self.mag_pusher_pos < 0.25)
                || (self.state == MachineState::Manual
                    && (self.manual_jog_dir < 0 || self.forced_outputs[1])));

        let blink = ((self.uptime_sec * 3.0) as u32) % 2 == 0;
        let (light_red, light_yellow, light_green) = match self.state {
            MachineState::Estop => (blink, false, false),
            MachineState::Running => (false, false, true),
            MachineState::Manual => (false, blink, true),
            MachineState::Stopped => (false, true, false),
            MachineState::Idle => (false, true, false),
        };

        ActuatorState {
            conveyor_fwd,
            conveyor_rev,
            solenoid_mag_eject: !self.estop_engaged
                && (self.mag_eject_active
                    || (self.state == MachineState::Manual && self.forced_outputs[2])),
            solenoid_sort_push: !self.estop_engaged
                && if self.is_auto {
                    self.sort_push_active || self.sort_pusher_pos > 0.1
                } else {
                    self.manual_sort_cmd || self.forced_outputs[3]
                },
            light_red,
            light_yellow,
            light_green,
        }
    }

    pub fn get_snapshot_json(&self) -> String {
        let actuators = self.compute_actuators();
        let belt_speed_mms = if actuators.conveyor_fwd {
            (self.speed_percent / 100.0) * MAX_BELT_SPEED * 1000.0
        } else if actuators.conveyor_rev {
            -(self.speed_percent / 100.0) * MAX_BELT_SPEED * 1000.0
        } else {
            0.0
        };

        let throughput_ppm = if self.run_time_sec > 2.0 {
            (self.total_processed as f32 / self.run_time_sec) * 60.0
        } else {
            0.0
        };

        // Compute Festo SOEG-RTD-Q20 Overhead Analog Distance Sensor (20..80 mm -> 0..10 V, mounted 72.8 mm above belt)
        let mut physical_height_mm: f32 = 0.0;
        for p in &self.workpieces {
            if p.phase == PartPhase::OnBelt {
                let dx = (p.x - SENSOR_HEIGHT_X).abs();
                if dx <= CUP_RADIUS {
                    // Exact WS2027-WP-001 (Ø40 / Ø36 x 25 mm, floor 2.5 mm) + WS2027-WP-002 Coin (Ø32 x 7.0 mm)
                    let h = if dx <= CUP_INNER_RADIUS {
                        if p.has_coin {
                            CUP_FLOOR_MM + COIN_HEIGHT_MM // 9.5 mm -> dist 63.3 mm -> 7.22 V
                        } else {
                            CUP_FLOOR_MM // 2.5 mm -> dist 70.3 mm -> 8.38 V
                        }
                    } else {
                        CUP_HEIGHT_MM // 25.0 mm rim -> dist 47.8 mm -> 4.63 V
                    };
                    if h > physical_height_mm {
                        physical_height_mm = h;
                    }
                }
            }
        }

        let (analog_distance_mm, analog_height_mm, analog_voltage_v) =
            if !self.is_auto && self.forced_analog_v >= 0.0 {
                let v = self.forced_analog_v;
                let d = SOEG_MIN_MM + (v / 10.0) * (SOEG_MAX_MM - SOEG_MIN_MM);
                let h = (SOEG_MOUNT_HEIGHT_MM - d).max(0.0);
                (d, h, v)
            } else {
                let d = (SOEG_MOUNT_HEIGHT_MM - physical_height_mm).max(0.0);
                let v = (((d - SOEG_MIN_MM) / (SOEG_MAX_MM - SOEG_MIN_MM)) * 10.0).clamp(0.0, 10.0);
                (d, physical_height_mm, v)
            };
        let analog_raw_counts = ((analog_voltage_v / 10.0) * 27648.0).round() as u16;
        let analog_aq0_v = (self.speed_percent / 100.0) * 10.0;

        let snapshot = SimSnapshot {
            state: self.state,
            is_auto: self.is_auto,
            estop_engaged: self.estop_engaged,
            speed_percent: self.speed_percent,
            belt_speed_mms,
            belt_offset: self.belt_offset,
            motor_angle: self.motor_angle,
            air_pressure_bar: self.air_pressure_bar,
            sorting_rule: self.sorting_rule,
            auto_feed: self.auto_feed,
            magazine_stack: self.magazine_stack.iter().copied().collect(),
            mag_capacity: MAG_CAPACITY,
            mag_pusher_pos: self.mag_pusher_pos,
            mag_stack_drop: self.mag_stack_drop,
            sort_pusher_pos: self.sort_pusher_pos,
            workpieces: self.workpieces.clone(),
            sensors: self.compute_sensors(),
            actuators,
            analog_height_mm,
            analog_distance_mm,
            analog_voltage_v,
            analog_aq0_v,
            analog_raw_counts,
            analog_forced_v: self.forced_analog_v,
            forced_inputs: self.forced_inputs.to_vec(),
            forced_outputs: self.forced_outputs.to_vec(),
            total_processed: self.total_processed,
            pass_count: self.pass_count,
            reject_count: self.reject_count,
            metal_count: self.metal_count,
            plastic_count: self.plastic_count,
            uptime_sec: self.uptime_sec,
            run_time_sec: self.run_time_sec,
            throughput_ppm,
            events: self.events.iter().cloned().collect(),
        };

        serde_json::to_string(&snapshot).unwrap_or_else(|_| "{}".to_string())
    }
}
