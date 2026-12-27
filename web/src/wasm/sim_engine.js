/* @ts-self-types="./sim_engine.d.ts" */

export class AutomationSimulator {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        AutomationSimulatorFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_automationsimulator_free(ptr, 0);
    }
    clear_all_forces() {
        wasm.automationsimulator_clear_all_forces(this.__wbg_ptr);
    }
    clear_workpieces() {
        wasm.automationsimulator_clear_workpieces(this.__wbg_ptr);
    }
    /**
     * @param {boolean} engaged
     */
    cmd_estop(engaged) {
        wasm.automationsimulator_cmd_estop(this.__wbg_ptr, engaged);
    }
    cmd_reset() {
        wasm.automationsimulator_cmd_reset(this.__wbg_ptr);
    }
    cmd_start() {
        wasm.automationsimulator_cmd_start(this.__wbg_ptr);
    }
    cmd_stop() {
        wasm.automationsimulator_cmd_stop(this.__wbg_ptr);
    }
    /**
     * @param {number} voltage
     */
    force_analog_input(voltage) {
        wasm.automationsimulator_force_analog_input(this.__wbg_ptr, voltage);
    }
    /**
     * @param {number} idx
     * @param {number} mode
     */
    force_input(idx, mode) {
        wasm.automationsimulator_force_input(this.__wbg_ptr, idx, mode);
    }
    /**
     * @param {number} idx
     * @param {boolean} active
     */
    force_output(idx, active) {
        wasm.automationsimulator_force_output(this.__wbg_ptr, idx, active);
    }
    /**
     * @returns {string}
     */
    get_snapshot_json() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.automationsimulator_get_snapshot_json(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} kind_code
     */
    manual_feed_part(kind_code) {
        wasm.automationsimulator_manual_feed_part(this.__wbg_ptr, kind_code);
    }
    /**
     * @param {number} kind_code
     * @param {boolean} has_coin
     */
    manual_feed_part_with_coin(kind_code, has_coin) {
        wasm.automationsimulator_manual_feed_part_with_coin(this.__wbg_ptr, kind_code, has_coin);
    }
    /**
     * @param {number} dir
     */
    manual_jog_belt(dir) {
        wasm.automationsimulator_manual_jog_belt(this.__wbg_ptr, dir);
    }
    /**
     * @param {boolean} extend
     */
    manual_sort_pusher(extend) {
        wasm.automationsimulator_manual_sort_pusher(this.__wbg_ptr, extend);
    }
    constructor() {
        const ret = wasm.automationsimulator_new();
        this.__wbg_ptr = ret;
        AutomationSimulatorFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    refill_magazine() {
        wasm.automationsimulator_refill_magazine(this.__wbg_ptr);
    }
    /**
     * @param {boolean} enabled
     */
    set_auto_feed(enabled) {
        wasm.automationsimulator_set_auto_feed(this.__wbg_ptr, enabled);
    }
    /**
     * @param {boolean} is_auto
     */
    set_mode(is_auto) {
        wasm.automationsimulator_set_mode(this.__wbg_ptr, is_auto);
    }
    /**
     * @param {number} rule
     */
    set_sorting_rule(rule) {
        wasm.automationsimulator_set_sorting_rule(this.__wbg_ptr, rule);
    }
    /**
     * @param {number} pct
     */
    set_speed_percent(pct) {
        wasm.automationsimulator_set_speed_percent(this.__wbg_ptr, pct);
    }
    /**
     * @param {number} raw_dt
     */
    step(raw_dt) {
        wasm.automationsimulator_step(this.__wbg_ptr, raw_dt);
    }
}
if (Symbol.dispose) AutomationSimulator.prototype[Symbol.dispose] = AutomationSimulator.prototype.free;
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_a69a1cfc42edeaa0: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./sim_engine_bg.js": import0,
    };
}

const AutomationSimulatorFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_automationsimulator_free(ptr, 1));

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    if (len <= 12) {
        const mem = getUint8ArrayMemory0();
        const end = ptr + len;
        let str = '';
        let i = ptr;
        for (; i + 4 <= end; i += 4) {
            const a = mem[i], b = mem[i + 1], c = mem[i + 2], d = mem[i + 3];
            if ((a | b | c | d) > 0x7F) break;
            str += String.fromCharCode(a, b, c, d);
        }
        for (; i < end; i++) {
            if (mem[i] > 0x7F) break;
            str += String.fromCharCode(mem[i]);
        }
        if (i === end) return str;
    }
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('sim_engine_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
