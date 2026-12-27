/* tslint:disable */
/* eslint-disable */

export class AutomationSimulator {
    free(): void;
    [Symbol.dispose](): void;
    clear_all_forces(): void;
    clear_workpieces(): void;
    cmd_estop(engaged: boolean): void;
    cmd_reset(): void;
    cmd_start(): void;
    cmd_stop(): void;
    force_analog_input(voltage: number): void;
    force_input(idx: number, mode: number): void;
    force_output(idx: number, active: boolean): void;
    get_snapshot_json(): string;
    manual_feed_part(kind_code: number): void;
    manual_feed_part_with_coin(kind_code: number, has_coin: boolean): void;
    manual_jog_belt(dir: number): void;
    manual_sort_pusher(extend: boolean): void;
    constructor();
    refill_magazine(): void;
    set_auto_feed(enabled: boolean): void;
    set_mode(is_auto: boolean): void;
    set_sorting_rule(rule: number): void;
    set_speed_percent(pct: number): void;
    step(raw_dt: number): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_automationsimulator_free: (a: number, b: number) => void;
    readonly automationsimulator_clear_all_forces: (a: number) => void;
    readonly automationsimulator_clear_workpieces: (a: number) => void;
    readonly automationsimulator_cmd_estop: (a: number, b: number) => void;
    readonly automationsimulator_cmd_reset: (a: number) => void;
    readonly automationsimulator_cmd_start: (a: number) => void;
    readonly automationsimulator_cmd_stop: (a: number) => void;
    readonly automationsimulator_force_analog_input: (a: number, b: number) => void;
    readonly automationsimulator_force_input: (a: number, b: number, c: number) => void;
    readonly automationsimulator_force_output: (a: number, b: number, c: number) => void;
    readonly automationsimulator_get_snapshot_json: (a: number) => [number, number];
    readonly automationsimulator_manual_feed_part: (a: number, b: number) => void;
    readonly automationsimulator_manual_feed_part_with_coin: (a: number, b: number, c: number) => void;
    readonly automationsimulator_manual_jog_belt: (a: number, b: number) => void;
    readonly automationsimulator_manual_sort_pusher: (a: number, b: number) => void;
    readonly automationsimulator_new: () => number;
    readonly automationsimulator_refill_magazine: (a: number) => void;
    readonly automationsimulator_set_auto_feed: (a: number, b: number) => void;
    readonly automationsimulator_set_mode: (a: number, b: number) => void;
    readonly automationsimulator_set_sorting_rule: (a: number, b: number) => void;
    readonly automationsimulator_set_speed_percent: (a: number, b: number) => void;
    readonly automationsimulator_step: (a: number, b: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
