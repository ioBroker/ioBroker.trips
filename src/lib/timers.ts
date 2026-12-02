/**
 * The timers of the adapter (`adapter.setTimeout`, `adapter.delay`): they are cleared when the adapter stops, the
 * plain ones of Node.js would keep running.
 */
export interface Timers {
    setTimeout: (callback: () => void, ms: number) => ioBroker.Timeout | undefined;
    clearTimeout: (timer: ioBroker.Timeout | undefined) => void;
    delay: (ms: number) => Promise<void>;
}

/**
 * The timers of an adapter
 *
 * @param adapter the adapter instance
 */
export function adapterTimers(adapter: ioBroker.Adapter): Timers {
    return {
        setTimeout: (callback, ms) => adapter.setTimeout(callback, ms),
        clearTimeout: timer => adapter.clearTimeout(timer),
        delay: ms => adapter.delay(ms),
    };
}
