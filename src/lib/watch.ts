import { distance } from './geo';
import type { Fix } from './tripDetector';

/**
 * Anchor watch for boats, theft watch for cars: an alarm when the object leaves a circle around a fixed position,
 * and when its positions stop coming. Warnings before: the object comes close to the edge of the circle (pre-warning),
 * it moves for a while (an anchor that drags: together with the pre-warning an alarm already), its positions are late.
 */
export interface WatchState {
    active: boolean;
    /** Center of the circle: where the anchor was dropped or the car was parked */
    lat: number | null;
    lon: number | null;
    /** Meters */
    radius: number;
    /** Time of the activation */
    since: number | null;
    /** Meters from the center, of the last position */
    distance: number | null;
    /** Meters: the swing circle, the farthest position (single outliers are ignored) */
    maxDistance: number;
    alarm: boolean;
    signalLost: boolean;
    /** Positions outside the circle one after the other */
    outside: number;
    /** During an alarm: wall clock since the positions are inside the circle again, null = outside */
    backSince: number | null;
    /** Wall clock of the last position */
    lastFix: number | null;
    /** Pre-warning: the positions are closer to the edge of the circle than `warningDistance` */
    warning: boolean;
    /** Positions beyond the line of the pre-warning one after the other */
    warningOutside: number;
    /** During the pre-warning: wall clock since the positions are inside its line again, null = beyond */
    warningBackSince: number | null;
    /** The object moves faster than `driftSpeed` since `driftSeconds` */
    drift: boolean;
    /** Wall clock since the speed is above `driftSpeed`, null = slower */
    driftSince: number | null;
    /** While it moves: wall clock since the speed is below `driftSpeed` again, null = faster */
    driftBackSince: number | null;
    /** m/s at the last position, null = not known */
    speed: number | null;
    /** The positions are late: none for half of the time that is an alarm */
    signalWarning: boolean;
}

export interface WatchSettings {
    /** So many positions one after the other must be outside before the alarm, against GPS jitter */
    confirmFixes: number;
    /** No positions for this long is an alarm too; 0 = off */
    signalLostSeconds: number;
    /** The alarm is over when the positions stay inside the circle this long; default ALARM_CLEAR_SECONDS */
    alarmClearSeconds?: number;
    /** Meters before the edge of the circle where the pre-warning starts; 0 = no pre-warning */
    warningDistance?: number;
    /** m/s: faster than this for `driftSeconds` is a warning, together with the pre-warning an alarm; 0 = off */
    driftSpeed?: number;
    /** Default DRIFT_SECONDS */
    driftSeconds?: number;
}

/**
 * Seconds the positions must stay inside the circle to end the alarm: a boat that swings around the edge of the
 * circle does not switch it on and off with each position
 */
export const ALARM_CLEAR_SECONDS = 60;

/** So long faster than `driftSpeed` is a warning: a boat that sheers at anchor is fast only for moments */
export const DRIFT_SECONDS = 30;

/** After the start the boat backs down to dig the anchor in: no warning for its speed yet */
export const DRIFT_GRACE_SECONDS = 120;

/** Without a speed of the source it comes from the positions, over at least this long: else GPS jitter is speed */
const SPEED_BASE_SECONDS = 20;

/** The usual time between the positions, from so many of them */
const KEPT_INTERVALS = 20;

/**
 * A source that reports rarely (e.g. only after a movement, else once a minute) is late only after so many of its usual
 * intervals: first the warning, then the alarm
 */
const LATE_INTERVALS = { warning: 2, lost: 3 };

/**
 * alarmEnd, warningEnd, driftEnd: over without being acknowledged; signalBack: positions after the warning or the
 * alarm that they were late
 */
export type WatchEvent =
    | 'alarm'
    | 'alarmEnd'
    | 'warning'
    | 'warningEnd'
    | 'drift'
    | 'driftEnd'
    | 'signalWarning'
    | 'signalLost'
    | 'signalBack'
    | null;

/**
 * An event for the log: always in English, the texts for the messenger and the speech output are in the language of the
 * system (`texts.ts`)
 *
 * @param event what happened
 * @param state the watch
 * @param info what the watch does not know
 * @param info.boat an anchor watch, else a position watch
 * @param info.speed the speed with its unit, e.g. `1.4 kn`
 * @param info.silentSeconds seconds since the last position
 */
export function watchLogText(
    event: Exclude<WatchEvent, null>,
    state: WatchState,
    info: { boat: boolean; speed: string; silentSeconds: number },
): string {
    const kind = info.boat ? 'anchor' : 'position';
    const where = `${state.distance ?? 0} m from the watch position (radius ${state.radius} m)`;
    switch (event) {
        case 'alarm':
            return `${kind} alarm, ${where}${state.drift ? `, moving at ${info.speed}` : ''}`;
        case 'alarmEnd':
            return `${kind} alarm over, back ${where}`;
        case 'warning':
            return `${kind} pre-warning, ${where}`;
        case 'warningEnd':
            return `${kind} pre-warning over, back ${where}`;
        case 'drift':
            return `${kind} pre-warning, moving at ${info.speed} for ${DRIFT_SECONDS} s`;
        case 'driftEnd':
            return `${kind} pre-warning over, hardly moving any more`;
        case 'signalWarning':
            return `${kind} pre-warning, no position for ${info.silentSeconds} s`;
        case 'signalLost':
            return `no position for ${info.silentSeconds} s`;
        case 'signalBack':
            return 'positions are coming again';
    }
}

/** The more important first */
const PRIORITY: Exclude<WatchEvent, null>[] = [
    'alarm',
    'alarmEnd',
    'signalLost',
    'warning',
    'drift',
    'signalWarning',
    'signalBack',
    'warningEnd',
    'driftEnd',
];

export function emptyWatch(radius: number): WatchState {
    return {
        active: false,
        lat: null,
        lon: null,
        radius,
        since: null,
        distance: null,
        maxDistance: 0,
        alarm: false,
        signalLost: false,
        outside: 0,
        backSince: null,
        lastFix: null,
        warning: false,
        warningOutside: 0,
        warningBackSince: null,
        drift: false,
        driftSince: null,
        driftBackSince: null,
        speed: null,
        signalWarning: false,
    };
}

export class PositionWatch {
    private st: WatchState;
    /** Distance of the previous position, so that one outlier does not grow the swing circle */
    private previousDistance: number | null = null;

    /** Wall clock of the previous position of this watch */
    private previousFixAt: number | null = null;

    /** Seconds between the last positions */
    private readonly intervals: number[] = [];

    /** The positions of the last two minutes, for the speed if the source has none */
    private recent: { ts: number; lat: number; lon: number }[] = [];

    constructor(
        private readonly settings: WatchSettings,
        defaultRadius: number,
        saved?: Partial<WatchState> | null,
    ) {
        this.st = { ...emptyWatch(defaultRadius), ...(saved || {}) };
        if (!(this.st.radius > 0)) {
            this.st.radius = defaultRadius;
        }
        if (this.st.active && (this.st.lat === null || this.st.lon === null)) {
            this.st.active = false;
        }
    }

    get state(): WatchState {
        return this.st;
    }

    /**
     * Meters from the center where the pre-warning starts, null = none. At least half of the radius: in a small circle
     * the boat would be in the pre-warning at every swing
     */
    get warningRadius(): number | null {
        const before = this.settings.warningDistance ?? 0;
        if (!(before > 0)) {
            return null;
        }
        return Math.round(Math.max(this.st.radius / 2, this.st.radius - before));
    }

    /**
     * Seconds without a position until the warning and the alarm, null = no check. A source that reports more rarely
     * than the settings expect gets as many of its usual intervals
     */
    get signalSeconds(): { warning: number; lost: number } | null {
        const lost = this.settings.signalLostSeconds;
        if (!(lost > 0)) {
            return null;
        }
        let usual = 0;
        if (this.intervals.length >= 5) {
            const sorted = [...this.intervals].sort((a, b) => a - b);
            usual = sorted[Math.floor(sorted.length / 2)];
        }
        return {
            warning: Math.max(lost / 2, LATE_INTERVALS.warning * usual),
            lost: Math.max(lost, LATE_INTERVALS.lost * usual),
        };
    }

    /**
     * Starts watching
     *
     * @param lat center of the circle
     * @param lon center of the circle
     * @param now wall clock
     * @param radius meters, keeps the current radius if not given
     */
    activate(lat: number, lon: number, now: number, radius?: number): void {
        this.st = {
            ...emptyWatch(radius && radius > 0 ? radius : this.st.radius),
            active: true,
            lat,
            lon,
            since: now,
            distance: 0,
            lastFix: now,
        };
        this.previousDistance = null;
        this.previousFixAt = null;
        this.recent = [];
    }

    deactivate(): void {
        this.st = { ...emptyWatch(this.st.radius), lat: this.st.lat, lon: this.st.lon };
        this.previousDistance = null;
        this.previousFixAt = null;
        this.recent = [];
    }

    /**
     * The user saw the alarm: it comes again if the object stays outside. The speed counts again from here: else an
     * alarm of a boat that moves in the pre-warning would come again at once
     */
    acknowledge(): void {
        this.st.alarm = false;
        this.st.outside = 0;
        this.st.backSince = null;
        this.st.drift = false;
        this.st.driftSince = null;
        this.st.driftBackSince = null;
    }

    /** Moves the center, e.g. to the real position of the anchor */
    setCenter(lat: number, lon: number): void {
        this.st.lat = lat;
        this.st.lon = lon;
        this.st.maxDistance = 0;
        this.st.outside = 0;
        this.st.backSince = null;
        this.st.warningOutside = 0;
        this.st.warningBackSince = null;
        this.previousDistance = null;
    }

    setRadius(radius: number): void {
        if (radius > 0) {
            this.st.radius = radius;
            this.st.outside = 0;
            this.st.warningOutside = 0;
        }
    }

    /** The most important event of a position, see `handleFix` */
    onFix(fix: Fix, now: number): WatchEvent {
        return this.handleFix(fix, now)[0] ?? null;
    }

    /**
     * A position of the object
     *
     * @param fix the position
     * @param now wall clock
     * @returns the events, the more important first; none of the warnings during an alarm or with it
     */
    handleFix(fix: Fix, now: number): Exclude<WatchEvent, null>[] {
        const st = this.st;
        if (!st.active || st.lat === null || st.lon === null) {
            return [];
        }
        const events: Exclude<WatchEvent, null>[] = [];
        if (this.previousFixAt !== null && now > this.previousFixAt) {
            this.intervals.push((now - this.previousFixAt) / 1000);
            if (this.intervals.length > KEPT_INTERVALS) {
                this.intervals.shift();
            }
        }
        this.previousFixAt = now;
        st.lastFix = now;
        if (st.signalLost || st.signalWarning) {
            st.signalLost = false;
            st.signalWarning = false;
            events.push('signalBack');
        }
        const d = distance(st.lat, st.lon, fix.lat, fix.lon);
        st.distance = Math.round(d);
        if (this.previousDistance !== null) {
            st.maxDistance = Math.max(st.maxDistance, Math.round(Math.min(d, this.previousDistance)));
        }
        this.previousDistance = d;
        st.speed = this.speedOf(fix);
        const clearMs = (this.settings.alarmClearSeconds ?? ALARM_CLEAR_SECONDS) * 1000;
        const wasAlarm = st.alarm;

        // pre-warning
        const line = this.warningRadius;
        if (line !== null && d > line) {
            st.warningOutside++;
            st.warningBackSince = null;
            if (st.warningOutside >= this.settings.confirmFixes && !st.warning) {
                st.warning = true;
                events.push('warning');
            }
        } else {
            st.warningOutside = 0;
            if (st.warning) {
                st.warningBackSince ??= now;
                if (line === null || now - st.warningBackSince >= clearMs) {
                    st.warning = false;
                    st.warningBackSince = null;
                    events.push('warningEnd');
                }
            }
        }

        // moving: an anchor that drags
        const driftSpeed = this.settings.driftSpeed ?? 0;
        if (!(driftSpeed > 0)) {
            st.drift = false;
            st.driftSince = null;
        } else if (st.speed !== null && st.since !== null && now - st.since >= DRIFT_GRACE_SECONDS * 1000) {
            if (st.speed > driftSpeed) {
                st.driftSince ??= now;
                st.driftBackSince = null;
                if (!st.drift && now - st.driftSince >= (this.settings.driftSeconds ?? DRIFT_SECONDS) * 1000) {
                    st.drift = true;
                    events.push('drift');
                }
            } else {
                st.driftSince = null;
                if (st.drift) {
                    st.driftBackSince ??= now;
                    if (now - st.driftBackSince >= clearMs) {
                        st.drift = false;
                        st.driftBackSince = null;
                        events.push('driftEnd');
                    }
                }
            }
        }

        // the alarm: outside the circle, or moving in the pre-warning
        const isOutside = d > st.radius;
        const isMoving = st.drift && st.warning;
        st.outside = isOutside ? st.outside + 1 : 0;
        if (isOutside || isMoving) {
            st.backSince = null;
            if (!st.alarm && (st.outside >= this.settings.confirmFixes || isMoving)) {
                st.alarm = true;
                events.push('alarm');
            }
        } else if (st.alarm) {
            st.backSince ??= now;
            if (now - st.backSince >= clearMs) {
                st.alarm = false;
                st.backSince = null;
                events.push('alarmEnd');
            }
        }

        // the alarm says it all
        const quiet: WatchEvent[] = ['warning', 'warningEnd', 'drift', 'driftEnd'];
        const shown = st.alarm || wasAlarm ? events.filter(e => !quiet.includes(e)) : events;
        return shown.sort((a, b) => PRIORITY.indexOf(a) - PRIORITY.indexOf(b));
    }

    /** m/s: the one of the source, else from the positions of at least `SPEED_BASE_SECONDS` */
    private speedOf(fix: Fix): number | null {
        this.recent = this.recent.filter(p => p.ts > fix.ts - 120000 && p.ts < fix.ts);
        this.recent.push({ ts: fix.ts, lat: fix.lat, lon: fix.lon });
        if (typeof fix.speed === 'number' && Number.isFinite(fix.speed) && fix.speed >= 0) {
            return fix.speed;
        }
        let from: { ts: number; lat: number; lon: number } | undefined;
        for (const p of this.recent) {
            if (fix.ts - p.ts >= SPEED_BASE_SECONDS * 1000) {
                from = p;
            }
        }
        return from ? distance(from.lat, from.lon, fix.lat, fix.lon) / ((fix.ts - from.ts) / 1000) : null;
    }

    tick(now: number): WatchEvent {
        const st = this.st;
        const seconds = this.signalSeconds;
        if (!st.active || st.signalLost || !seconds) {
            return null;
        }
        const late = (now - (st.lastFix ?? st.since ?? now)) / 1000;
        if (late > seconds.lost) {
            st.signalLost = true;
            st.signalWarning = true;
            // where the boat is now is not known: back inside counts again from the next position
            st.backSince = null;
            return 'signalLost';
        }
        if (late > seconds.warning && !st.signalWarning) {
            st.signalWarning = true;
            return 'signalWarning';
        }
        return null;
    }
}
