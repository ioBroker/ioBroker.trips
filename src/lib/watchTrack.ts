import { distance } from './geo';

/**
 * The positions of the object while the watch is armed: where the boat swung at anchor (or where the car was moved).
 * One track per watch - a new watch starts a new one; after the end it stays until the next start.
 *
 * Kept small: a position is recorded when it is at least `STEP` meters from the last one, or `HOLD` ms after it. When
 * the track is full, every second of its older positions is dropped, so a long night stays covered from its start.
 */
export interface WatchTrack {
    /** `watch.since` of the watch it belongs to */
    since: number | null;
    /** `[latitude, longitude, time]`, oldest first */
    points: [number, number, number][];
}

/** Meters from the last recorded position */
export const WATCH_TRACK_STEP = 2;
/** A position at least this often, also when the object stands still, in ms */
export const WATCH_TRACK_HOLD = 300_000;
/** Positions in the track */
export const MAX_WATCH_POINTS = 5_000;

export class WatchTrackRecorder {
    private tr: WatchTrack;

    /** Changed since it was saved */
    dirty = false;

    constructor(saved?: Partial<WatchTrack> | null) {
        this.tr = {
            since: typeof saved?.since === 'number' ? saved.since : null,
            points: Array.isArray(saved?.points)
                ? saved.points.filter(
                      p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]),
                  )
                : [],
        };
    }

    get track(): WatchTrack {
        return this.tr;
    }

    /**
     * A new watch: a new track
     *
     * @param since the time the watch started
     */
    start(since: number | null): void {
        this.tr = { since, points: [] };
        this.dirty = true;
    }

    /**
     * A position while the watch is armed
     *
     * @param lat latitude
     * @param lon longitude
     * @param ts time of the position
     * @returns true if it was recorded
     */
    add(lat: number, lon: number, ts: number): boolean {
        const points = this.tr.points;
        const last = points[points.length - 1];
        if (
            last &&
            (ts <= last[2] ||
                (distance(last[0], last[1], lat, lon) < WATCH_TRACK_STEP && ts - last[2] < WATCH_TRACK_HOLD))
        ) {
            return false;
        }
        points.push([Math.round(lat * 1e7) / 1e7, Math.round(lon * 1e7) / 1e7, Math.round(ts)]);
        if (points.length > MAX_WATCH_POINTS) {
            // thin out the older three quarters: every second position goes
            const older = Math.floor(points.length * 0.75);
            this.tr.points = [...points.slice(0, older).filter((_p, i) => i % 2 === 0), ...points.slice(older)];
        }
        this.dirty = true;
        return true;
    }
}
