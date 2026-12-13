/**
 * The anchor watch of one object on a map: `<iob-trips-anchor>`.
 *
 * Reads the states `watch.*` (center, radius, distance, alarm), `anchor.*` (chain, depth, heading, where the anchor
 * lies - boats with a chain counter) and the position of `live.*`. Shows the alarm circle, the anchor, the boat as
 * an arrow in its heading and its track since the watch started - recorded by the adapter (`getWatchTrack`), then
 * continued with the live position - and above the map the distance, the radius, the swing circle, the chain, the
 * depth, the heading and the bearing from the anchor to the boat.
 *
 * The buttons switch the watch on and off (`watch.active`) and acknowledge the alarm (`watch.acknowledge`).
 * Without a measured heading the boat points to the anchor: a boat at anchor lies head to its chain.
 */
import type { JSX } from 'react';

import { defineWebComponent } from '@iobroker/web-components/element';

import { AnchorMapView, bearing, distance, type AnchorMapContent } from './anchorView';
import { ANCHOR_TAG, DEFAULT_TILE_URL, type AnchorSettings } from './constants';
import { attributionHtml } from './mapView';
import { ANCHOR_STYLES } from './styles';
import type { WebComponentSocket } from '@iobroker/web-components';

import {
    formatMoment,
    formatNumber,
    loadWatchTrack,
    toBool,
    toNumber,
    toPosition,
    type LatLon,
    type TripObject,
} from './trips';
import { RETRY_DELAY, TripsElement } from './TripsElement';

const WATCH_STATES = [
    'active',
    'latitude',
    'longitude',
    'radius',
    'distance',
    'maxDistance',
    'alarm',
    'signalLost',
    'since',
] as const;

const ANCHOR_STATES = ['chain', 'depth', 'heading', 'latitude', 'longitude', 'reach', 'gpsToBow'] as const;

const LIVE_STATES = ['position', 'latitude', 'longitude'] as const;

/** Positions of the trail; the adapter keeps up to 5000 */
const MAX_TRAIL = 6_000;

/** A new position of the trail must be this far from the last one, in m */
const TRAIL_STEP = 0.5;

/** Room for the box above the map, in px */
const INFO_HEIGHT = 100;

/** Room for the buttons below the map, in px */
const BUTTONS_HEIGHT = 50;

/** Positions closer than this to the anchor are the anchor, in m */
const ON_ANCHOR = 1;

/** The track of the watch as read from the adapter, for one watch */
interface TrackLoad {
    key: string;
    socket: WebComponentSocket;
    loading: boolean;
    loaded: boolean;
    failedAt: number;
}

class TripsAnchorElement extends TripsElement<AnchorSettings> {
    /** The positions of the watch: `[latitude, longitude, time]` - the track of the adapter, then the live ones */
    #trail: [number, number, number][] = [];

    /** The watch the trail belongs to */
    #trailKey = '';

    #trackLoad: TrackLoad | null = null;

    /** A click is being written */
    #busy = false;

    constructor() {
        super(ANCHOR_STYLES);
    }

    protected override getStateIds(settings: AnchorSettings): string[] {
        const target = this.getTarget(settings);
        if (target.status !== 'ok') {
            return [];
        }
        const base = `${target.instance}.${target.object.id}`;
        const ids = [
            ...WATCH_STATES.map(state => `${base}.watch.${state}`),
            ...LIVE_STATES.map(state => `${base}.live.${state}`),
        ];
        if (target.object.type === 'boat') {
            ids.push(...ANCHOR_STATES.map(state => `${base}.anchor.${state}`));
        }
        return ids;
    }

    #value(id: string): ioBroker.StateValue | undefined {
        return this.states[id]?.val;
    }

    #number(id: string): number | null {
        return toNumber(this.#value(id)) ?? null;
    }

    /**
     * Remember the position for the trail; another watch starts another trail, read from the adapter first
     *
     * @param key the watch (`watch.since`), empty without one
     * @param boat the position
     * @param instance e.g. `trips.0`
     * @param object the ID of the object
     */
    #follow(key: string, boat: LatLon | null, instance: string, object: string): void {
        if (key !== this.#trailKey) {
            this.#trailKey = key;
            this.#trail = [];
            this.#trackLoad = null;
        }
        if (!key) {
            return;
        }
        this.#loadTrack(key, instance, object);
        if (!boat) {
            return;
        }
        const last = this.#trail[this.#trail.length - 1];
        if (!last || distance([last[0], last[1]], boat) >= TRAIL_STEP) {
            this.#trail.push([boat[0], boat[1], Date.now()]);
            this.#trim();
        }
    }

    #trim(): void {
        if (this.#trail.length > MAX_TRAIL) {
            this.#trail.splice(0, this.#trail.length - MAX_TRAIL);
        }
    }

    /**
     * Read the track the adapter recorded since the watch started, once per watch and socket (again a while after
     * an error; an adapter without the command keeps the positions of the element only)
     *
     * @param key the watch
     * @param instance e.g. `trips.0`
     * @param object the ID of the object
     */
    #loadTrack(key: string, instance: string, object: string): void {
        const socket = this.socket;
        if (!socket) {
            return;
        }
        const previous = this.#trackLoad;
        if (
            previous?.key === key &&
            previous.socket === socket &&
            (previous.loading || previous.loaded || Date.now() - previous.failedAt < RETRY_DELAY)
        ) {
            return;
        }
        const load: TrackLoad = { key, socket, loading: true, loaded: false, failedAt: 0 };
        this.#trackLoad = load;
        loadWatchTrack(socket, instance, object)
            .then(track => {
                if (this.#trackLoad !== load) {
                    return;
                }
                load.loading = false;
                load.loaded = true;
                const points = track.points;
                const newest = points.length ? points[points.length - 1][2] : 0;
                // the live positions since the request stay, if they are newer
                this.#trail = [...points, ...this.#trail.filter(point => point[2] > newest)];
                this.#trim();
                this.refresh();
            })
            .catch((e: unknown) => {
                if (this.#trackLoad === load) {
                    load.loading = false;
                    load.failedAt = Date.now();
                    console.warn(`[trips-anchor] track of the watch: ${this.errorText(e)}`);
                    this.later(RETRY_DELAY);
                }
            });
    }

    /**
     * Write a state of the watch
     *
     * @param id ID of the state
     * @param val the value
     */
    #write(id: string, val: ioBroker.StateValue): void {
        if (this.#busy || this.editMode) {
            return;
        }
        this.#busy = true;
        this.refresh();
        this.setState(id, val)
            .catch((e: unknown) => console.error(`[trips-anchor] ${id}: ${this.errorText(e)}`))
            .finally(() => {
                this.#busy = false;
                this.refresh();
            });
    }

    protected override render(): void {
        this.loadObjects();
        const target = this.getTarget(this.settings);
        if (target.status === 'hint') {
            this.root.render(this.renderHint(target.text, 'map'));
            return;
        }
        if (
            target.status === 'loading' ||
            this.states[`${target.instance}.${target.object.id}.watch.active`] === undefined
        ) {
            this.root.render(<div className="root" />);
            return;
        }
        this.root.render(this.#draw(target.instance, target.object));
    }

    #draw(instance: string, object: TripObject): JSX.Element {
        const base = `${instance}.${object.id}`;
        const word = this.word;
        const lang = this.systemLang;
        const settings = this.settings;
        const w = (state: (typeof WATCH_STATES)[number]): ioBroker.StateValue | undefined =>
            this.#value(`${base}.watch.${state}`);
        const a = (state: (typeof ANCHOR_STATES)[number]): number | null => this.#number(`${base}.anchor.${state}`);

        const active = toBool(w('active'));
        const alarm = toBool(w('alarm'));
        const signalLost = toBool(w('signalLost'));
        const center = toPosition(undefined, w('latitude'), w('longitude'));
        const radius = toNumber(w('radius')) ?? null;
        const maxDistance = toNumber(w('maxDistance')) ?? null;
        const since = toNumber(w('since'));
        const boat = toPosition(
            this.#value(`${base}.live.position`),
            this.#value(`${base}.live.latitude`),
            this.#value(`${base}.live.longitude`),
        );
        const anchorLat = a('latitude');
        const anchorLon = a('longitude');
        const anchor: LatLon | null = anchorLat !== null && anchorLon !== null ? [anchorLat, anchorLon] : null;
        const centerIsAnchor = !!(center && anchor && distance(center, anchor) < ON_ANCHOR);
        // without a watch: the anchor, if it is down. The center of the last watch stays in watch.latitude/longitude
        // (the fallback when the next one starts without a position), but it marks nothing now
        const shownCenter = active ? center : anchor;
        const chain = a('chain');
        const depth = a('depth');
        const heading = a('heading');

        const toCenter = shownCenter && boat ? distance(shownCenter, boat) : null;
        const fromAnchor =
            shownCenter && boat && toCenter !== null && toCenter >= ON_ANCHOR ? bearing(shownCenter, boat) : null;
        // a boat at anchor lies head to its chain: without a heading it points to the anchor
        let shownHeading = heading;
        let estimated = false;
        if (shownHeading === null && fromAnchor !== null && (centerIsAnchor || (!active && anchor))) {
            shownHeading = (fromAnchor + 180) % 360;
            estimated = true;
        }

        this.#follow(
            active ? `${base}|${since ?? `${center?.[0]};${center?.[1]}`}` : '',
            active ? boat : null,
            instance,
            object.id,
        );

        const m = (value: number | null, digits = 0): string =>
            value === null ? '—' : `${formatNumber(value, digits, lang)} m`;
        const deg = (value: number | null): string => (value === null ? '—' : `${formatNumber(value, 0, lang)}°`);

        let status: string;
        let statusClass = '';
        if (alarm) {
            status = word('alarm');
            statusClass = 'alarm';
        } else if (active && signalLost) {
            status = word('signal_lost');
            statusClass = 'warn';
        } else if (active) {
            status = since ? `${word('watch_on')} · ${word('since', formatMoment(since, lang))}` : word('watch_on');
            statusClass = 'on';
        } else {
            status = word('watch_off');
        }

        const values: { key: string; label: string; value: string; warn?: boolean }[] = [];
        if (active) {
            values.push({
                key: 'distance',
                label: word('distance_now'),
                value: m(toNumber(w('distance')) ?? toCenter),
                warn: alarm,
            });
        }
        values.push({ key: 'radius', label: word('radius'), value: m(radius) });
        if (active) {
            values.push({ key: 'max', label: word('max_distance'), value: m(maxDistance) });
        }
        if (object.type === 'boat') {
            if (chain !== null) {
                values.push({ key: 'chain', label: word('chain_out'), value: m(chain, 1) });
            }
            if (depth !== null) {
                values.push({ key: 'depth', label: word('input_depth'), value: m(depth, 1) });
            }
            if (heading !== null) {
                values.push({ key: 'heading', label: word('input_heading'), value: deg(heading) });
            }
        }
        if (fromAnchor !== null) {
            values.push({
                key: 'bearing',
                label: word(centerIsAnchor || (!active && anchor) ? 'bearing_from_anchor' : 'bearing_from_center'),
                value: deg(fromAnchor),
            });
        }

        const content: AnchorMapContent = {
            center: shownCenter,
            centerIsAnchor: centerIsAnchor || (!active && !!anchor),
            radius: active ? radius : null,
            maxDistance: active ? maxDistance : null,
            boat,
            heading: shownHeading,
            headingEstimated: estimated,
            trail: this.#trail.map((point): LatLon => [point[0], point[1]]),
            active,
            alarm,
            tileUrl: (settings.tileUrl || '').trim() || DEFAULT_TILE_URL,
            attribution: attributionHtml(settings.attribution),
            fitKey: `${base}|${active}|${shownCenter?.join(';') ?? ''}|${radius ?? ''}`,
            fitLabel: word('fit'),
            padTop: INFO_HEIGHT,
            padBottom: settings.showButtons !== false ? BUTTONS_HEIGHT : 0,
            anchorLabel: word(centerIsAnchor || (!active && anchor) ? 'anchor' : 'centre'),
            boatLabel: word('position'),
            onClick: this.largeOnClick(`${object.name} · ${word('anchor')}`),
        };

        const showButtons = settings.showButtons !== false;
        const busy = this.#busy || this.editMode;

        return (
            <div className={`root${this.editMode ? ' edit' : ''}${alarm ? ' alarm' : ''}`}>
                <div className="trip-panel">
                    <AnchorMapView
                        content={content}
                        dark={this.theme.type === 'dark'}
                    />
                    {!shownCenter && !boat ? <div className="anchor-empty">{word('no_position')}</div> : null}
                    <div className={`info anchor-info ${statusClass}`}>
                        <div
                            className="info-status"
                            title={status}
                        >
                            {active ? <span className={`live-dot ${statusClass}`} /> : null}
                            <span className="ellipsis">{status}</span>
                        </div>
                        <div className="info-values">
                            {values.map(value => (
                                <div
                                    key={value.key}
                                    className={`info-value${value.warn ? ' warn' : ''}`}
                                    title={`${value.label}: ${value.value}`}
                                >
                                    <span className="info-number">{value.value}</span>
                                    <span className="info-label">{value.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                    {showButtons ? (
                        <div className="anchor-buttons">
                            {alarm ? (
                                <button
                                    type="button"
                                    className="anchor-button alarm"
                                    disabled={busy}
                                    onClick={() => this.#write(`${base}.watch.acknowledge`, true)}
                                >
                                    {word('acknowledge')}
                                </button>
                            ) : null}
                            <button
                                type="button"
                                className={`anchor-button${active ? ' on' : ''}`}
                                disabled={busy}
                                onClick={() => this.#write(`${base}.watch.active`, !active)}
                            >
                                {word(active ? 'watch_stop' : 'watch_start')}
                            </button>
                        </div>
                    ) : null}
                </div>
            </div>
        );
    }
}

defineWebComponent(ANCHOR_TAG, TripsAnchorElement);
