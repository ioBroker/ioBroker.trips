import { destination } from './geo';

/**
 * Anchor of a boat from a chain counter and the depth: where the anchor lies and how far the boat can swing around
 * it. The anchor watch takes both as its center and radius.
 *
 * The chain runs from the bow roller to the anchor. Stretched straight it reaches at most
 * `sqrt(chain² - (depth + bow height)²)` horizontally. The boat lies head to the anchor, so the GPS antenna is the
 * distance from the bow to the antenna further away; the margin covers the GPS jitter. The depth is the smallest one
 * since the anchor reached the bottom: a falling tide makes the circle larger, never smaller.
 *
 * The anchor falls from the bow, not from the antenna: with a fresh heading its position is moved from the antenna
 * forward to the bow. Without one the anchor may lie up to that distance from the recorded position, which the radius
 * then covers.
 */
export interface AnchorSettings {
    /** Meters from the water surface to the bow roller */
    bowHeight: number;
    /** Meters from the bow roller to the GPS antenna, along the boat */
    gpsToBow: number;
    /** Meters added to the swing radius: the GPS jitter */
    margin: number;
}

export interface AnchorState {
    /** Meters of chain out, null = unknown */
    chain: number | null;
    /** Time of the chain value */
    chainTs: number | null;
    /** Meters, the current depth */
    depth: number | null;
    /** Meters, the smallest depth since the anchor reached the bottom */
    minDepth: number | null;
    /** Degrees, the heading of the boat (true), null = unknown */
    heading: number | null;
    /** Time of the heading value */
    headingTs: number | null;
    /** Where the anchor is: the position when the chain reached the bottom, before that where it left the roller */
    lat: number | null;
    lon: number | null;
    /** Time of that position */
    ts: number | null;
    /** The position is final: the chain reached the bottom (with a known depth) or it was set by hand; false: it is the one of the drop */
    bottom: boolean;
    /** The position is the one of the bow: moved forward with the heading, or set by hand. False: it is the antenna */
    exact: boolean;
    /**
     * The chain reaches the bottom, whether the position of the anchor is known or not. Set with more chain than
     * depth + bow height (without a depth: any chain out), cleared only when the chain is taken in to LIFT_MARGIN below
     * that, or the anchor is up: the hysteresis keeps the watch from going on and off around the threshold.
     */
    holding: boolean;
}

/** Less chain than this is anchor up: the counter may stop a little above 0 */
export const CHAIN_UP = 1;
/** A heading older than this does not move the anchor to the bow */
export const HEADING_MAX_AGE = 60000;
/**
 * A heading older than this is not shown: the compass or its gateway is off. A compass sends several times a
 * second, and a boat at anchor swings - its heading never stays to the degree for long
 */
export const HEADING_STALE = 5 * 60_000;

/**
 * Taken in to this many meters less than depth + bow height, the anchor hangs free: it left the bottom (it did not
 * hold and is set again). The hysteresis between the anchor on the bottom (more chain than depth + bow height) and
 * hanging free.
 */
export const LIFT_MARGIN = 1;

/**
 * Meters: a deeper value is no depth. The deepest point of the oceans is less than 11 km; more is a "not available"
 * of the sensor, e.g. 0xFFFFFFFF × 0.01 m of NMEA 2000 (42 949 672.95 m, with the transducer offset a little more).
 */
export const MAX_DEPTH = 11_000;

/**
 * A depth as it may be used
 *
 * @param depth meters
 * @returns null if it is no depth
 */
function validDepth(depth: number | null | undefined): number | null {
    return typeof depth === 'number' && Number.isFinite(depth) && depth >= 0 && depth <= MAX_DEPTH ? depth : null;
}

/**
 * - dropped: the anchor left the bow roller
 * - bottom: the chain reached the bottom, the position is the one of the anchor
 * - lifted: the chain was taken in until the anchor hangs free, it will be set again (also when the position of the
 *   anchor is not known)
 * - up: the anchor is up, after it was dropped or held
 */
export type AnchorEvent = 'dropped' | 'bottom' | 'lifted' | 'up' | null;

export function emptyAnchor(): AnchorState {
    return {
        chain: null,
        chainTs: null,
        depth: null,
        minDepth: null,
        heading: null,
        headingTs: null,
        lat: null,
        lon: null,
        ts: null,
        bottom: false,
        exact: false,
        holding: false,
    };
}

/**
 * Meters the chain reaches horizontally from the anchor to the bow roller
 *
 * @param chain meters of chain out
 * @param depth meters of water, null if unknown: then the chain counts as lying flat (the largest circle)
 * @param bowHeight meters from the water surface to the bow roller
 * @returns null if the chain does not reach the bottom
 */
export function chainReach(chain: number, depth: number | null, bowHeight: number): number | null {
    if (!(chain >= CHAIN_UP)) {
        return null;
    }
    if (depth === null) {
        return chain;
    }
    const height = Math.max(0, depth) + Math.max(0, bowHeight);
    if (chain <= height) {
        return null;
    }
    return Math.sqrt(chain * chain - height * height);
}

export class AnchorTracker {
    private st: AnchorState;

    constructor(
        private readonly settings: AnchorSettings,
        saved?: Partial<AnchorState> | null,
    ) {
        this.st = { ...emptyAnchor(), ...(saved || {}) };
        // saved by a version that took the "not available" of a sensor for a depth
        this.st.depth = validDepth(this.st.depth);
        this.st.minDepth = validDepth(this.st.minDepth);
        if (typeof saved?.holding !== 'boolean') {
            // saved by a version without it: an anchor on the bottom holds
            this.st.holding = this.st.bottom;
        }
    }

    get state(): AnchorState {
        return this.st;
    }

    /** The anchor is out, its position is known */
    get down(): boolean {
        return this.st.chain !== null && this.st.chain >= CHAIN_UP && this.st.lat !== null && this.st.lon !== null;
    }

    /** Meters the chain reaches horizontally, with the smallest depth; null if not known */
    get reach(): number | null {
        if (this.st.chain === null) {
            return null;
        }
        return chainReach(this.st.chain, this.st.minDepth ?? this.st.depth, this.settings.bowHeight);
    }

    /**
     * Radius of the watch in meters, null if the chain does not tell it
     *
     * - around the anchor (exact, at the bow): reach + bow to antenna + margin
     * - around the anchor recorded at the antenna: the anchor may lie up to the bow to antenna distance away, once more
     * - around the boat lying back on its chain: it can swing to the other side of the anchor, twice reach + bow to
     *   antenna
     *
     * @param aroundAnchor the center is the anchor position, else the boat
     */
    radius(aroundAnchor: boolean): number | null {
        const reach = this.reach;
        if (reach === null) {
            return null;
        }
        const gps = Math.max(0, this.settings.gpsToBow);
        const margin = Math.max(0, this.settings.margin);
        let radius: number;
        if (!aroundAnchor) {
            radius = 2 * (reach + gps);
        } else if (this.st.exact) {
            radius = reach + gps;
        } else {
            radius = reach + 2 * gps;
        }
        return Math.ceil(radius + margin);
    }

    /**
     * A new value of the chain counter
     *
     * @param chain meters of chain out
     * @param ts time of the value
     * @param position the last position of the boat; null if none, or the value is not live (the start of the adapter)
     * @param position.lat latitude
     * @param position.lon longitude
     */
    onChain(chain: number, ts: number, position: { lat: number; lon: number } | null): AnchorEvent {
        const st = this.st;
        if (!Number.isFinite(chain)) {
            return null;
        }
        const previous = st.chain;
        const wasHolding = st.holding;
        st.chain = chain;
        st.chainTs = ts;
        if (chain < CHAIN_UP) {
            const wasDown = st.lat !== null || wasHolding;
            st.lat = null;
            st.lon = null;
            st.ts = null;
            st.bottom = false;
            st.exact = false;
            st.minDepth = null;
            st.holding = false;
            return wasDown ? 'up' : null;
        }
        // only while chain is taken in: a dragging anchor in deeper water must not count as lifted
        if (wasHolding && previous !== null && chain < previous && this.hangsFree(chain)) {
            // did not hold: taken in until the anchor is off the bottom; it hangs under the bow now
            st.holding = false;
            st.bottom = false;
            st.minDepth = null;
            if (position) {
                this.placeFromGps(position, ts);
            }
            return 'lifted';
        }
        if (st.depth === null || this.reachesBottom(chain)) {
            st.holding = true;
        }
        if (st.lat === null) {
            // only a drop seen from its start tells where the anchor is: chain that was out already does not
            if (!position || previous === null || previous >= CHAIN_UP) {
                return null;
            }
            // the anchor left the roller; it falls nearly straight down
            this.placeFromGps(position, ts);
            st.minDepth = st.depth;
            if (this.reachesBottom(chain)) {
                st.bottom = true;
                return 'bottom';
            }
            return 'dropped';
        }
        if (position && !st.bottom && this.reachesBottom(chain)) {
            this.placeFromGps(position, ts);
            st.bottom = true;
            st.minDepth = st.depth;
            return 'bottom';
        }
        return null;
    }

    /** A new value of the depth: a smaller one enlarges the swing circle. "Not available" of the sensor: unknown */
    onDepth(depth: number): void {
        if (!Number.isFinite(depth) || depth < 0) {
            return;
        }
        const st = this.st;
        if (depth > MAX_DEPTH) {
            st.depth = null;
            return;
        }
        st.depth = depth;
        if (st.lat !== null && (st.minDepth === null || depth < st.minDepth)) {
            st.minDepth = depth;
        }
    }

    /**
     * A new value of the heading
     *
     * @param heading degrees, true
     * @param ts time of the value
     */
    onHeading(heading: number, ts: number): void {
        if (!Number.isFinite(heading)) {
            return;
        }
        this.st.heading = ((heading % 360) + 360) % 360;
        this.st.headingTs = ts;
    }

    /**
     * The adapter of the heading is connected to its device or not (`info.connection`): disconnected, its last
     * heading stays in its state, but it is not the one of the boat any more
     */
    headingOnline = true;

    /**
     * The heading as it is now: null when its source is disconnected or sent nothing for a while
     *
     * @param now the time
     */
    headingAt(now: number): number | null {
        const st = this.st;
        if (!this.headingOnline || st.heading === null || st.headingTs === null || now - st.headingTs > HEADING_STALE) {
            return null;
        }
        return st.heading;
    }

    /** The anchor was placed by hand (watch.latitude/longitude): only while chain is out, and final */
    setPosition(lat: number, lon: number, ts: number): void {
        const st = this.st;
        if (st.chain !== null && st.chain >= CHAIN_UP) {
            st.lat = lat;
            st.lon = lon;
            st.ts = ts;
            st.bottom = true;
            st.exact = true;
            st.holding = true;
            if (st.minDepth === null) {
                st.minDepth = st.depth;
            }
        }
    }

    /** The position of the antenna; with a fresh heading moved forward to the bow, where the anchor falls */
    private placeFromGps(position: { lat: number; lon: number }, ts: number): void {
        const st = this.st;
        const gps = Math.max(0, this.settings.gpsToBow);
        const fresh =
            this.headingOnline &&
            st.heading !== null &&
            st.headingTs !== null &&
            Math.abs(ts - st.headingTs) <= HEADING_MAX_AGE;
        const bow = gps > 0 && fresh ? destination(position, st.heading as number, gps) : position;
        st.lat = bow.lat;
        st.lon = bow.lon;
        st.ts = ts;
        st.exact = gps === 0 || fresh;
    }

    /** With a known depth: the chain is clearly shorter than the way from the roller down to the bottom */
    private hangsFree(chain: number): boolean {
        return this.st.depth !== null && chain < this.st.depth + Math.max(0, this.settings.bowHeight) - LIFT_MARGIN;
    }

    /** With a known depth: the chain is longer than the way from the roller down to the bottom */
    private reachesBottom(chain: number): boolean {
        return this.st.depth !== null && chain > this.st.depth + Math.max(0, this.settings.bowHeight);
    }
}
