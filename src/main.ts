import { Adapter, type AdapterOptions } from '@iobroker/adapter-core';
import type { JournalValueConfig, SourceConfig, TrackedObjectConfig, TripsAdapterConfig } from './types';
import { bearing, distance, fromMs, METERS_PER_UNIT, simplify } from './lib/geo';
import { CO2_DEFAULTS, configNumber, objectSettings, type ObjectSettings } from './lib/objectSettings';
import { findPlace, Geocoder, hasGreek, isPrivate, parsePlaces, type Place } from './lib/places';
import { Fusion, resolveSource, SourceAssembler } from './lib/source';
import { TripStore } from './lib/storage';
import {
    aggregate,
    formatDuration,
    PERIODS,
    periodStart,
    round,
    tripId,
    type SummaryStop,
    type TripSummary,
} from './lib/summary';
import {
    TripDetector,
    type ActiveTrip,
    type DetectorState,
    type FinishedTrip,
    type Fix,
    type TrackPoint,
} from './lib/tripDetector';
import { toGeoJson, toGpx } from './lib/export';
import { ConsumptionMeter, type MeterMode, type MeterState } from './lib/meter';
import { DRIFT_SECONDS, PositionWatch, watchLogText, type WatchEvent, type WatchState } from './lib/watch';
import { AnchorTracker, type AnchorEvent, type AnchorState } from './lib/anchor';
import { resolveAnchorStates } from './lib/anchorStates';
import { ForeignValues } from './lib/foreignValues';
import { StateUsages } from './lib/stateUsages';
import { WatchTrackRecorder, type WatchTrack } from './lib/watchTrack';
import { adapterTimers, type Timers } from './lib/timers';
import {
    Journal,
    journalCsv,
    journalText,
    journalValue,
    journalValuesOf,
    normalizeComment,
    presetValues,
    type FoundState,
    type JournalEntry,
    type JournalEvent,
    type JournalTextOptions,
} from './lib/journal';
import {
    applyChanges,
    changesCsv,
    LOGBOOK_FIELDS,
    logbookCsv,
    normalizeCategory,
    type LogbookField,
    type TripChange,
} from './lib/logbook';
import { text } from './lib/texts';
import { shouldSpeak, SPEECH_REPEAT_DEFAULT, speechRepeatMs, speechTargets, speechValue } from './lib/speech';
import type {
    Diagnostics,
    DiagnosticsCounts,
    DiagnosticsObject,
    DiagnosticsPosition,
    DiagnosticsSource,
    DiagnosticsSourceState,
    SourceStateRole,
} from './lib/diagnostics';

/** Time based decisions (trip end, live duration) */
const TICK_MS = 5000;
/** A running trip is saved this often, so it survives a restart */
const CHECKPOINT_MS = 60000;
/** The track of the watch is saved this often while it grows, so it survives a restart */
const WATCH_TRACK_SAVE_MS = 120_000;
/** Shorter trips are discarded (moved the car in the driveway, GPS drift), unless started by hand */
const MIN_TRIP_DISTANCE = 100;
/** Meters: tolerance of the track simplification before it is stored */
const TRACK_TOLERANCE = 2;
/** Live states are written at least this often while no trip runs */
const IDLE_LIVE_MS = 60000;
/** Meters: a chain counter that falls more than this in one value was reset, the anchor did not come up */
const CHAIN_STEP_MAX = 5;
/** The anchor ended the watch (up, or lifted to set it again): set again within this time, the watch starts again */
const WATCH_RESUME_MS = 30 * 60000;
/** A new radius of the watch goes to the messenger when it stayed this long: chain goes out meter by meter */
const RADIUS_NOTE_MS = 30_000;
/** The journal writes "anchored" when the chain did not change for this time: it goes out meter by meter */
const JOURNAL_ANCHOR_MS = 120_000;
/** A position older than this gives no speed and no course to an entry of the journal */
const JOURNAL_FIX_AGE_MS = 5 * 60000;
/** Meters between the last two points of the trip that give a course to an entry */
const JOURNAL_COURSE_METERS = 10;

/** current.json: the running trip, so that it survives a restart */
interface Checkpoint {
    detector: DetectorState;
    meter?: MeterState;
    odometerStart?: number | null;
}

const MEASURED_MODES: MeterMode[] = ['counter', 'level', 'rate'];

interface ObjectRuntime {
    /** ID of the device object below the instance */
    id: string;
    config: TrackedObjectConfig;
    settings: ObjectSettings;
    detector: TripDetector;
    sources: SourceAssembler[];
    fusion: Fusion;
    /** Anchor watch (boats), theft watch (cars) */
    watch: PositionWatch;
    /** The positions while the watch is armed */
    watchTrack: WatchTrackRecorder;
    /** Wall clock the watch track was saved */
    watchTrackSaved: number;
    /** Boats with a chain counter: where the anchor is and how far the boat can swing */
    anchor: AnchorTracker | null;
    /** State with the meters of chain out */
    anchorChainId: string;
    /** State with the depth, empty if none */
    anchorDepthId: string;
    /** State with the heading, empty if none */
    anchorHeadingId: string;
    /** `info.connection` of the adapter of the heading, empty if it has none */
    anchorHeadingOnlineId: string;
    /** The values of the `anchor.*` states as last written, so that a heading at 10 Hz does not read the DB */
    anchorWritten: Record<string, ioBroker.StateValue>;
    /** Time the anchor ended the watch (up or lifted): setting it again soon after starts the watch again */
    watchEndedByAnchor: number;
    /** Speaks the alarm again until it is acknowledged */
    alarmSpeechTimer: ioBroker.Interval | undefined;
    /** Reports a new radius of the watch once it stays */
    radiusNoteTimer: ioBroker.Timeout | undefined;
    /** The radius the messenger knows: the one of the start or of the last report */
    radiusNoted: number | null;
    /** Measured consumption from a state of the vehicle */
    meter: ConsumptionMeter | null;
    /** Odometer at the start of the running trip */
    odometerStart: number | null;
    /** All summaries, sorted by start */
    trips: TripSummary[];
    lastLive: number;
    lastCheckpoint: number;
    /** Serializes the asynchronous work of this object (files, states) */
    queue: Promise<void>;
    /** The journal, null if it is off for the object */
    journal: Journal | null;
    /** Time of the last entry of the journal: the next one underway comes `journalHours` after it */
    journalLast: number;
    /** Writes "anchored" once the chain stays */
    journalAnchorTimer: ioBroker.Timeout | undefined;
}

/** A position for the diagnostics */
function diagnosticsPosition(fix: Fix | null | undefined): DiagnosticsPosition | null {
    if (!fix) {
        return null;
    }
    return {
        ts: fix.ts,
        lat: fix.lat,
        lon: fix.lon,
        speed: fix.speed ?? null,
        accuracy: fix.accuracy ?? null,
        alt: fix.alt ?? null,
    };
}

type StateDefinition = Partial<ioBroker.StateCommon> & { name: string; type: ioBroker.CommonType; role: string };

export class TripsAdapter extends Adapter {
    declare config: TripsAdapterConfig;

    private runtimes: Record<string, ObjectRuntime> = {};
    private sourcesByState: Record<string, SourceAssembler[]> = {};
    private metersByState: Record<string, ObjectRuntime[]> = {};
    private anchorsByState: Record<
        string,
        { rt: ObjectRuntime; role: 'chain' | 'depth' | 'heading' | 'headingOnline' }[]
    > = {};
    /** Tells the values of the foreign states from the commands written to them */
    private readonly foreignValues = new ForeignValues(id => this.getForeignObjectAsync(id));
    /** The foreign states with an ignored command: logged once each */
    private readonly ignoredCommands = new Set<string>();
    private places: Place[] = [];
    /** The foreign states the settings name, for `getStateUsages`; analyzed once */
    private stateUsages: StateUsages | null = null;
    /** The units of the states of the journal without a unit in the settings, read once */
    private readonly journalUnits = new Map<string, string>();
    private home: Place | null = null;
    private store!: TripStore;
    private geocoder: Geocoder | null = null;
    private systemLanguage: ioBroker.Languages = 'en';
    private liveIntervalMs = 5000;
    /** `this.setTimeout` and co. for the parts that are no adapter */
    private readonly timers: Timers = adapterTimers(this);
    private tickTimer: ioBroker.Interval | undefined;
    private midnightTimer: ioBroker.Timeout | undefined;
    private retentionTimer: ioBroker.Interval | undefined;
    private unloading = false;

    public constructor(options: Partial<AdapterOptions> = {}) {
        super({
            ...options,
            name: 'trips',
            ready: () => this.onReady(),
            stateChange: (id, state) => this.onStateChange(id, state),
            message: obj => this.onMessage(obj),
            unload: callback => this.onUnload(callback),
        });
    }

    private async onReady(): Promise<void> {
        this.store = new TripStore(this);
        const systemConfig = await this.getForeignObjectAsync('system.config');
        this.systemLanguage = systemConfig?.common?.language || 'en';
        this.liveIntervalMs = Math.max(1, configNumber(this.config.liveInterval, 5)) * 1000;

        this.places = parsePlaces(this.config.places);
        this.home = this.config.homePlace ? (this.places.find(p => p.name === this.config.homePlace) ?? null) : null;
        if (this.config.homePlace && !this.home) {
            this.log.warn(`Home place "${this.config.homePlace}" not found in the places`);
        }

        if (this.config.geocoding) {
            this.geocoder = new Geocoder(
                `ioBroker.trips/${this.version || '0'} (+https://github.com/ioBroker/ioBroker.trips)`,
                this.systemLanguage,
                this.log,
                ms => this.delay(ms),
            );
            this.geocoder.load(await this.store.readJson<Record<string, string>>('geocache.json'));
        }

        for (const config of this.config.objects || []) {
            if (!config?.enabled || !config.name?.trim()) {
                continue;
            }
            const id = this.objectId(config.name);
            if (this.runtimes[id]) {
                this.log.warn(`Object "${config.name}" is configured twice, the second one is ignored`);
                continue;
            }
            await this.initObject(id, config);
        }

        await this.initSources();
        await this.initAnchors();
        for (const rt of Object.values(this.runtimes)) {
            this.relabelTrips(rt).catch(e =>
                this.log.warn(`${rt.config.name}: cannot rename the places: ${e.message}`),
            );
        }

        if (!Object.keys(this.runtimes).length) {
            this.log.warn('No objects configured. Add an object and at least one source in the settings');
        }

        await this.subscribeStatesAsync('*.control.*');
        await this.subscribeStatesAsync('*.watch.*');
        await this.subscribeStatesAsync('*.journal.entry');
        await this.subscribeStatesAsync('*.journal.comment');
        for (const field of LOGBOOK_FIELDS) {
            await this.subscribeStatesAsync(`*.lastTrip.${field}`);
        }
        this.tickTimer = this.setInterval(() => this.onTick(), TICK_MS);
        this.scheduleMidnight();
        this.retentionTimer = this.setInterval(() => this.runRetention(), 24 * 3600000);
        this.setTimeout(() => this.runRetention(), 60000);
    }

    /** Object ID from the name of the object */
    private objectId(name: string): string {
        return name
            .trim()
            .replace(this.FORBIDDEN_CHARS, '_')
            .replace(/[\s.]+/g, '_');
    }

    private findRuntime(name: unknown): ObjectRuntime | null {
        if (typeof name !== 'string' || !name) {
            return null;
        }
        return (
            this.runtimes[name] ||
            this.runtimes[this.objectId(name)] ||
            Object.values(this.runtimes).find(rt => rt.config.name === name) ||
            null
        );
    }

    private enqueue(rt: ObjectRuntime, job: () => Promise<void>): void {
        rt.queue = rt.queue.then(job).catch(e => this.log.error(`${rt.config.name}: ${e?.stack || e}`));
    }

    private async initObject(id: string, config: TrackedObjectConfig): Promise<void> {
        const settings = objectSettings(config);
        const saved = await this.store.readJson<Checkpoint>(`${id}/current.json`);
        const mode = config.consumptionMode as MeterMode;
        const meterStateId = MEASURED_MODES.includes(mode) ? (config.consumptionStateId || '').trim() : '';
        if (MEASURED_MODES.includes(mode) && !meterStateId) {
            this.log.warn(`${config.name}: the measured consumption needs a state`);
        }
        const rt: ObjectRuntime = {
            id,
            config,
            settings,
            detector: null as unknown as TripDetector,
            sources: [],
            fusion: null as unknown as Fusion,
            watch: null as unknown as PositionWatch,
            watchTrack: null as unknown as WatchTrackRecorder,
            watchTrackSaved: 0,
            anchor: null,
            anchorChainId: '',
            anchorDepthId: '',
            anchorHeadingId: '',
            anchorHeadingOnlineId: '',
            anchorWritten: {},
            watchEndedByAnchor: 0,
            alarmSpeechTimer: undefined,
            radiusNoteTimer: undefined,
            radiusNoted: null,
            meter: meterStateId
                ? new ConsumptionMeter(
                      mode,
                      { percent: !!config.levelPercent, capacity: configNumber(config.capacity, 0) },
                      saved?.meter,
                  )
                : null,
            odometerStart: saved?.odometerStart ?? null,
            trips: [],
            lastLive: 0,
            lastCheckpoint: Date.now(),
            queue: Promise.resolve(),
            journal: config.journal ? new Journal(this.store, id) : null,
            journalLast: 0,
            journalAnchorTimer: undefined,
        };
        if (rt.meter) {
            (this.metersByState[meterStateId] ||= []).push(rt);
        }
        rt.detector = new TripDetector(
            settings.detector,
            {
                onStart: trip => {
                    this.log.info(
                        `${config.name}: trip started (${trip.reason}) at ${new Date(trip.start).toLocaleString()}`,
                    );
                    rt.lastLive = Date.now();
                    rt.meter?.start(trip.start);
                    const first = trip.points[0];
                    this.enqueue(rt, async () => {
                        rt.odometerStart = await this.readOdometer(rt);
                        await this.writeLive(rt);
                        await this.saveCheckpoint(rt);
                        await this.addJournalEntry(rt, 'start', {
                            ts: trip.start,
                            tripStart: trip.start,
                            lat: first?.lat,
                            lon: first?.lon,
                            distance: 0,
                            duration: 0,
                        });
                    });
                },
                onEnd: trip => {
                    // synchronously, before a next trip can start the meter again
                    const measured = rt.meter?.running ? rt.meter.stop(trip.end) : null;
                    const odometerStart = rt.odometerStart;
                    rt.odometerStart = null;
                    this.enqueue(rt, () => this.finishTrip(rt, trip, measured, odometerStart));
                },
            },
            saved?.detector,
        );
        if (saved?.detector?.trip) {
            this.log.info(
                `${config.name}: continuing the trip started at ${new Date(saved.detector.trip.start).toLocaleString()}`,
            );
        }
        rt.trips = await this.store.loadSummaries(id);
        this.runtimes[id] = rt;

        await this.createObjectStates(rt);
        rt.watch = new PositionWatch(settings.watch, settings.watch.radius, await this.readWatch(rt));
        rt.watchTrack = new WatchTrackRecorder(await this.store.readJson<Partial<WatchTrack>>(`${id}/watchTrack.json`));
        if (rt.watch.state.active && rt.watchTrack.track.since !== rt.watch.state.since) {
            // a watch from before this version, or the file was lost
            rt.watchTrack.start(rt.watch.state.since);
        }
        rt.radiusNoted = rt.watch.state.radius;
        if (rt.watch.state.active && rt.watch.state.alarm) {
            // not acknowledged before the restart
            this.repeatAlarmSpeech(rt);
        }
        await this.writeWatch(rt);
        const last = rt.trips[rt.trips.length - 1];
        if (last) {
            await this.writeLastTrip(rt, last);
        }
        await this.writeStats(rt);
        await this.setStateAsync(`${id}.control.manualTrip`, rt.detector.manual, true);
        if (rt.journal) {
            rt.journalLast = (await rt.journal.last())?.ts ?? 0;
        }
        if (config.logbook) {
            const category = await this.getStateAsync(`${id}.control.category`);
            if (!normalizeCategory(category?.val)) {
                await this.setStateAsync(`${id}.control.category`, config.defaultCategory || '', true);
            }
        }
    }

    /** Odometer at the start or the end of a trip, in the distance unit of the object */
    private async readOdometer(rt: ObjectRuntime): Promise<number | null> {
        const stateId = (rt.config.odometerId || '').trim();
        if (!stateId) {
            return null;
        }
        try {
            const state = await this.getForeignStateAsync(stateId);
            const value = configNumber(state?.val, NaN);
            return Number.isFinite(value) ? value : null;
        } catch (e) {
            this.log.debug(`${rt.config.name}: cannot read the odometer ${stateId}: ${e.message}`);
            return null;
        }
    }

    /** The watch as it was before the restart */
    private async readWatch(rt: ObjectRuntime): Promise<Partial<WatchState>> {
        const value = async (id: string): Promise<ioBroker.StateValue | undefined> =>
            (await this.getStateAsync(`${rt.id}.watch.${id}`))?.val;
        const number = (v: ioBroker.StateValue | undefined): number | null => {
            const n = configNumber(v, NaN);
            return Number.isFinite(n) ? n : null;
        };
        const radius = number(await value('radius'));
        return {
            active: (await value('active')) === true,
            lat: number(await value('latitude')),
            lon: number(await value('longitude')),
            radius: radius && radius > 0 ? radius : rt.settings.watch.radius,
            since: number(await value('since')),
            maxDistance: number(await value('maxDistance')) ?? 0,
            alarm: (await value('alarm')) === true,
            lastFix: Date.now(),
        };
    }

    private async initSources(): Promise<void> {
        const exists = async (id: string): Promise<boolean> => !!(await this.getForeignObjectAsync(id));
        const byObject: Record<string, SourceAssembler[]> = {};

        for (const config of this.config.sources || []) {
            if (!config?.enabled) {
                continue;
            }
            const rt = this.findRuntime(config.object?.trim());
            if (!rt) {
                this.log.warn(`Source for unknown or disabled object "${config.object}" is ignored`);
                continue;
            }
            const resolved = await resolveSource(config, exists);
            if (!resolved) {
                this.log.warn(`${rt.config.name}: source "${config.type}" has no position states and is ignored`);
                continue;
            }
            const assembler = new SourceAssembler(
                resolved,
                (fix, source) => this.onFix(rt, fix, source),
                (on, ts, source) => this.onIgnition(rt, on, ts, source),
                this.timers,
            );
            rt.sources.push(assembler);
            (byObject[rt.id] ||= []).push(assembler);
            for (const stateId of assembler.stateIds) {
                (this.sourcesByState[stateId] ||= []).push(assembler);
            }
            this.log.info(`${rt.config.name}: source ${resolved.label} (priority ${resolved.priority})`);
        }

        for (const rt of Object.values(this.runtimes)) {
            rt.fusion = new Fusion(rt.sources, rt.settings.detector.maxAccuracy);
            if (!rt.sources.length) {
                this.log.warn(`${rt.config.name}: no source configured`);
            }
        }

        const ids = Object.keys(this.sourcesByState);
        await this.foreignValues.resolveAliases(ids);
        for (const id of ids) {
            const state = this.foreignValue(id, await this.getForeignStateAsync(id));
            for (const assembler of this.sourcesByState[id]) {
                assembler.init(id, state);
            }
        }
        if (ids.length) {
            await this.subscribeForeignStatesAsync(ids);
        }

        // states of the measured consumption
        const meterIds = Object.keys(this.metersByState);
        await this.foreignValues.resolveAliases(meterIds);
        for (const id of meterIds) {
            this.onMeterState(id, this.foreignValue(id, await this.getForeignStateAsync(id)));
        }
        if (meterIds.length) {
            await this.subscribeForeignStatesAsync(meterIds);
        }

        // Take over the current ignition, e.g. after a restart while driving
        const now = Date.now();
        for (const rt of Object.values(this.runtimes)) {
            const ignition = rt.fusion.ignition();
            if (ignition && rt.detector.ignition !== ignition.on) {
                rt.detector.setIgnition(ignition.on, Math.min(ignition.source.ignitionTs || now, now), now);
            }
            await this.writeLive(rt);
        }
    }

    /**
     * Boats with a chain counter: the anchor watch takes the radius from the chain and the depth, and the center from
     * where the anchor went down. Without own states the ones of the nmea source are used: the chain counter set in
     * its instance and its depth.
     */
    private async initAnchors(): Promise<void> {
        for (const rt of Object.values(this.runtimes)) {
            if (rt.settings.type !== 'boat') {
                continue;
            }
            const nmea = rt.sources.find(s => s.source.type === 'nmea')?.source.label || '';
            const ids = await resolveAnchorStates(rt.config, nmea, id => this.getForeignObjectAsync(id));
            if (!ids) {
                continue;
            }
            const { chainId, depthId, headingId, onlineId } = ids;
            rt.anchorChainId = chainId;
            rt.anchorDepthId = depthId;
            rt.anchorHeadingId = headingId;
            rt.anchor = new AnchorTracker(
                rt.settings.anchor,
                await this.store.readJson<Partial<AnchorState>>(`${rt.id}/anchor.json`),
            );
            (this.anchorsByState[chainId] ||= []).push({ rt, role: 'chain' });
            if (depthId) {
                (this.anchorsByState[depthId] ||= []).push({ rt, role: 'depth' });
            }
            if (headingId) {
                (this.anchorsByState[headingId] ||= []).push({ rt, role: 'heading' });
                if (onlineId) {
                    rt.anchorHeadingOnlineId = onlineId;
                    (this.anchorsByState[onlineId] ||= []).push({ rt, role: 'headingOnline' });
                }
            }
            this.log.info(
                `${rt.config.name}: anchor watch radius from the chain ${chainId}${depthId ? ` and the depth ${depthId}` : ', without depth'}${headingId ? `, anchor at the bow with the heading ${headingId}` : ', without heading'}`,
            );
        }

        const ids = Object.keys(this.anchorsByState);
        await this.foreignValues.resolveAliases(ids);
        // the depth and the heading first, so that the chain finds them
        const ordered = [
            ...ids.filter(id => this.anchorsByState[id].some(a => a.role !== 'chain')),
            ...ids.filter(id => !this.anchorsByState[id].some(a => a.role !== 'chain')),
        ];
        for (const id of ordered) {
            // not live: chain that is already out does not tell where the anchor is
            this.onAnchorState(id, this.foreignValue(id, await this.getForeignStateAsync(id)), false);
        }
        if (ids.length) {
            await this.subscribeForeignStatesAsync(ids);
        }
    }

    /**
     * A value of the chain counter or the depth
     *
     * @param id state ID
     * @param state the value
     * @param live a change now, not the value read at the start
     */
    private onAnchorState(id: string, state: ioBroker.State | null | undefined, live: boolean): void {
        if (!state) {
            return;
        }
        for (const { rt, role } of this.anchorsByState[id] || []) {
            if (role === 'headingOnline' && rt.anchor) {
                rt.anchor.headingOnline = !!state.val;
                this.writeAnchor(rt);
            }
        }
        const value = configNumber(state.val, NaN);
        if (!Number.isFinite(value)) {
            return;
        }
        for (const { rt, role } of this.anchorsByState[id] || []) {
            const anchor = rt.anchor;
            if (!anchor || role === 'headingOnline') {
                continue;
            }
            if (role === 'heading') {
                anchor.onHeading(value, state.ts || Date.now());
                this.writeAnchor(rt);
                continue;
            }
            if (role === 'depth') {
                const minDepth = anchor.state.minDepth;
                anchor.onDepth(value);
                if (minDepth !== anchor.state.minDepth) {
                    this.updateAnchorWatch(rt);
                    this.enqueue(rt, () => this.saveAnchor(rt));
                }
                this.writeAnchor(rt);
                continue;
            }
            const chain = anchor.state.chain;
            const onAnchor = this.watchOnAnchor(rt);
            const holding = anchor.state.holding;
            const event = anchor.onChain(value, state.ts || Date.now(), live ? rt.detector.lastFix : null);
            this.onAnchorEvent(rt, event, { before: chain, onAnchor, holding, live });
            if (rt.journalAnchorTimer && !event && chain !== anchor.state.chain) {
                // more chain: "anchored" waits until it stays
                this.planAnchorEntry(rt);
            }
            if (chain !== anchor.state.chain || event) {
                this.updateAnchorWatch(rt);
                this.enqueue(rt, () => this.saveAnchor(rt));
            }
            this.writeAnchor(rt);
        }
    }

    /** The `anchor.*` states: only the values that changed after rounding, without reading the DB */
    private writeAnchor(rt: ObjectRuntime): void {
        const anchor = rt.anchor;
        if (!anchor) {
            return;
        }
        const a = anchor.state;
        const reach = anchor.reach;
        const heading = anchor.headingAt(Date.now());
        const values: Record<string, ioBroker.StateValue> = {
            'anchor.chain': a.chain === null ? null : round(a.chain, 1),
            'anchor.depth': a.depth === null ? null : round(a.depth, 1),
            'anchor.heading': heading === null ? null : Math.round(heading) % 360,
            'anchor.latitude': a.lat === null ? null : round(a.lat, 7),
            'anchor.longitude': a.lon === null ? null : round(a.lon, 7),
            'anchor.reach': reach === null ? null : round(reach, 1),
            'anchor.gpsToBow': rt.settings.anchor.gpsToBow,
        };
        const changed = Object.entries(values).filter(([id, val]) => {
            const before = rt.anchorWritten[id];
            if (id === 'anchor.heading' && typeof before === 'number' && typeof val === 'number') {
                // a heading jitters by a degree: only a turn of 2° and more
                return Math.abs(((val - before + 540) % 360) - 180) >= 2;
            }
            return before !== val;
        });
        if (!changed.length) {
            return;
        }
        for (const [id, val] of changed) {
            rt.anchorWritten[id] = val;
        }
        this.enqueue(rt, async () => {
            for (const [id, val] of changed) {
                await this.setStateAsync(`${rt.id}.${id}`, val, true);
            }
        });
    }

    /**
     * The anchor went down, came up or was taken in to be set again
     *
     * - The watch starts when the anchor lies on the bottom (without a depth: when it was dropped), if `watchAuto` is
     *   set or the anchor ended the watch shortly before, and the trip ends there.
     * - It ends when the anchor comes up or hangs free again (it did not hold), and starts again at the next bottom.
     *   Also a watch around the boat (started by hand, the anchor position not known) ends so, if the chain was on
     *   the bottom before: taking it in means leaving.
     * - A chain counter that falls by many meters at once (a reset, a restarted script) ends nothing: a real anchor
     *   comes up step by step.
     *
     * @param rt the object
     * @param event what happened
     * @param context the chain before, the watch was around the anchor, a change now (not the start of the adapter)
     * @param context.before meters of chain before
     * @param context.onAnchor the watch was around the anchor
     * @param context.holding the chain was on the bottom before
     * @param context.live a change now, not the value read at the start
     */
    private onAnchorEvent(
        rt: ObjectRuntime,
        event: AnchorEvent,
        context: { before: number | null; onAnchor: boolean; holding: boolean; live: boolean },
    ): void {
        const a = rt.anchor?.state;
        if (!event || !a) {
            return;
        }
        this.journalAnchor(rt, event, context);
        const name = rt.config.name;
        const watch = rt.watch;
        const lang = this.systemLanguage;
        if (event === 'up' || event === 'lifted') {
            this.log.info(
                event === 'up'
                    ? `${name}: anchor up`
                    : `${name}: anchor off the bottom (chain ${a.chain} m${a.depth !== null ? `, depth ${a.depth} m` : ''}), it is set again`,
            );
            if (!watch.state.active || !(context.onAnchor || context.holding)) {
                return;
            }
            const step = context.before !== null && a.chain !== null ? context.before - a.chain : Infinity;
            if (context.live && step <= CHAIN_STEP_MAX) {
                this.endWatch(rt);
                rt.watchEndedByAnchor = Date.now();
                this.log.info(`${name}: watch ended by the anchor`);
                this.announce(
                    rt,
                    `${name}: ${text(lang, event === 'up' ? 'anchorWatchOff' : 'anchorWatchPaused')}`,
                    false,
                );
                this.enqueue(rt, () => this.writeWatch(rt, true));
            } else {
                this.log.warn(
                    `${name}: the chain counter fell from ${context.before ?? '?'} m to ${a.chain} m at once - the watch keeps running, switch it off by hand`,
                );
                this.announce(
                    rt,
                    `${name}: ${text(lang, 'chainJump', {
                        before: context.before === null ? '?' : this.formatNumber(context.before, 0),
                        after: this.formatNumber(a.chain ?? 0, 0),
                    })}`,
                    false,
                );
            }
            return;
        }
        this.log.info(
            `${name}: anchor ${event === 'bottom' ? 'on the bottom' : 'dropped'} at ${a.lat?.toFixed(6)}, ${a.lon?.toFixed(6)} (chain ${a.chain} m${a.depth !== null ? `, depth ${a.depth} m` : ''})`,
        );
        if (a.lat === null || a.lon === null) {
            return;
        }
        if (watch.state.active) {
            // the watch was started before the anchor went down
            watch.setCenter(a.lat, a.lon);
            this.enqueue(rt, () => this.writeWatch(rt));
            return;
        }
        // without a depth the chain never "reaches the bottom": the drop is the moment
        const settled = event === 'bottom' || a.depth === null;
        const resume = Date.now() - rt.watchEndedByAnchor < WATCH_RESUME_MS;
        if (!context.live || !settled || !(rt.config.watchAuto || resume)) {
            return;
        }
        rt.watchEndedByAnchor = 0;
        this.startWatch(rt, a.lat, a.lon);
        this.announce(rt, this.watchOnText(rt), false);
        this.enqueue(rt, () => this.writeWatch(rt, true));
        if (rt.detector.trip && !rt.detector.manual) {
            // at anchor the trip is over: not 30 minutes later, and also when the boat swings wider than the stop radius
            this.log.info(`${name}: trip ends at the anchor`);
            rt.detector.finish(Date.now());
        }
    }

    /** The center of the watch is the anchor, not the boat */
    private watchOnAnchor(rt: ObjectRuntime): boolean {
        const anchor = rt.anchor;
        const w = rt.watch.state;
        if (!anchor?.down || w.lat === null || w.lon === null) {
            return false;
        }
        return distance(w.lat, w.lon, anchor.state.lat as number, anchor.state.lon as number) < 1;
    }

    /** The chain or the depth changed: the radius of a running watch follows */
    private updateAnchorWatch(rt: ObjectRuntime): void {
        const watch = rt.watch;
        if (!rt.anchor || !watch?.state.active) {
            return;
        }
        const radius = rt.anchor.radius(this.watchOnAnchor(rt));
        if (radius !== null && radius !== watch.state.radius) {
            watch.setRadius(radius);
            this.log.info(`${rt.config.name}: watch radius ${radius} m ${this.anchorText(rt)}`);
            this.noteRadius(rt);
            this.enqueue(rt, () => this.writeWatch(rt));
        }
    }

    /** "from 30 m chain and 7.2 m depth" for the log */
    private anchorText(rt: ObjectRuntime): string {
        const a = rt.anchor?.state;
        if (!a) {
            return '';
        }
        const depth = a.minDepth ?? a.depth;
        return `from ${a.chain} m chain${depth !== null ? ` and ${round(depth, 1)} m depth` : ''}${this.watchOnAnchor(rt) ? ' around the anchor' : ' around the boat'}`;
    }

    private async saveAnchor(rt: ObjectRuntime): Promise<void> {
        if (rt.anchor) {
            await this.store.writeJson(`${rt.id}/anchor.json`, rt.anchor.state);
        }
    }

    /**
     * Starts the watch: around the anchor, if it is known, with the radius from the chain
     *
     * @param rt the object
     * @param lat the position of the object
     * @param lon the position of the object
     */
    private startWatch(rt: ObjectRuntime, lat: number, lon: number): void {
        const anchor = rt.anchor;
        let radius: number | undefined;
        if (anchor?.down) {
            lat = anchor.state.lat as number;
            lon = anchor.state.lon as number;
            radius = anchor.radius(true) ?? undefined;
        } else if (anchor) {
            radius = anchor.radius(false) ?? undefined;
        }
        this.stopWatchTimers(rt);
        rt.watch.activate(lat, lon, Date.now(), radius);
        rt.radiusNoted = rt.watch.state.radius;
        rt.watchTrack.start(rt.watch.state.since);
        const fix = rt.detector.lastFix;
        if (fix && Date.now() - fix.ts < 60_000) {
            this.recordWatchPosition(rt, fix);
        }
        this.log.info(
            `${rt.config.name}: watch started, radius ${rt.watch.state.radius} m${radius !== undefined ? ` ${this.anchorText(rt)}` : ''}`,
        );
    }

    /** Ends the watch, and with it the spoken alarm and a pending report of the radius */
    private endWatch(rt: ObjectRuntime): void {
        rt.watch.deactivate();
        this.stopWatchTimers(rt);
    }

    private stopWatchTimers(rt: ObjectRuntime): void {
        this.stopAlarmSpeech(rt);
        if (rt.radiusNoteTimer) {
            this.clearTimeout(rt.radiusNoteTimer);
            rt.radiusNoteTimer = undefined;
        }
    }

    /** "VitaNova: anchor watch on, radius 40 m" */
    private watchOnText(rt: ObjectRuntime): string {
        const key = rt.settings.type === 'boat' ? 'anchorWatchOn' : 'positionWatchOn';
        return `${rt.config.name}: ${text(this.systemLanguage, key, { radius: rt.watch.state.radius })}`;
    }

    /** "VitaNova: anchor watch off" */
    private watchOffText(rt: ObjectRuntime): string {
        const key = rt.settings.type === 'boat' ? 'anchorWatchEnded' : 'positionWatchEnded';
        return `${rt.config.name}: ${text(this.systemLanguage, key)}`;
    }

    /** "VitaNova: anchor watch radius now 45 m (30 m chain, depth 6.2 m)" */
    private radiusText(rt: ObjectRuntime): string {
        const lang = this.systemLanguage;
        const radius = rt.watch.state.radius;
        const a = rt.anchor?.state;
        let message: string;
        if (a && a.chain !== null && a.chain >= 1) {
            const depth = a.minDepth ?? a.depth;
            const chain = this.formatNumber(a.chain, 0);
            message =
                depth === null
                    ? text(lang, 'anchorRadius', { radius, chain })
                    : text(lang, 'anchorRadiusDepth', { radius, chain, depth: this.formatNumber(depth, 1) });
        } else {
            message = text(lang, 'watchRadius', { radius });
        }
        return `${rt.config.name}: ${message}`;
    }

    /**
     * The radius of a running watch changed: reported once it stays for a while, chain goes out meter by meter
     *
     * @param rt the object
     */
    private noteRadius(rt: ObjectRuntime): void {
        if (rt.radiusNoteTimer) {
            this.clearTimeout(rt.radiusNoteTimer);
        }
        rt.radiusNoteTimer = this.setTimeout(() => {
            rt.radiusNoteTimer = undefined;
            const watch = rt.watch.state;
            if (!watch.active || watch.radius === rt.radiusNoted) {
                return;
            }
            rt.radiusNoted = watch.radius;
            this.announce(rt, this.radiusText(rt), false);
        }, RADIUS_NOTE_MS);
    }

    /** "VitaNova: Anchor alarm! 63 m from the watch position (radius 50 m)" */
    private alarmText(rt: ObjectRuntime): string {
        const lang = this.systemLanguage;
        const watch = rt.watch.state;
        const title = text(lang, rt.settings.type === 'boat' ? 'anchorAlarm' : 'positionAlarm');
        const moving = watch.drift ? `, ${text(lang, 'movingAt', this.speedText(rt))}` : '';
        return `${rt.config.name}: ${title}! ${text(lang, 'alarmText', { distance: watch.distance ?? 0, radius: watch.radius })}${moving}`;
    }

    /** The speed of the watch in the unit of the object, for the texts */
    private speedText(rt: ObjectRuntime, lang = this.systemLanguage): { speed: string; unit: string } {
        const speed = rt.watch.state.speed;
        return {
            speed: speed === null ? '?' : this.formatNumber(fromMs(speed, rt.settings.speedUnit), 1, lang),
            unit: rt.settings.speedUnit,
        };
    }

    /** Seconds since the watch got its last position */
    private silentSeconds(rt: ObjectRuntime): number {
        const watch = rt.watch.state;
        return Math.round((Date.now() - (watch.lastFix ?? watch.since ?? Date.now())) / 1000);
    }

    /** "no position for 45 s" or "for 6 min" */
    private lateText(rt: ObjectRuntime): string {
        const seconds = this.silentSeconds(rt);
        return seconds < 120
            ? text(this.systemLanguage, 'signalLostSeconds', { seconds })
            : text(this.systemLanguage, 'signalLost', { minutes: Math.round(seconds / 60) });
    }

    /**
     * An alarm or a change of the watch: to the messenger (if `watchNotify`) and to the speech output (`watchSpeech`)
     *
     * @param rt the object
     * @param message the text
     * @param alarm an alarm or its end, not a change: spoken also with `watchSpeech` = alarms
     * @param loud with the volume of the alarms
     */
    private announce(rt: ObjectRuntime, message: string, alarm: boolean, loud = alarm): void {
        if (rt.config.watchNotify !== false) {
            this.sendNotification(message, rt.config.name);
        }
        this.speak(rt, message, alarm, loud);
    }

    /**
     * Writes the text to the states of the speech output
     *
     * @param rt the object
     * @param message the text
     * @param alarm an alarm or its end: spoken also with `watchSpeech` = alarms
     * @param loud with the volume of the alarms
     */
    private speak(rt: ObjectRuntime, message: string, alarm: boolean, loud = alarm): void {
        if (!shouldSpeak(rt.config.watchSpeech, alarm)) {
            return;
        }
        const ids = speechTargets(this.config.speechIds);
        if (!ids.length) {
            return;
        }
        const volume = loud ? configNumber(this.config.speechAlarmVolume, NaN) : NaN;
        const value = speechValue(message, volume);
        for (const id of ids) {
            this.setForeignStateAsync(id, value, false).catch(e =>
                this.log.warn(`${rt.config.name}: cannot speak with ${id}: ${(e as Error).message}`),
            );
        }
    }

    /** Speaks the alarm again and again, with the current distance, until it is acknowledged or the watch ends */
    private repeatAlarmSpeech(rt: ObjectRuntime): void {
        this.stopAlarmSpeech(rt);
        const interval = speechRepeatMs(configNumber(this.config.speechRepeatSeconds, SPEECH_REPEAT_DEFAULT));
        if (!interval || !shouldSpeak(rt.config.watchSpeech, true) || !speechTargets(this.config.speechIds).length) {
            return;
        }
        rt.alarmSpeechTimer = this.setInterval(() => {
            const watch = rt.watch.state;
            if (!watch.active || !watch.alarm) {
                this.stopAlarmSpeech(rt);
                return;
            }
            this.speak(rt, this.alarmText(rt), true);
        }, interval);
    }

    private stopAlarmSpeech(rt: ObjectRuntime): void {
        if (rt.alarmSpeechTimer) {
            this.clearInterval(rt.alarmSpeechTimer);
            rt.alarmSpeechTimer = undefined;
        }
    }

    private onFix(rt: ObjectRuntime, fix: Fix, source: SourceAssembler): void {
        if (this.unloading) {
            return;
        }
        if (!rt.fusion.accept(source)) {
            // a source with a better priority delivers fresh positions
            source.count('unused');
            return;
        }
        const now = Date.now();
        // a source with a wrong clock must not create trips in the future
        if (fix.ts > now + 60000) {
            fix.ts = now;
        }
        const result = rt.detector.processFix(fix, now);
        source.count(result);
        if (result !== 'accepted') {
            this.log.debug(`${rt.config.name}: position of ${fix.source} ignored (${result})`);
        } else if (rt.watch.state.active) {
            this.recordWatchPosition(rt, fix);
            for (const event of rt.watch.handleFix(fix, now)) {
                this.onWatchEvent(rt, event);
            }
        }
        if (now - rt.lastLive >= this.liveIntervalMs) {
            rt.lastLive = now;
            this.enqueue(rt, () => this.writeLive(rt));
        }
    }

    private onIgnition(rt: ObjectRuntime, on: boolean, ts: number, source: SourceAssembler): void {
        if (this.unloading || rt.fusion.ignition()?.source !== source) {
            return;
        }
        const now = Date.now();
        const before = rt.detector.ignition;
        rt.detector.setIgnition(on, Math.min(ts, now), now);
        rt.lastLive = now;
        // unknown before and off now says nothing
        if (rt.journal && rt.config.journalEngine !== false && before !== on && (before !== null || on)) {
            this.enqueue(rt, async () => {
                await this.addJournalEntry(rt, on ? 'engineOn' : 'engineOff', { tripStart: rt.detector.trip?.start });
            });
        }
        if (on && rt.settings.type === 'car' && rt.watch.state.active) {
            // the owner drives away; a car moved without the ignition still gives the alarm
            this.log.info(`${rt.config.name}: watch ended by the ignition`);
            this.endWatch(rt);
            this.announce(rt, `${rt.config.name}: ${text(this.systemLanguage, 'watchEndedIgnition')}`, false);
        }
        this.enqueue(rt, () => this.writeLive(rt));
    }

    private onMeterState(id: string, state: ioBroker.State | null | undefined): void {
        if (!state) {
            return;
        }
        const value = configNumber(state.val, NaN);
        if (!Number.isFinite(value)) {
            return;
        }
        for (const rt of this.metersByState[id] || []) {
            rt.meter?.update(value, state.ts || Date.now());
        }
    }

    private onWatchEvent(rt: ObjectRuntime, event: Exclude<WatchEvent, null>): void {
        const lang = this.systemLanguage;
        const { speed, unit } = this.speedText(rt, 'en');
        const logText = `${rt.config.name}: ${watchLogText(event, rt.watch.state, {
            boat: rt.settings.type === 'boat',
            speed: `${speed} ${unit}`,
            silentSeconds: this.silentSeconds(rt),
        })}`;
        let message: string;
        if (event === 'alarm') {
            message = this.alarmText(rt);
            this.log.warn(logText);
            this.announce(rt, message, true);
            this.repeatAlarmSpeech(rt);
        } else if (event === 'alarmEnd') {
            const watch = rt.watch.state;
            const title = text(lang, rt.settings.type === 'boat' ? 'anchorAlarm' : 'positionAlarm');
            message = `${rt.config.name}: ${title} ${text(lang, 'alarmOver', { distance: watch.distance ?? 0, radius: watch.radius })}`;
            this.log.info(logText);
            this.stopAlarmSpeech(rt);
            // spoken like the alarm, but not as loud
            this.announce(rt, message, true, false);
        } else if (event === 'warning' || event === 'drift' || event === 'signalWarning') {
            const watch = rt.watch.state;
            const title = text(lang, rt.settings.type === 'boat' ? 'anchorWarning' : 'positionWarning');
            const what =
                event === 'warning'
                    ? text(lang, 'warningText', { distance: watch.distance ?? 0, radius: watch.radius })
                    : event === 'drift'
                      ? text(lang, 'driftText', { ...this.speedText(rt), seconds: DRIFT_SECONDS })
                      : this.lateText(rt);
            message = `${rt.config.name}: ${title}! ${what}`;
            this.log.warn(logText);
            // a warning: spoken like an alarm, but not as loud and only once
            this.announce(rt, message, true, false);
        } else if (event === 'warningEnd' || event === 'driftEnd') {
            const watch = rt.watch.state;
            const title = text(lang, rt.settings.type === 'boat' ? 'anchorWarning' : 'positionWarning');
            const what =
                event === 'warningEnd'
                    ? text(lang, 'warningOver', { distance: watch.distance ?? 0 })
                    : text(lang, 'driftOver');
            message = `${rt.config.name}: ${title} ${what}`;
            this.log.info(logText);
            this.announce(rt, message, false);
        } else if (event === 'signalLost') {
            message = `${rt.config.name}: ${this.lateText(rt)}`;
            this.log.warn(logText);
            // spoken once: it cannot be acknowledged, it ends only when positions come again
            this.announce(rt, message, true);
        } else {
            message = `${rt.config.name}: ${text(lang, 'signalBack')}`;
            this.log.info(logText);
            this.announce(rt, message, false);
        }
        this.enqueue(rt, () => this.writeWatch(rt));
    }

    private onTick(): void {
        const now = Date.now();
        for (const rt of Object.values(this.runtimes)) {
            rt.detector.tick(now);
            const watchEvent = rt.watch.tick(now);
            if (watchEvent) {
                this.onWatchEvent(rt, watchEvent);
            }
            const active = !!rt.detector.trip;
            if (now - rt.lastLive >= (active ? this.liveIntervalMs : IDLE_LIVE_MS)) {
                rt.lastLive = now;
                this.enqueue(rt, () => this.writeLive(rt));
            }
            if (rt.anchor) {
                // a heading that stopped coming is taken back
                this.writeAnchor(rt);
            }
            if (rt.watchTrack.dirty && now - rt.watchTrackSaved >= WATCH_TRACK_SAVE_MS) {
                this.enqueue(rt, () => this.saveWatchTrack(rt));
            }
            if (active && now - rt.lastCheckpoint >= CHECKPOINT_MS) {
                this.enqueue(rt, () => this.saveCheckpoint(rt));
            }
            this.journalUnderway(rt, now);
        }
    }

    private async onStateChange(id: string, state: ioBroker.State | null | undefined): Promise<void> {
        if (!state || this.unloading) {
            return;
        }
        if (id.startsWith(`${this.namespace}.`)) {
            if (!state.ack) {
                await this.onControl(id.substring(this.namespace.length + 1), state);
            }
            return;
        }
        const value = this.foreignValue(id, state);
        if (!value) {
            return;
        }
        const sources = this.sourcesByState[id];
        if (sources) {
            for (const source of sources) {
                source.onStateChange(id, value);
            }
        }
        if (this.metersByState[id]) {
            this.onMeterState(id, value);
        }
        if (this.anchorsByState[id]) {
            this.onAnchorState(id, value, true);
        }
    }

    /**
     * A foreign state of the sources, the meters and the anchor, or null if it is a command its adapter did not confirm
     *
     * @param id state ID
     * @param state the state as read or changed
     */
    private foreignValue(id: string, state: ioBroker.State | null | undefined): ioBroker.State | null {
        if (!state) {
            return null;
        }
        if (this.foreignValues.isValue(id, state)) {
            return state;
        }
        if (!this.ignoredCommands.has(id)) {
            this.ignoredCommands.add(id);
            this.log.info(`${id}: values that are not confirmed by its adapter (ack = false) are ignored`);
        }
        return null;
    }

    private async onControl(id: string, state: ioBroker.State): Promise<void> {
        const match = id.match(/^(.+)\.(control|lastTrip|watch|journal)\.([a-zA-Z]+)$/);
        const rt = match ? this.runtimes[match[1]] : null;
        if (!match || !rt) {
            return;
        }
        const [, , channel, name] = match;
        const now = Date.now();
        const isOn = state.val === true || state.val === 'true' || state.val === 1 || state.val === 'on';

        if (channel === 'watch') {
            this.onWatchControl(rt, name, state, isOn);
            return;
        }
        if (channel === 'journal') {
            this.onJournalControl(rt, name, state);
            return;
        }
        if (channel === 'lastTrip') {
            if ((LOGBOOK_FIELDS as readonly string[]).includes(name)) {
                const last = rt.trips[rt.trips.length - 1];
                if (last) {
                    this.enqueue(rt, async () => {
                        try {
                            await this.updateTrip(rt, last.id, { [name]: state.val }, 'state');
                        } catch (e) {
                            this.log.warn(`${rt.config.name}: ${e.message}`);
                            await this.writeLastTrip(rt, last);
                        }
                    });
                }
            }
            return;
        }
        switch (name) {
            case 'manualTrip':
                rt.detector.setManual(isOn, now);
                await this.setStateAsync(id, rt.detector.manual, true);
                break;
            case 'endTrip':
                rt.detector.finish(now);
                await this.setStateAsync(id, false, true);
                await this.setStateAsync(`${rt.id}.control.manualTrip`, false, true);
                break;
            case 'category': {
                // for the running trip, or the next one
                const category = normalizeCategory(state.val);
                if (!category && state.val !== '' && state.val !== null) {
                    this.log.warn(`${rt.config.name}: invalid category "${String(state.val)}"`);
                }
                await this.setStateAsync(id, category ?? '', true);
                return;
            }
            case 'purpose':
            case 'partner':
            case 'driver':
                await this.setStateAsync(id, typeof state.val === 'string' ? state.val.trim() : '', true);
                return;
            default:
                return;
        }
        rt.lastLive = now;
        this.enqueue(rt, () => this.writeLive(rt));
    }

    private onWatchControl(rt: ObjectRuntime, name: string, state: ioBroker.State, isOn: boolean): void {
        const watch = rt.watch;
        const number = configNumber(state.val, NaN);
        switch (name) {
            case 'active':
                if (isOn) {
                    // the last position, else the one set before by hand
                    const fix = rt.detector.lastFix;
                    const lat = fix?.lat ?? watch.state.lat;
                    const lon = fix?.lon ?? watch.state.lon;
                    if (lat === null || lon === null) {
                        this.log.warn(`${rt.config.name}: no position yet, the watch cannot start`);
                        break;
                    }
                    this.startWatch(rt, lat, lon);
                    this.announce(rt, this.watchOnText(rt), false);
                } else if (watch.state.active) {
                    this.endWatch(rt);
                    this.log.info(`${rt.config.name}: watch ended`);
                    this.announce(rt, this.watchOffText(rt), false);
                }
                break;
            case 'latitude':
            case 'longitude':
                if (Number.isFinite(number)) {
                    const lat = name === 'latitude' ? number : watch.state.lat;
                    const lon = name === 'longitude' ? number : watch.state.lon;
                    if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
                        watch.setCenter(lat, lon);
                        if (rt.anchor) {
                            // with chain out this is the real position of the anchor: the radius is the one around it
                            rt.anchor.setPosition(lat, lon, Date.now());
                            this.updateAnchorWatch(rt);
                            this.enqueue(rt, () => this.saveAnchor(rt));
                        }
                    } else if (lat !== null && lon === null) {
                        watch.state.lat = lat;
                    } else if (lon !== null && lat === null) {
                        watch.state.lon = lon;
                    }
                }
                break;
            case 'radius':
                if (number > 0) {
                    watch.setRadius(number);
                    if (watch.state.active) {
                        this.noteRadius(rt);
                    }
                }
                break;
            // the button, or `watch.alarm` = false as in older versions
            case 'acknowledge':
            case 'alarm':
                if (name === 'acknowledge' ? isOn : !isOn) {
                    const wasAlarm = watch.state.alarm;
                    watch.acknowledge();
                    this.stopAlarmSpeech(rt);
                    if (wasAlarm && watch.state.active) {
                        this.log.info(`${rt.config.name}: alarm acknowledged`);
                        this.announce(
                            rt,
                            `${rt.config.name}: ${text(this.systemLanguage, 'alarmAcknowledged')}`,
                            false,
                        );
                    }
                }
                if (name === 'acknowledge') {
                    this.enqueue(rt, async () => {
                        await this.setStateAsync(`${rt.id}.watch.acknowledge`, false, true);
                    });
                }
                break;
            default:
                return;
        }
        this.enqueue(rt, () => this.writeWatch(rt, true));
    }

    // ------------------------------------------------------------------ objects

    private async createObjectStates(rt: ObjectRuntime): Promise<void> {
        const unit = rt.settings.unit;
        const speedUnit = rt.settings.speedUnit;
        const consumptionUnit = rt.config.consumptionUnit || 'l';
        const currency = this.config.currency || '€';
        const withConsumption = this.withConsumption(rt);
        const measured = !!rt.meter;
        const boat = rt.settings.type === 'boat';

        await this.extendObjectAsync(rt.id, {
            type: 'device',
            common: { name: rt.config.name },
            native: { type: rt.settings.type },
        });
        const channels: Record<string, string> = {
            live: 'Current trip',
            lastTrip: 'Last trip',
            stats: 'Statistics',
            control: 'Control',
            watch: boat ? 'Anchor watch' : 'Position watch',
        };
        if (boat) {
            channels.anchor = 'Anchor';
        }
        if (rt.config.logbook) {
            channels.logbook = 'Logbook';
        }
        if (rt.config.journal) {
            channels.journal = 'Journal';
        }
        for (const [channel, name] of Object.entries(channels)) {
            await this.extendObjectAsync(`${rt.id}.${channel}`, { type: 'channel', common: { name }, native: {} });
        }
        const periodNames: Record<string, string> = {
            today: 'Today',
            week: 'This week',
            month: 'This month',
            year: 'This year',
            total: 'Total',
        };

        const states: Record<string, StateDefinition> = {
            'live.active': { name: 'Trip is running', type: 'boolean', role: 'indicator' },
            'live.start': { name: 'Start of the trip', type: 'number', role: 'date.start' },
            'live.distance': { name: 'Distance', type: 'number', role: 'value.distance', unit },
            'live.duration': { name: 'Duration', type: 'number', role: 'value.interval', unit: 's' },
            'live.speed': { name: 'Speed', type: 'number', role: 'value.speed', unit: speedUnit },
            'live.maxSpeed': { name: 'Max. speed', type: 'number', role: 'value.speed', unit: speedUnit },
            'live.avgSpeed': { name: 'Average speed', type: 'number', role: 'value.speed', unit: speedUnit },
            'live.latitude': { name: 'Latitude', type: 'number', role: 'value.gps.latitude', unit: '°' },
            'live.longitude': { name: 'Longitude', type: 'number', role: 'value.gps.longitude', unit: '°' },
            'live.position': { name: 'Position (lat;lon)', type: 'string', role: 'value.gps' },
            'live.place': { name: 'Current place', type: 'string', role: 'text' },
            'live.source': { name: 'Used source', type: 'string', role: 'text' },
            'live.ignition': { name: 'Ignition / engine', type: 'boolean', role: 'indicator' },
            'live.lastPosition': { name: 'Time of the last position', type: 'number', role: 'date' },
            'lastTrip.id': { name: 'ID', type: 'string', role: 'text' },
            'lastTrip.start': { name: 'Start', type: 'number', role: 'date.start' },
            'lastTrip.end': { name: 'End', type: 'number', role: 'date.end' },
            'lastTrip.from': { name: 'From', type: 'string', role: 'text' },
            'lastTrip.to': { name: 'To', type: 'string', role: 'text' },
            'lastTrip.distance': { name: 'Distance', type: 'number', role: 'value.distance', unit },
            'lastTrip.duration': { name: 'Duration', type: 'number', role: 'value.interval', unit: 's' },
            'lastTrip.movingTime': { name: 'Moving time', type: 'number', role: 'value.interval', unit: 's' },
            'lastTrip.avgSpeed': { name: 'Average speed', type: 'number', role: 'value.speed', unit: speedUnit },
            'lastTrip.maxSpeed': { name: 'Max. speed', type: 'number', role: 'value.speed', unit: speedUnit },
            'lastTrip.stops': { name: 'Stops', type: 'number', role: 'value' },
            'lastTrip.elevationGain': { name: 'Elevation gain', type: 'number', role: 'value', unit: 'm' },
            'lastTrip.summary': { name: 'Summary', type: 'string', role: 'text' },
            'lastTrip.json': { name: 'Trip as JSON', type: 'string', role: 'json' },
            'lastTrip.gpx': { name: 'GPX file', type: 'string', role: 'url' },
            'control.manualTrip': { name: 'Manual trip', type: 'boolean', role: 'switch', write: true },
            'control.endTrip': { name: 'End the trip now', type: 'boolean', role: 'button', write: true, read: false },
            'watch.active': { name: 'Watch is active', type: 'boolean', role: 'switch', write: true, def: false },
            // set by the adapter and by hand (e.g. the real position of the anchor): a level, not a GPS reading
            'watch.latitude': {
                name: 'Latitude of the watched position',
                type: 'number',
                role: 'level',
                unit: '°',
                min: -90,
                max: 90,
                write: true,
            },
            'watch.longitude': {
                name: 'Longitude of the watched position',
                type: 'number',
                role: 'level',
                unit: '°',
                min: -180,
                max: 180,
                write: true,
            },
            'watch.radius': { name: 'Alarm radius', type: 'number', role: 'level', unit: 'm', write: true, min: 5 },
            'watch.distance': {
                name: 'Distance from the watched position',
                type: 'number',
                role: 'value.distance',
                unit: 'm',
            },
            'watch.maxDistance': {
                name: boat ? 'Swing circle (farthest position)' : 'Farthest position',
                type: 'number',
                role: 'value.distance',
                unit: 'm',
            },
            'watch.alarm': { name: 'Alarm', type: 'boolean', role: 'indicator.alarm', def: false },
            'watch.acknowledge': {
                name: 'Acknowledge the alarm',
                type: 'boolean',
                role: 'button',
                write: true,
                read: false,
            },
            'watch.signalLost': { name: 'No positions any more', type: 'boolean', role: 'indicator.alarm', def: false },
            'watch.signalWarning': {
                name: 'Positions are late (half the time of the alarm)',
                type: 'boolean',
                role: 'indicator.alarm',
                def: false,
            },
            'watch.warning': {
                name: 'Pre-warning: close to the edge of the circle',
                type: 'boolean',
                role: 'indicator.alarm',
                def: false,
            },
            'watch.warningRadius': {
                name: 'Distance from the watched position where the pre-warning starts',
                type: 'number',
                role: 'value.distance',
                unit: 'm',
            },
            'watch.drift': {
                name: boat ? 'Moving: the anchor may drag' : 'Moving',
                type: 'boolean',
                role: 'indicator.alarm',
                def: false,
            },
            'watch.since': { name: 'Watching since', type: 'number', role: 'date' },
        };
        if (boat) {
            states['lastTrip.sailDistance'] = {
                name: 'Distance under sail',
                type: 'number',
                role: 'value.distance',
                unit,
            };
            states['lastTrip.sailShare'] = { name: 'Share under sail', type: 'number', role: 'value', unit: '%' };
            // filled with a chain counter (and depth and heading) - for the anchor widget
            states['anchor.chain'] = { name: 'Chain out', type: 'number', role: 'value.distance', unit: 'm' };
            states['anchor.depth'] = { name: 'Depth', type: 'number', role: 'value.distance', unit: 'm' };
            states['anchor.heading'] = { name: 'Heading', type: 'number', role: 'value.direction', unit: '°' };
            states['anchor.latitude'] = {
                name: 'Latitude of the anchor',
                type: 'number',
                role: 'value.gps.latitude',
                unit: '°',
            };
            states['anchor.longitude'] = {
                name: 'Longitude of the anchor',
                type: 'number',
                role: 'value.gps.longitude',
                unit: '°',
            };
            states['anchor.reach'] = {
                name: 'Reach of the chain from the anchor to the bow',
                type: 'number',
                role: 'value.distance',
                unit: 'm',
            };
            states['anchor.gpsToBow'] = { name: 'Bow roller to GPS antenna', type: 'number', role: 'value', unit: 'm' };
        }
        if (rt.config.journal) {
            states['journal.last'] = { name: 'Last entry of the journal', type: 'string', role: 'json' };
            states['journal.lastText'] = { name: 'Last entry of the journal as text', type: 'string', role: 'text' };
            states['journal.entry'] = {
                name: 'Write a text: a new entry with this comment',
                type: 'string',
                role: 'text',
                write: true,
            };
            states['journal.comment'] = {
                name: 'Comment of the last entry',
                type: 'string',
                role: 'text',
                write: true,
            };
        }
        if (rt.config.logbook) {
            const categoryStates = { '': '---', private: 'private', business: 'business', commute: 'commute' };
            const text = (name: string, write = true): StateDefinition => ({
                name,
                type: 'string',
                role: 'text',
                write,
            });
            states['control.category'] = {
                ...text('Category of the running or next trip'),
                states: categoryStates,
            };
            states['control.purpose'] = text('Purpose of the running or next trip');
            states['control.partner'] = text('Business partner of the running or next trip');
            states['control.driver'] = text('Driver');
            states['lastTrip.category'] = { ...text('Category'), states: categoryStates };
            states['lastTrip.purpose'] = text('Purpose');
            states['lastTrip.partner'] = text('Business partner');
            states['lastTrip.driver'] = text('Driver');
            states['lastTrip.odometerEnd'] = { name: 'Odometer at the end', type: 'number', role: 'value', unit };
            states['logbook.csv'] = { name: 'Logbook of this year (CSV)', type: 'string', role: 'url' };
            states['logbook.changes'] = { name: 'Changes of this year (CSV)', type: 'string', role: 'url' };
        }
        if (this.home) {
            states['live.distanceHome'] = {
                name: `Distance to ${this.home.name}`,
                type: 'number',
                role: 'value.distance',
                unit,
            };
        }
        if (withConsumption) {
            states['live.consumption'] = {
                name: measured ? 'Consumption (measured)' : 'Consumption (estimated)',
                type: 'number',
                role: 'value',
                unit: consumptionUnit,
            };
            states['lastTrip.consumption'] = {
                name: 'Consumption',
                type: 'number',
                role: 'value',
                unit: consumptionUnit,
            };
            states['lastTrip.cost'] = { name: 'Cost', type: 'number', role: 'value', unit: currency };
            states['lastTrip.co2'] = { name: 'CO₂', type: 'number', role: 'value', unit: 'kg' };
        }
        for (const period of PERIODS) {
            await this.extendObjectAsync(`${rt.id}.stats.${period}`, {
                type: 'channel',
                common: { name: periodNames[period] },
                native: {},
            });
            const prefix = `stats.${period}`;
            states[`${prefix}.distance`] = { name: 'Distance', type: 'number', role: 'value.distance', unit };
            states[`${prefix}.trips`] = { name: 'Trips', type: 'number', role: 'value' };
            states[`${prefix}.duration`] = { name: 'Duration', type: 'number', role: 'value', unit: 'h' };
            states[`${prefix}.movingTime`] = { name: 'Moving time', type: 'number', role: 'value', unit: 'h' };
            states[`${prefix}.engineTime`] = { name: 'Engine hours', type: 'number', role: 'value', unit: 'h' };
            states[`${prefix}.longestTrip`] = { name: 'Longest trip', type: 'number', role: 'value.distance', unit };
            states[`${prefix}.maxSpeed`] = {
                name: 'Max. speed',
                type: 'number',
                role: 'value.speed',
                unit: speedUnit,
            };
            if (boat) {
                states[`${prefix}.sailDistance`] = {
                    name: 'Distance under sail',
                    type: 'number',
                    role: 'value.distance',
                    unit,
                };
                states[`${prefix}.sailShare`] = { name: 'Share under sail', type: 'number', role: 'value', unit: '%' };
            }
            if (withConsumption) {
                states[`${prefix}.consumption`] = {
                    name: 'Consumption',
                    type: 'number',
                    role: 'value',
                    unit: consumptionUnit,
                };
                states[`${prefix}.cost`] = { name: 'Cost', type: 'number', role: 'value', unit: currency };
                states[`${prefix}.co2`] = { name: 'CO₂', type: 'number', role: 'value', unit: 'kg' };
            }
        }

        for (const [id, common] of Object.entries(states)) {
            await this.extendObjectAsync(`${rt.id}.${id}`, {
                type: 'state',
                common: { read: true, write: false, ...common },
                native: {},
            });
        }
    }

    // ------------------------------------------------------------------ states

    private async setValues(rt: ObjectRuntime, values: Record<string, ioBroker.StateValue>): Promise<void> {
        for (const [id, val] of Object.entries(values)) {
            await this.setStateChangedAsync(`${rt.id}.${id}`, val, true);
        }
    }

    private async writeLive(rt: ObjectRuntime): Promise<void> {
        const now = Date.now();
        const live = rt.detector.live(now);
        const meters = METERS_PER_UNIT[rt.settings.unit];
        const speedUnit = rt.settings.speedUnit;
        const values: Record<string, ioBroker.StateValue> = {
            'live.active': live.active,
            'live.start': live.start,
            'live.distance': round(live.distance / meters, 2),
            'live.duration': Math.round(live.duration / 1000),
            'live.speed': round(fromMs(live.speed, speedUnit), 1),
            'live.maxSpeed': round(fromMs(live.maxSpeed, speedUnit), 1),
            'live.avgSpeed': round(fromMs(live.avgSpeed, speedUnit), 1),
            'live.source': rt.fusion?.activeSource?.source.label ?? '',
            'live.ignition': rt.detector.ignition,
            'live.lastPosition': rt.detector.lastFix?.ts ?? null,
        };
        if (live.lat !== null && live.lon !== null) {
            values['live.latitude'] = round(live.lat, 7);
            values['live.longitude'] = round(live.lon, 7);
            values['live.position'] = `${round(live.lat, 7)};${round(live.lon, 7)}`;
            values['live.place'] = findPlace(this.places, live.lat, live.lon)?.name ?? '';
            if (this.home) {
                values['live.distanceHome'] = round(
                    distance(this.home.lat, this.home.lon, live.lat, live.lon) / meters,
                    2,
                );
            }
        }
        if (this.withConsumption(rt)) {
            const trip = rt.detector.trip;
            let consumption = 0;
            if (trip && rt.meter) {
                consumption = rt.meter.current(now);
            } else if (trip) {
                consumption =
                    this.consumptionOf(rt, trip.distance, trip.engineTime || live.duration, live.duration) ?? 0;
            }
            values['live.consumption'] = round(consumption, 2);
        }
        await this.setValues(rt, values);
        await this.writeWatch(rt);
    }

    /** The watch states; `force` writes also the unchanged ones */
    private async writeWatch(rt: ObjectRuntime, force = false): Promise<void> {
        const watch = rt.watch?.state;
        if (!watch) {
            return;
        }
        const values: Record<string, ioBroker.StateValue> = {
            'watch.active': watch.active,
            'watch.latitude': watch.lat === null ? null : round(watch.lat, 7),
            'watch.longitude': watch.lon === null ? null : round(watch.lon, 7),
            'watch.radius': watch.radius,
            'watch.distance': watch.active ? watch.distance : null,
            'watch.maxDistance': watch.maxDistance,
            'watch.alarm': watch.alarm,
            'watch.signalLost': watch.signalLost,
            'watch.signalWarning': watch.active && watch.signalWarning,
            'watch.warning': watch.active && watch.warning,
            'watch.warningRadius': rt.watch.warningRadius,
            'watch.drift': watch.active && watch.drift,
            'watch.since': watch.since,
        };
        for (const [id, val] of Object.entries(values)) {
            if (force) {
                await this.setStateAsync(`${rt.id}.${id}`, val, true);
            } else {
                await this.setStateChangedAsync(`${rt.id}.${id}`, val, true);
            }
        }
    }

    private withConsumption(rt: ObjectRuntime): boolean {
        const mode = rt.config.consumptionMode;
        return mode === 'distance' || mode === 'hours' || !!rt.meter;
    }

    private async writeLastTrip(rt: ObjectRuntime, summary: TripSummary): Promise<void> {
        const meters = METERS_PER_UNIT[rt.settings.unit];
        const speedUnit = rt.settings.speedUnit;
        const values: Record<string, ioBroker.StateValue> = {
            'lastTrip.id': summary.id,
            'lastTrip.start': summary.start,
            'lastTrip.end': summary.end,
            'lastTrip.from': summary.from ?? '',
            'lastTrip.to': summary.to ?? '',
            'lastTrip.distance': round(summary.distance / meters, 2),
            'lastTrip.duration': Math.round(summary.duration),
            'lastTrip.movingTime': Math.round(summary.movingTime),
            'lastTrip.avgSpeed': round(fromMs(summary.avgSpeed, speedUnit), 1),
            'lastTrip.maxSpeed': round(fromMs(summary.maxSpeed, speedUnit), 1),
            'lastTrip.stops': summary.stops.length,
            'lastTrip.elevationGain': summary.elevationGain ?? null,
            'lastTrip.summary': this.summaryText(rt, summary),
            'lastTrip.json': JSON.stringify(summary),
            'lastTrip.gpx': summary.track ? `/${this.namespace}/${TripStore.trackPath(rt.id, summary, 'gpx')}` : '',
        };
        if (this.withConsumption(rt)) {
            values['lastTrip.consumption'] = summary.consumption ?? null;
            values['lastTrip.cost'] = summary.cost ?? null;
            values['lastTrip.co2'] = summary.co2 ?? null;
        }
        if (rt.settings.type === 'boat') {
            values['lastTrip.sailDistance'] =
                summary.sailDistance === undefined ? null : round(summary.sailDistance / meters, 2);
            values['lastTrip.sailShare'] =
                summary.sailDistance === undefined || !summary.distance
                    ? null
                    : Math.round((summary.sailDistance / summary.distance) * 100);
        }
        if (rt.config.logbook) {
            values['lastTrip.category'] = summary.category ?? '';
            values['lastTrip.purpose'] = summary.purpose ?? '';
            values['lastTrip.partner'] = summary.partner ?? '';
            values['lastTrip.driver'] = summary.driver ?? '';
            values['lastTrip.odometerEnd'] = summary.odometerEnd ?? null;
        }
        await this.setValues(rt, values);
    }

    private async writeStats(rt: ObjectRuntime): Promise<void> {
        const now = new Date();
        const meters = METERS_PER_UNIT[rt.settings.unit];
        const speedUnit = rt.settings.speedUnit;
        const withConsumption = this.withConsumption(rt);
        for (const period of PERIODS) {
            const stats = aggregate(rt.trips, periodStart(period, now));
            const prefix = `stats.${period}`;
            const values: Record<string, ioBroker.StateValue> = {
                [`${prefix}.distance`]: round(stats.distance / meters, 2),
                [`${prefix}.trips`]: stats.trips,
                [`${prefix}.duration`]: round(stats.duration / 3600, 2),
                [`${prefix}.movingTime`]: round(stats.movingTime / 3600, 2),
                [`${prefix}.engineTime`]: round(stats.engineTime / 3600, 2),
                [`${prefix}.longestTrip`]: round(stats.longestTrip / meters, 2),
                [`${prefix}.maxSpeed`]: round(fromMs(stats.maxSpeed, speedUnit), 1),
            };
            if (withConsumption) {
                values[`${prefix}.consumption`] = round(stats.consumption, 2);
                values[`${prefix}.cost`] = round(stats.cost, 2);
                values[`${prefix}.co2`] = round(stats.co2, 1);
            }
            if (rt.settings.type === 'boat') {
                values[`${prefix}.sailDistance`] = round(stats.sailDistance / meters, 2);
                values[`${prefix}.sailShare`] = stats.sailBase
                    ? Math.round((stats.sailDistance / stats.sailBase) * 100)
                    : null;
            }
            await this.setValues(rt, values);
        }
    }

    // ------------------------------------------------------------------ trips

    /**
     * Consumption of a trip
     *
     * @param rt the object
     * @param meters distance
     * @param engineMs time with the engine on
     * @param movingMs fallback if the engine time is unknown
     */
    private consumptionOf(rt: ObjectRuntime, meters: number, engineMs: number, movingMs: number): number | null {
        const value = configNumber(rt.config.consumption, 0);
        if (value <= 0) {
            return null;
        }
        if (rt.config.consumptionMode === 'distance') {
            return (meters / METERS_PER_UNIT[rt.settings.unit] / 100) * value;
        }
        if (rt.config.consumptionMode === 'hours') {
            return ((engineMs > 0 ? engineMs : movingMs) / 3600000) * value;
        }
        return null;
    }

    private async placeName(lat: number, lon: number): Promise<string | undefined> {
        const place = findPlace(this.places, lat, lon);
        if (place) {
            return place.name;
        }
        // positions in privacy zones are never sent to the geocoder
        if (this.geocoder && !isPrivate(this.places, lat, lon)) {
            return (await this.geocoder.reverse(lat, lon)) ?? undefined;
        }
        return undefined;
    }

    /**
     * Trips whose places were named in Greek (before the geocoder asked for English after the language of the
     * system): asked again, or written in Latin letters. Runs in the background, the geocoder asks once a second
     *
     * @param rt the object
     */
    private async relabelTrips(rt: ObjectRuntime): Promise<void> {
        const geocoder = this.geocoder;
        if (!geocoder) {
            return;
        }
        const years = new Set<number>();
        let count = 0;
        for (const trip of [...rt.trips]) {
            const ends = [
                ['from', trip.startLat, trip.startLon],
                ['to', trip.endLat, trip.endLon],
            ] as const;
            for (const [field, lat, lon] of ends) {
                const name = trip[field];
                if (this.unloading || !name || !hasGreek(name)) {
                    continue;
                }
                const asked = lat !== null && lon !== null ? await this.placeName(lat, lon) : undefined;
                const better = asked ?? geocoder.readable(name);
                if (better && better !== name) {
                    trip[field] = better;
                    years.add(new Date(trip.start).getFullYear());
                    count++;
                }
            }
        }
        if (!count || this.unloading) {
            return;
        }
        this.log.info(`${rt.config.name}: ${count} place names of trips in Latin letters`);
        this.enqueue(rt, async () => {
            for (const year of years) {
                await this.store.saveYear(rt.id, year, rt.trips);
                if (rt.config.logbook) {
                    await this.writeLogbookFiles(rt, year);
                }
            }
            const last = rt.trips[rt.trips.length - 1];
            if (last) {
                await this.writeLastTrip(rt, last);
            }
            await this.saveGeocache();
        });
    }

    private async buildSummary(
        rt: ObjectRuntime,
        trip: FinishedTrip,
        measured: number | null,
        odometerStart: number | null,
    ): Promise<TripSummary> {
        const first = trip.points[0];
        const last = trip.points[trip.points.length - 1];
        const duration = Math.max(0, (trip.end - trip.start) / 1000);
        const movingTime = trip.movingTime / 1000;
        const coordinate = (point: TrackPoint | undefined, key: 'lat' | 'lon'): number | null =>
            point && !isPrivate(this.places, point.lat, point.lon) ? round(point[key], 6) : null;

        const stops: SummaryStop[] = [];
        for (const stop of trip.stops) {
            const privateStop = !!isPrivate(this.places, stop.lat, stop.lon);
            const item: SummaryStop = {
                start: stop.start,
                end: stop.end,
                lat: privateStop ? null : round(stop.lat, 6),
                lon: privateStop ? null : round(stop.lon, 6),
            };
            const place = findPlace(this.places, stop.lat, stop.lon);
            if (place) {
                item.place = place.name;
            }
            stops.push(item);
        }

        const summary: TripSummary = {
            id: tripId(trip.start),
            object: rt.config.name,
            start: trip.start,
            end: trip.end,
            duration: Math.round(duration),
            movingTime: Math.round(movingTime),
            distance: Math.round(trip.distance),
            avgSpeed: movingTime > 0 ? round(trip.distance / movingTime, 2) : 0,
            maxSpeed: round(trip.maxSpeed, 2),
            startLat: coordinate(first, 'lat'),
            startLon: coordinate(first, 'lon'),
            endLat: coordinate(last, 'lat'),
            endLon: coordinate(last, 'lon'),
            stops,
            gaps: trip.gaps,
            points: trip.points.length,
            reason: trip.reason,
            track: false,
        };
        if (trip.elevationGain > 0) {
            summary.elevationGain = Math.round(trip.elevationGain);
        }
        if (trip.engineTime > 0) {
            summary.engineTime = Math.round(trip.engineTime / 1000);
        }
        if (rt.settings.type === 'boat' && trip.engineKnown) {
            // sailing = moving with the engine off
            const engineDistance = Math.min(Math.round(trip.engineDistance || 0), summary.distance);
            summary.engineDistance = engineDistance;
            summary.sailDistance = summary.distance - engineDistance;
        }
        if (first) {
            summary.from = await this.placeName(first.lat, first.lon);
        }
        if (last) {
            summary.to = await this.placeName(last.lat, last.lon);
        }

        const consumption = rt.meter
            ? measured
            : this.consumptionOf(rt, trip.distance, trip.engineTime, trip.movingTime);
        if (consumption !== null) {
            if (rt.meter) {
                summary.measured = true;
            }
            const unit = rt.config.consumptionUnit || 'l';
            summary.consumption = round(consumption, 2);
            summary.consumptionUnit = unit;
            let price = configNumber(rt.config.price, 0);
            if (rt.config.priceStateId) {
                const state = await this.getForeignStateAsync(rt.config.priceStateId);
                const statePrice = configNumber(state?.val, NaN);
                if (Number.isFinite(statePrice) && statePrice > 0) {
                    price = statePrice;
                } else {
                    this.log.debug(`${rt.config.name}: no valid price in ${rt.config.priceStateId}`);
                }
            }
            if (price > 0) {
                summary.cost = round(consumption * price, 2);
                summary.currency = this.config.currency || '€';
            }
            const co2Factor = configNumber(rt.config.co2PerUnit, CO2_DEFAULTS[unit] ?? 0);
            if (co2Factor > 0) {
                summary.co2 = round(consumption * co2Factor, 2);
            }
        }
        if (rt.config.logbook) {
            await this.addLogbookFields(rt, summary, odometerStart);
        }
        return summary;
    }

    /** Category, purpose, partner and driver of the control states, and the odometer */
    private async addLogbookFields(
        rt: ObjectRuntime,
        summary: TripSummary,
        odometerStart: number | null,
    ): Promise<void> {
        const control = async (name: string): Promise<string> => {
            const value = (await this.getStateAsync(`${rt.id}.control.${name}`))?.val;
            return typeof value === 'string' ? value.trim() : '';
        };
        const category = normalizeCategory(await control('category')) ?? normalizeCategory(rt.config.defaultCategory);
        if (category) {
            summary.category = category;
        }
        for (const field of ['purpose', 'partner', 'driver'] as const) {
            const value = await control(field);
            if (value) {
                summary[field] = value;
            }
        }
        // purpose and partner belong to one trip, the category goes back to the default
        await this.setStateAsync(`${rt.id}.control.purpose`, '', true);
        await this.setStateAsync(`${rt.id}.control.partner`, '', true);
        await this.setStateAsync(`${rt.id}.control.category`, rt.config.defaultCategory || '', true);

        const kilometers = summary.distance / METERS_PER_UNIT[rt.settings.unit];
        const odometerEnd = await this.readOdometer(rt);
        if (odometerEnd !== null) {
            summary.odometerEnd = round(odometerEnd, 1);
            summary.odometerStart = round(odometerStart ?? odometerEnd - kilometers, 1);
        } else {
            // continued from the last trip with the GPS distance
            const previous = [...rt.trips].reverse().find(t => t.odometerEnd !== undefined)?.odometerEnd;
            const initial = configNumber(rt.config.odometerInitial, 0);
            const start = previous ?? (initial > 0 ? initial : null);
            if (start !== null) {
                summary.odometerStart = round(start, 1);
                summary.odometerEnd = round(start + kilometers, 1);
            }
        }
    }

    /** Summary of the running trip, without addresses and consumption */
    private diagnostics(object?: unknown): Diagnostics {
        const now = Date.now();
        const one = object === undefined || object === null || object === '' ? null : this.findRuntime(object);
        const runtimes = one ? [one] : Object.values(this.runtimes);
        const home = (this.config.homePlace || '').trim();
        return {
            now,
            objects: runtimes.map(rt => this.objectDiagnostics(rt, now)),
            places: this.places.map(place => ({
                name: place.name,
                radius: place.radius,
                privacy: place.privacy,
                home: place.name === home,
            })),
            notificationInstance: this.config.notificationInstance || '',
            liveInterval: this.liveIntervalMs / 1000,
        };
    }

    private objectDiagnostics(rt: ObjectRuntime, now: number): DiagnosticsObject {
        const sources: DiagnosticsSource[] = rt.sources.map(assembler => {
            const s = assembler.source;
            const roles: [SourceStateRole, string, string | undefined][] = [
                ['position', s.positionId, s.positionFormat],
                ['latitude', s.latitudeId, undefined],
                ['longitude', s.longitudeId, undefined],
                ['speed', s.speedId, s.speedUnit],
                ['ignition', s.ignitionId, undefined],
                ['accuracy', s.accuracyId, s.accuracyType === 'hdop' ? 'hdop' : 'meters'],
                ['altitude', s.altitudeId, undefined],
                ['timestamp', s.timestampId, undefined],
                ['alive', s.aliveId || '', undefined],
            ];
            const values = assembler.stateValues;
            const states: DiagnosticsSourceState[] = roles
                .filter(([, id]) => !!id)
                .map(([role, id, format]) => {
                    const state = values[id];
                    const item: DiagnosticsSourceState = {
                        role,
                        id,
                        val: state ? state.val : null,
                        ts: state?.ts ?? null,
                        lc: state?.lc ?? null,
                    };
                    if (format) {
                        item.format = format;
                    }
                    return item;
                });
            return {
                label: s.label,
                type: s.type || 'generic',
                priority: s.priority,
                maxAge: s.maxAge / 1000,
                active: rt.fusion.activeSource === assembler,
                fresh: !!assembler.lastFix && now - assembler.lastFixAt <= s.maxAge,
                lastFix: diagnosticsPosition(assembler.lastFix),
                lastFixAt: assembler.lastFixAt || null,
                ignition: s.ignitionId ? assembler.ignition : null,
                ignitionTs: s.ignitionId && assembler.ignitionTs ? assembler.ignitionTs : null,
                counts: { ...assembler.counts },
                lastResult: assembler.lastResult as keyof DiagnosticsCounts | null,
                states,
            };
        });

        const st = rt.detector.state;
        const trip = st.trip;
        const live = rt.detector.live(now);
        const d = rt.settings.detector;
        const watch = rt.watch.state;
        const meter = rt.meter;
        const mode = rt.config.consumptionMode;
        const last = rt.trips[rt.trips.length - 1];
        const stopped = trip ? trip.stops.reduce((sum, stop) => sum + (stop.end - stop.start), 0) : 0;
        let phase: DiagnosticsObject['detector']['phase'] = 'parked';
        if (trip) {
            phase = 'trip';
        } else if (st.movingSince !== null) {
            phase = 'starting';
        }
        return {
            id: rt.id,
            name: rt.config.name,
            type: rt.settings.type,
            distanceUnit: rt.settings.unit,
            speedUnit: rt.settings.speedUnit,
            settings: {
                startSpeed: d.startSpeed,
                startSeconds: d.startSeconds,
                startDistance: d.startDistance,
                stopRadius: d.stopRadius,
                minStopSeconds: d.minStopSeconds,
                tripEndSeconds: d.tripEndSeconds,
                minDistance: d.minDistance,
                maxAccuracy: d.maxAccuracy,
                maxSpeed: d.maxSpeed,
                useIgnition: d.useIgnition,
            },
            sources,
            ignitionSource: rt.fusion.ignition()?.source.source.label ?? null,
            detector: {
                phase,
                ignition: st.ignition,
                manual: rt.detector.manual,
                lastFix: diagnosticsPosition(st.lastFix),
                lastReceived: st.lastReceived || null,
                speed: live.speed,
                movingSince: st.movingSince,
                parked: !trip && st.restAnchor ? { ...st.restAnchor } : null,
                pending: st.pending.length,
                suspects: st.suspects.length,
                trip: trip
                    ? {
                          start: trip.start,
                          last: trip.last,
                          reason: trip.reason,
                          distance: trip.distance,
                          duration: live.duration,
                          movingTime: Math.max(0, live.duration - stopped),
                          avgSpeed: live.avgSpeed,
                          maxSpeed: trip.maxSpeed,
                          engineTime: trip.engineTime,
                          engineDistance: trip.engineDistance,
                          engineKnown: trip.engineKnown,
                          points: trip.points.length,
                          stops: trip.stops.length,
                          gaps: trip.gaps,
                          lat: live.lat,
                          lon: live.lon,
                      }
                    : null,
            },
            watch: {
                active: watch.active,
                lat: watch.lat,
                lon: watch.lon,
                radius: watch.radius,
                distance: watch.active ? watch.distance : null,
                maxDistance: watch.maxDistance,
                alarm: watch.alarm,
                signalLost: watch.signalLost,
                since: watch.since,
                signalMinutes: rt.settings.watch.signalLostSeconds / 60,
                auto: !!rt.config.watchAuto,
                anchor: rt.anchor
                    ? {
                          chainId: rt.anchorChainId,
                          depthId: rt.anchorDepthId,
                          chain: rt.anchor.state.chain,
                          chainTs: rt.anchor.state.chainTs,
                          depth: rt.anchor.state.depth,
                          minDepth: rt.anchor.state.minDepth,
                          headingId: rt.anchorHeadingId,
                          heading: rt.anchor.state.heading,
                          headingTs: rt.anchor.state.headingTs,
                          headingOnline: rt.anchor.headingOnline,
                          headingShown: rt.anchor.headingAt(Date.now()),
                          lat: rt.anchor.state.lat,
                          lon: rt.anchor.state.lon,
                          ts: rt.anchor.state.ts,
                          bottom: rt.anchor.state.bottom,
                          holding: rt.anchor.state.holding,
                          exact: rt.anchor.state.exact,
                          bowHeight: rt.settings.anchor.bowHeight,
                          gpsToBow: rt.settings.anchor.gpsToBow,
                          margin: rt.settings.anchor.margin,
                          radius: rt.anchor.radius(true),
                          onAnchor: this.watchOnAnchor(rt),
                      }
                    : null,
            },
            meter: meter
                ? {
                      mode: meter.mode,
                      stateId: (rt.config.consumptionStateId || '').trim(),
                      unit: rt.config.consumptionUnit || 'l',
                      running: meter.running,
                      used: meter.current(now),
                      last: meter.state.last,
                      refills: meter.state.refills,
                  }
                : null,
            estimate:
                mode === 'distance' || mode === 'hours'
                    ? { mode, value: configNumber(rt.config.consumption, 0), unit: rt.config.consumptionUnit || 'l' }
                    : null,
            trips: {
                count: rt.trips.length,
                last: last ? { id: last.id, start: last.start, end: last.end, distance: last.distance } : null,
            },
            odometerStart: rt.odometerStart,
            inputs: [
                { role: 'odometer' as const, id: rt.config.logbook ? (rt.config.odometerId || '').trim() : '' },
                { role: 'price' as const, id: this.withConsumption(rt) ? (rt.config.priceStateId || '').trim() : '' },
                { role: 'chain' as const, id: rt.anchorChainId },
                { role: 'depth' as const, id: rt.anchorDepthId },
                { role: 'heading' as const, id: rt.anchorHeadingId },
            ].filter(input => !!input.id),
        };
    }

    private currentSummary(rt: ObjectRuntime, trip: ActiveTrip): TripSummary {
        const live = rt.detector.live(Date.now());
        const first = trip.points[0];
        const last = trip.points[trip.points.length - 1];
        const coordinate = (point: TrackPoint | undefined, key: 'lat' | 'lon'): number | null =>
            point && !isPrivate(this.places, point.lat, point.lon) ? round(point[key], 6) : null;
        const stopped = trip.stops.reduce((sum, stop) => sum + (stop.end - stop.start), 0);
        return {
            id: 'current',
            object: rt.config.name,
            start: trip.start,
            end: trip.last,
            duration: Math.round(live.duration / 1000),
            movingTime: Math.round(Math.max(0, live.duration - stopped) / 1000),
            distance: Math.round(trip.distance),
            avgSpeed: round(live.avgSpeed, 2),
            maxSpeed: round(trip.maxSpeed, 2),
            startLat: coordinate(first, 'lat'),
            startLon: coordinate(first, 'lon'),
            endLat: coordinate(last, 'lat'),
            endLon: coordinate(last, 'lon'),
            stops: trip.stops.map(stop => {
                const privateStop = !!isPrivate(this.places, stop.lat, stop.lon);
                return {
                    start: stop.start,
                    end: stop.end,
                    lat: privateStop ? null : round(stop.lat, 6),
                    lon: privateStop ? null : round(stop.lon, 6),
                    place: findPlace(this.places, stop.lat, stop.lon)?.name,
                };
            }),
            gaps: trip.gaps,
            points: trip.points.length,
            reason: trip.reason,
            track: false,
        };
    }

    /** The points that may be stored: without the privacy zones, simplified */
    private storablePoints(points: TrackPoint[]): TrackPoint[] {
        const result: (TrackPoint & { keep?: boolean })[] = [];
        let removed = false;
        for (const point of points) {
            if (isPrivate(this.places, point.lat, point.lon)) {
                removed = true;
                continue;
            }
            const gap = point.gap || (removed && result.length > 0);
            result.push(gap ? { ...point, gap: true, keep: true } : point);
            removed = false;
        }
        return simplify(result, TRACK_TOLERANCE).map(({ keep: _keep, ...point }) => point);
    }

    private async finishTrip(
        rt: ObjectRuntime,
        trip: FinishedTrip,
        measured: number | null,
        odometerStart: number | null,
    ): Promise<void> {
        if (trip.distance < MIN_TRIP_DISTANCE && trip.reason !== 'manual') {
            this.log.debug(`${rt.config.name}: trip of ${Math.round(trip.distance)} m discarded`);
            if (rt.journal && (await rt.journal.dropTrip(trip.start))) {
                await this.writeJournalStates(rt, await rt.journal.last());
            }
            await this.store.delete(`${rt.id}/current.json`);
            await this.writeLive(rt);
            this.autoWatch(rt, trip);
            return;
        }
        const summary = await this.buildSummary(rt, trip, measured, odometerStart);
        let id = summary.id;
        for (let i = 2; rt.trips.some(t => t.id === id); i++) {
            id = `${summary.id}-${i}`;
        }
        summary.id = id;

        const points = this.storablePoints(trip.points);
        if (points.length >= 2) {
            const title = `${rt.config.name} ${new Date(summary.start).toLocaleString()}`;
            await this.store.writeText(TripStore.trackPath(rt.id, summary, 'geojson'), toGeoJson(summary, points));
            await this.store.writeText(TripStore.trackPath(rt.id, summary, 'gpx'), toGpx(summary, points, title));
            summary.track = true;
        }

        rt.trips.push(summary);
        rt.trips.sort((a, b) => a.start - b.start);
        await this.store.saveYear(rt.id, new Date(summary.start).getFullYear(), rt.trips);
        await this.store.delete(`${rt.id}/current.json`);
        rt.lastCheckpoint = Date.now();

        const text = this.summaryText(rt, summary);
        this.log.info(`Trip finished - ${this.summaryText(rt, summary, 'en')}`);
        await this.writeLastTrip(rt, summary);
        await this.writeStats(rt);
        await this.writeLive(rt);
        await this.setStateChangedAsync(`${rt.id}.control.manualTrip`, rt.detector.manual, true);
        this.notify(rt, summary, text);
        await this.saveGeocache();
        if (rt.config.logbook) {
            await this.writeLogbookFiles(rt, new Date(summary.start).getFullYear());
        }
        const last = trip.points[trip.points.length - 1];
        await this.addJournalEntry(rt, 'end', {
            ts: trip.end,
            tripStart: trip.start,
            trip: summary.id,
            lat: last?.lat,
            lon: last?.lon,
            place: summary.to,
            distance: trip.distance,
            duration: trip.end - trip.start,
        });
        this.autoWatch(rt, trip);
    }

    /** Starts the watch at the end of a trip, if configured */
    private autoWatch(rt: ObjectRuntime, trip: FinishedTrip): void {
        if (!rt.config.watchAuto || rt.watch.state.active) {
            return;
        }
        const anchor = rt.anchor?.state;
        if (anchor && !anchor.holding) {
            // boats with a chain counter: only chain on the bottom starts the watch, not a trip ending in the harbour
            const depth = anchor.depth === null ? '' : `, depth ${round(anchor.depth, 1)} m`;
            this.log.info(
                `${rt.config.name}: no watch at the end of the trip - chain ${anchor.chain === null ? 'unknown' : `${round(anchor.chain, 1)} m`}${depth}`,
            );
            return;
        }
        const end = trip.points[trip.points.length - 1] ?? rt.detector.lastFix;
        if (end) {
            this.startWatch(rt, end.lat, end.lon);
            this.announce(rt, this.watchOnText(rt), false);
            this.enqueue(rt, () => this.writeWatch(rt, true));
        }
    }

    // ------------------------------------------------------------------ journal

    /**
     * Writes an entry of the journal: the position, the place, the speed and the values of the settings
     *
     * @param rt the object
     * @param event what happened
     * @param extra what the caller knows better than the last position: the time, the position and the place of a
     *   trip, its distance and its duration
     * @param extra.ts time of the entry, default now
     * @param extra.tripStart start of the trip it belongs to
     * @param extra.trip ID of the finished trip
     * @param extra.lat latitude, default the last position
     * @param extra.lon longitude, default the last position
     * @param extra.place name of the place, default the place of the settings or the address of the position
     * @param extra.distance meters of the trip, default the running trip so far
     * @param extra.duration ms of the trip, default the running trip so far
     * @param extra.comment the comment
     */
    private async addJournalEntry(
        rt: ObjectRuntime,
        event: JournalEvent,
        extra: {
            ts?: number;
            tripStart?: number;
            trip?: string;
            lat?: number;
            lon?: number;
            place?: string;
            distance?: number;
            duration?: number;
            comment?: unknown;
        } = {},
    ): Promise<JournalEntry | null> {
        const journal = rt.journal;
        if (!journal || this.unloading) {
            return null;
        }
        const now = Date.now();
        const ts = extra.ts ?? now;
        const lastFix = rt.detector.lastFix;
        const fix = lastFix && now - lastFix.ts < JOURNAL_FIX_AGE_MS ? lastFix : null;
        const lat = extra.lat ?? fix?.lat;
        const lon = extra.lon ?? fix?.lon;
        const trip = rt.detector.trip;
        const entry: Omit<JournalEntry, 'id'> = { ts, event, values: [] };
        if (extra.tripStart !== undefined) {
            entry.tripStart = extra.tripStart;
        }
        if (extra.trip) {
            entry.trip = extra.trip;
        }
        if (lat !== undefined && lon !== undefined) {
            // inside a privacy zone only its name
            if (!isPrivate(this.places, lat, lon)) {
                entry.lat = round(lat, 6);
                entry.lon = round(lon, 6);
            }
            const place = extra.place || (await this.placeName(lat, lon));
            if (place) {
                entry.place = place;
            }
        } else if (extra.place) {
            entry.place = extra.place;
        }
        if (fix && event !== 'end' && event !== 'anchor') {
            if (typeof fix.speed === 'number') {
                entry.speed = round(fromMs(fix.speed, rt.settings.speedUnit), 1);
            }
            const points = trip?.points ?? [];
            const a = points[points.length - 2];
            const b = points[points.length - 1];
            if (a && b && distance(a.lat, a.lon, b.lat, b.lon) >= JOURNAL_COURSE_METERS) {
                entry.course = Math.round(bearing(a, b)) % 360;
            }
        }
        const meters = extra.distance ?? trip?.distance;
        if (meters !== undefined) {
            entry.distance = round(meters / METERS_PER_UNIT[rt.settings.unit], 1);
        }
        const duration = extra.duration ?? (trip ? now - trip.start : undefined);
        if (duration !== undefined) {
            entry.duration = Math.max(0, Math.round(duration / 1000) * 1000);
        }
        const engine = rt.detector.ignition;
        if (engine !== null) {
            entry.engine = engine;
        }
        const odometer = await this.readOdometer(rt);
        if (odometer !== null) {
            entry.odometer = round(odometer, 1);
        }
        const chain = rt.anchor?.state.chain;
        if (typeof chain === 'number' && (chain > 0 || event === 'anchor' || event === 'anchorUp')) {
            entry.chain = round(chain, 1);
        }
        for (const value of journalValuesOf(this.config.journalValues, rt.config.name.trim())) {
            const stateId = value.stateId.trim();
            let state: ioBroker.State | null | undefined = null;
            try {
                state = await this.getForeignStateAsync(stateId);
            } catch (e) {
                this.log.debug(`${rt.config.name}: cannot read ${stateId} for the journal: ${e.message}`);
            }
            if (!state || state.val === null || state.val === undefined) {
                continue;
            }
            const unit = value.unit?.trim() || (await this.journalUnit(stateId));
            const val = journalValue(state, { ...value, unit }, now);
            if (val === null) {
                continue;
            }
            entry.values.push(
                unit ? { name: value.name.trim(), value: val, unit } : { name: value.name.trim(), value: val },
            );
        }
        const comment = normalizeComment(extra.comment);
        if (comment) {
            entry.comment = comment;
        }
        const added = await journal.add(entry);
        rt.journalLast = Math.max(rt.journalLast, ts);
        this.log.info(`${rt.config.name}: journal - ${journalText(added, this.journalOptions(rt, 'en'))}`);
        await this.writeJournalStates(rt, await journal.last());
        return added;
    }

    /** The unit of a state of the journal whose settings name none, read once */
    private async journalUnit(stateId: string): Promise<string> {
        const known = this.journalUnits.get(stateId);
        if (known !== undefined) {
            return known;
        }
        let unit = '';
        try {
            unit = (await this.getForeignObjectAsync(stateId))?.common?.unit || '';
        } catch {
            // no object: no unit
        }
        this.journalUnits.set(stateId, unit);
        return unit;
    }

    /** `journal.last`, `journal.lastText` and `journal.comment`: the newest entry */
    private async writeJournalStates(rt: ObjectRuntime, entry: JournalEntry | null): Promise<void> {
        await this.setStateChangedAsync(`${rt.id}.journal.last`, entry ? JSON.stringify(entry) : '', true);
        await this.setStateChangedAsync(
            `${rt.id}.journal.lastText`,
            entry ? journalText(entry, this.journalOptions(rt)) : '',
            true,
        );
        await this.setStateAsync(`${rt.id}.journal.comment`, entry?.comment ?? '', true);
    }

    private journalOptions(rt: ObjectRuntime, lang = this.systemLanguage): JournalTextOptions {
        return {
            lang,
            distanceUnit: rt.settings.unit,
            speedUnit: rt.settings.speedUnit,
            formatNumber: (value, digits) => this.formatNumber(value, digits, lang),
        };
    }

    /**
     * An entry every `journalHours` underway, counted from the last entry: an entry of the engine is one too
     *
     * @param rt the object
     * @param now the time
     */
    private journalUnderway(rt: ObjectRuntime, now: number): void {
        const trip = rt.detector.trip;
        if (!rt.journal || !trip) {
            return;
        }
        const hours = configNumber(rt.config.journalHours, 1);
        if (hours <= 0 || now - Math.max(rt.journalLast, trip.start) < hours * 3600000) {
            return;
        }
        rt.journalLast = now;
        this.enqueue(rt, async () => {
            await this.addJournalEntry(rt, 'hourly', { tripStart: trip.start });
        });
    }

    /**
     * The journal at the anchor: "anchored" when the chain stays (it goes out meter by meter), with the chain then;
     * "anchor up" when it comes up. Down and up again before "anchored" was written leaves nothing, and a chain
     * counter that falls by many meters at once (a reset) is no "anchor up".
     *
     * @param rt the object
     * @param event what the chain counter says
     * @param context the chain before, a change now (not the value read at the start)
     * @param context.before meters of chain before
     * @param context.live a change now
     */
    private journalAnchor(
        rt: ObjectRuntime,
        event: AnchorEvent,
        context: { before: number | null; live: boolean },
    ): void {
        if (!rt.journal || rt.config.journalAnchor === false || !context.live || !event) {
            return;
        }
        const a = rt.anchor?.state;
        if (event === 'bottom' || (event === 'dropped' && a?.depth === null)) {
            this.planAnchorEntry(rt);
            return;
        }
        if (rt.journalAnchorTimer) {
            // lifted or up before it held
            this.clearTimeout(rt.journalAnchorTimer);
            rt.journalAnchorTimer = undefined;
            return;
        }
        if (event === 'up') {
            const step = context.before !== null && typeof a?.chain === 'number' ? context.before - a.chain : Infinity;
            if (step <= CHAIN_STEP_MAX) {
                this.enqueue(rt, async () => {
                    await this.addJournalEntry(rt, 'anchorUp', { tripStart: rt.detector.trip?.start });
                });
            }
        }
    }

    /** "anchored" when the chain did not change for a while */
    private planAnchorEntry(rt: ObjectRuntime): void {
        if (rt.journalAnchorTimer) {
            this.clearTimeout(rt.journalAnchorTimer);
        }
        rt.journalAnchorTimer = this.setTimeout(() => {
            rt.journalAnchorTimer = undefined;
            if (rt.anchor?.down) {
                this.enqueue(rt, async () => {
                    await this.addJournalEntry(rt, 'anchor', { tripStart: rt.detector.trip?.start });
                });
            }
        }, JOURNAL_ANCHOR_MS);
    }

    /**
     * `journal.entry`: a new entry with this comment; `journal.comment`: the comment of the newest entry
     *
     * @param rt the object
     * @param name the state
     * @param state its value
     */
    private onJournalControl(rt: ObjectRuntime, name: string, state: ioBroker.State): void {
        const journal = rt.journal;
        if (!journal) {
            return;
        }
        if (name === 'entry') {
            this.enqueue(rt, async () => {
                await this.addJournalEntry(rt, 'manual', { tripStart: rt.detector.trip?.start, comment: state.val });
                await this.setStateAsync(`${rt.id}.journal.entry`, '', true);
            });
        } else if (name === 'comment') {
            this.enqueue(rt, async () => {
                const last = await journal.last();
                if (last) {
                    await this.commentJournalEntry(rt, last.id, state.val, 'state');
                } else {
                    await this.setStateAsync(`${rt.id}.journal.comment`, '', true);
                }
            });
        }
    }

    /**
     * Changes the comment of an entry; the one before is kept in the entry
     *
     * @param rt the object
     * @param id the entry
     * @param comment the new comment, empty removes it
     * @param source who changed it
     */
    private async commentJournalEntry(
        rt: ObjectRuntime,
        id: string,
        comment: unknown,
        source: string,
    ): Promise<JournalEntry | null> {
        if (!rt.journal) {
            return null;
        }
        const entry = await rt.journal.comment(id, comment, Date.now(), source);
        if (entry) {
            const last = await rt.journal.last();
            if (last?.id === entry.id) {
                await this.writeJournalStates(rt, last);
            }
        }
        return entry;
    }

    /**
     * The button in the settings: the values the presets find for each object of the form whose journal is on,
     * added to the values of the form. A state an object has already is not added again.
     *
     * @param msg `{ objects, sources, values }` of the form
     */
    private async journalPresets(msg: Record<string, any>): Promise<JournalValueConfig[]> {
        const values: JournalValueConfig[] = (Array.isArray(msg.values) ? msg.values : this.config.journalValues || [])
            .filter(Boolean)
            .slice();
        const objects: TrackedObjectConfig[] = Array.isArray(msg.objects) ? msg.objects : this.config.objects || [];
        const sources: SourceConfig[] = Array.isArray(msg.sources) ? msg.sources : this.config.sources || [];
        const withJournal = objects.filter(obj => obj?.name?.trim() && obj.journal);
        if (!withJournal.length) {
            throw new Error(text(this.systemLanguage, 'journalNoObject'));
        }
        const cache = new Map<string, FoundState[]>();
        const find = async (pattern: string): Promise<FoundState[]> => {
            let found = cache.get(pattern);
            if (!found) {
                found = [];
                const objs = await this.getForeignObjectsAsync(pattern, 'state');
                for (const [id, obj] of Object.entries(objs || {})) {
                    const state = await this.getForeignStateAsync(id);
                    found.push({ id, unit: obj?.common?.unit, ts: state?.ts || 0 });
                }
                cache.set(pattern, found);
            }
            return found;
        };
        for (const obj of withJournal) {
            const name = obj.name.trim();
            const nmea =
                sources
                    .find(source => source?.object?.trim() === name && source.type === 'nmea' && source.enabled)
                    ?.baseId?.trim() || '';
            const known = new Set(values.filter(v => v.object?.trim() === name).map(v => v.stateId?.trim()));
            for (const value of await presetValues(obj.type || 'other', find, nmea, this.systemLanguage)) {
                if (!known.has(value.stateId)) {
                    values.push({ object: name, ...value });
                }
            }
        }
        return values;
    }

    // ------------------------------------------------------------------ logbook

    /**
     * Changes the logbook fields of a trip and records the change
     *
     * @param rt the object
     * @param id ID of the trip
     * @param values the new values
     * @param source who changed it
     */
    private async updateTrip(
        rt: ObjectRuntime,
        id: string,
        values: Partial<Record<LogbookField, unknown>>,
        source: string,
    ): Promise<TripSummary> {
        const trip = rt.trips.find(t => t.id === id);
        if (!trip) {
            throw new Error(`Unknown trip "${id}"`);
        }
        const changes = applyChanges(trip, values, Date.now(), source);
        if (changes.length) {
            const year = new Date(trip.start).getFullYear();
            const file = `${rt.id}/changes-${year}.json`;
            const log = (await this.store.readJson<TripChange[]>(file)) || [];
            log.push(...changes);
            await this.store.writeJson(file, log);
            await this.store.saveYear(rt.id, year, rt.trips);
            for (const change of changes) {
                this.log.info(
                    `${rt.config.name}: trip ${id} ${change.field} "${change.old ?? ''}" → "${change.new ?? ''}" (${source})`,
                );
            }
            if (rt.config.logbook) {
                await this.writeLogbookFiles(rt, year);
            }
        }
        if (rt.trips[rt.trips.length - 1] === trip) {
            await this.writeLastTrip(rt, trip);
        }
        return trip;
    }

    private csvOptions(rt: ObjectRuntime): Parameters<typeof logbookCsv>[1] {
        return {
            lang: this.systemLanguage,
            meters: METERS_PER_UNIT[rt.settings.unit],
            unit: rt.settings.unit,
            formatNumber: (value, digits) => this.formatNumber(value, digits),
        };
    }

    /** `<object>/logbook-<year>.csv` and `<object>/logbook-<year>-changes.csv`, served by the web adapter */
    private async writeLogbookFiles(rt: ObjectRuntime, year: number): Promise<void> {
        const from = new Date(year, 0, 1).getTime();
        const to = new Date(year + 1, 0, 1).getTime();
        const trips = rt.trips.filter(t => t.start >= from && t.start < to);
        const changes = (await this.store.readJson<TripChange[]>(`${rt.id}/changes-${year}.json`)) || [];
        const file = `${rt.id}/logbook-${year}.csv`;
        const changesFile = `${rt.id}/logbook-${year}-changes.csv`;
        await this.store.writeText(file, logbookCsv(trips, this.csvOptions(rt)));
        await this.store.writeText(changesFile, changesCsv(changes, this.systemLanguage));
        if (year === new Date().getFullYear()) {
            await this.setStateChangedAsync(`${rt.id}.logbook.csv`, `/${this.namespace}/${file}`, true);
            await this.setStateChangedAsync(`${rt.id}.logbook.changes`, `/${this.namespace}/${changesFile}`, true);
        }
    }

    private async saveCheckpoint(rt: ObjectRuntime): Promise<void> {
        rt.lastCheckpoint = Date.now();
        if (rt.detector.trip) {
            const checkpoint: Checkpoint = {
                detector: rt.detector.state,
                meter: rt.meter?.state,
                odometerStart: rt.odometerStart,
            };
            await this.store.writeJson(`${rt.id}/current.json`, checkpoint);
        }
    }

    /**
     * A position of the armed watch for its track; not inside a privacy zone
     *
     * @param rt the object
     * @param fix the position
     */
    private recordWatchPosition(rt: ObjectRuntime, fix: { lat: number; lon: number; ts: number }): void {
        if (!isPrivate(this.places, fix.lat, fix.lon)) {
            rt.watchTrack.add(fix.lat, fix.lon, fix.ts);
        }
    }

    private async saveWatchTrack(rt: ObjectRuntime): Promise<void> {
        if (!rt.watchTrack.dirty) {
            return;
        }
        rt.watchTrack.dirty = false;
        rt.watchTrackSaved = Date.now();
        await this.store.writeJson(`${rt.id}/watchTrack.json`, rt.watchTrack.track);
    }

    private async saveGeocache(): Promise<void> {
        const cache = this.geocoder?.takeChanges();
        if (cache) {
            await this.store.writeJson('geocache.json', cache);
        }
    }

    // ------------------------------------------------------------------ texts and notifications

    private formatNumber(value: number, digits: number, lang = this.systemLanguage): string {
        const locale = lang === 'zh-cn' ? 'zh-CN' : lang;
        try {
            return value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
        } catch {
            return value.toFixed(digits);
        }
    }

    /** "Car: Home → Office, 42.1 km, 0:51 h, 3.1 l, 5.80 €" */
    private summaryText(rt: ObjectRuntime, summary: TripSummary, lang = this.systemLanguage): string {
        const parts: string[] = [];
        if (summary.from || summary.to) {
            parts.push(`${summary.from || '…'} → ${summary.to || '…'}`);
        }
        const distanceValue = summary.distance / METERS_PER_UNIT[rt.settings.unit];
        parts.push(`${this.formatNumber(distanceValue, distanceValue < 10 ? 2 : 1, lang)} ${rt.settings.unit}`);
        parts.push(`${formatDuration(summary.duration)} h`);
        if (summary.consumption !== undefined) {
            parts.push(`${this.formatNumber(summary.consumption, 1, lang)} ${summary.consumptionUnit}`);
        }
        if (summary.cost !== undefined) {
            parts.push(`${this.formatNumber(summary.cost, 2, lang)} ${summary.currency}`);
        }
        return `${rt.config.name}: ${parts.join(', ')}`;
    }

    private notify(rt: ObjectRuntime, summary: TripSummary, message: string): void {
        if (!rt.config.notify) {
            return;
        }
        const minDistance = configNumber(this.config.notificationMinDistance, 0);
        if (summary.distance / METERS_PER_UNIT[rt.settings.unit] < minDistance) {
            return;
        }
        this.sendNotification(message, `${rt.config.name}: trip`);
    }

    /**
     * Sends a text to the configured messenger
     *
     * @param text the message
     * @param subject subject of an email
     */
    private sendNotification(text: string, subject: string): void {
        const instance = (this.config.notificationInstance || '').trim();
        if (!instance) {
            return;
        }
        const user = (this.config.notificationUser || '').trim();
        const adapterName = instance.replace(/^system\.adapter\./, '').split('.')[0];
        let message: Record<string, unknown>;
        switch (adapterName) {
            case 'telegram':
                message = user ? { text, user } : { text };
                break;
            case 'pushover':
                message = user ? { message: text, device: user } : { message: text };
                break;
            case 'email':
                message = user ? { text, subject, to: user } : { text, subject };
                break;
            case 'whatsapp-cmb':
            case 'signal-cmb':
                message = user ? { text, phone: user } : { text };
                break;
            default:
                message = user ? { text, message: text, user } : { text, message: text };
        }
        // without a callback: not every messenger answers, and a missing answer is no error
        this.sendTo(instance, 'send', message);
    }

    // ------------------------------------------------------------------ timers

    private scheduleMidnight(): void {
        const now = new Date();
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
        this.midnightTimer = this.setTimeout(() => {
            this.midnightTimer = undefined;
            for (const rt of Object.values(this.runtimes)) {
                this.enqueue(rt, () => this.writeStats(rt));
            }
            this.scheduleMidnight();
        }, next.getTime() - now.getTime());
    }

    /** Deletes tracks and coordinates older than the retention time; the distances etc. stay */
    private runRetention(): void {
        const days = configNumber(this.config.retentionDays, 0);
        if (days <= 0) {
            return;
        }
        const limit = Date.now() - days * 24 * 3600000;
        for (const rt of Object.values(this.runtimes)) {
            this.enqueue(rt, async () => {
                const years = new Set<number>();
                for (const trip of rt.trips) {
                    if (trip.end >= limit) {
                        continue;
                    }
                    const year = new Date(trip.start).getFullYear();
                    if (trip.track) {
                        await this.store.delete(TripStore.trackPath(rt.id, trip, 'geojson'));
                        await this.store.delete(TripStore.trackPath(rt.id, trip, 'gpx'));
                        trip.track = false;
                        years.add(year);
                    }
                    if (trip.startLat !== null || trip.endLat !== null || trip.stops.some(stop => stop.lat !== null)) {
                        trip.startLat = trip.startLon = trip.endLat = trip.endLon = null;
                        trip.stops = trip.stops.map(stop => ({ ...stop, lat: null, lon: null }));
                        years.add(year);
                    }
                }
                for (const year of years) {
                    await this.store.saveYear(rt.id, year, rt.trips);
                }
                if (years.size) {
                    this.log.info(`${rt.config.name}: tracks older than ${days} days deleted`);
                }
                if (rt.journal) {
                    const last = new Date(limit).getFullYear();
                    const count = await rt.journal.forgetPositions(
                        limit,
                        Array.from({ length: 6 }, (_, i) => last - i),
                    );
                    if (count) {
                        this.log.info(`${rt.config.name}: positions of ${count} journal entries deleted`);
                    }
                }
            });
        }
    }

    // ------------------------------------------------------------------ messages

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (!obj?.command) {
            return;
        }
        const msg: Record<string, any> = obj.message && typeof obj.message === 'object' ? obj.message : {};
        let result: unknown;
        try {
            result = await this.handleMessage(obj.command, msg, obj.from || 'message');
        } catch (e) {
            result = { error: e.message };
        }
        if (obj.callback) {
            this.sendTo(obj.from, obj.command, result as ioBroker.MessagePayload, obj.callback);
        }
    }

    /** Runs a job in the queue of the object and returns its result */
    private queued<T>(rt: ObjectRuntime, job: () => Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            this.enqueue(rt, async () => {
                try {
                    resolve(await job());
                } catch (e) {
                    reject(e instanceof Error ? e : new Error(String(e)));
                }
            });
        });
    }

    private yearRange(msg: Record<string, any>): { from: number; to: number; year: number } {
        const year = Math.round(configNumber(msg.year, new Date().getFullYear()));
        const from = configNumber(msg.from, new Date(year, 0, 1).getTime());
        const to = configNumber(msg.to, new Date(year + 1, 0, 1).getTime());
        return { from, to, year };
    }

    private async handleMessage(command: string, msg: Record<string, any>, from: string): Promise<unknown> {
        switch (command) {
            case 'getStateUsages':
                // admin asks which states the instance uses (common.supportedMessages.stateUsages): without ids for
                // all of them whenever its object browser opens, so the settings are analyzed once
                this.stateUsages ||= new StateUsages(this.config, this.namespace, {
                    exists: async id => !!(await this.getForeignObjectAsync(id)),
                    getObject: id => this.getForeignObjectAsync(id),
                    objectId: name => this.objectId(name),
                });
                return this.stateUsages.answer(msg);

            case 'getObjectNames': {
                // the settings list all objects, the widgets (`enabled: true`) only the running ones;
                // `empty: true` offers "none" too (widgets: all objects or a choice in the widget)
                const names = (this.config.objects || [])
                    .filter(o => o?.name?.trim() && (!msg.enabled || o.enabled))
                    .map(o => ({ label: o.name, value: o.name }));
                return msg.empty ? [{ label: '---', value: '' }, ...names] : names;
            }

            case 'getPlaceNames':
                return [
                    { label: '---', value: '' },
                    ...this.places.map(place => ({ label: place.name, value: place.name })),
                ];

            case 'getTrips': {
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                const from = configNumber(msg.from, 0);
                const to = configNumber(msg.to, Infinity);
                let list = rt.trips.filter(t => t.start >= from && t.start < to).reverse();
                const limit = configNumber(msg.limit, 0);
                if (limit > 0) {
                    list = list.slice(0, limit);
                }
                return list;
            }

            case 'getObjects':
                // for widgets: the state prefix and the units of each object
                return Object.values(this.runtimes).map(rt => ({
                    name: rt.config.name,
                    id: rt.id,
                    type: rt.settings.type,
                    distanceUnit: rt.settings.unit,
                    speedUnit: rt.settings.speedUnit,
                    consumptionUnit:
                        rt.config.consumptionMode && rt.config.consumptionMode !== 'none'
                            ? rt.config.consumptionUnit || 'l'
                            : null,
                    currency: this.config.currency || '€',
                    active: !!rt.detector.trip,
                    journal: !!rt.journal,
                }));

            case 'getWatchTrack': {
                // { object }: the positions of the watch, the running one or the last one
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                return { ...rt.watchTrack.track, active: rt.watch.state.active };
            }

            case 'getDiagnostics': {
                // { object? }: what is read from where and what the adapter made of it
                const wanted = msg.object === undefined || msg.object === null ? '' : String(msg.object).trim();
                if (wanted && !this.findRuntime(wanted)) {
                    return { error: `Unknown object "${wanted}"` };
                }
                return this.diagnostics(wanted);
            }

            case 'getTrack': {
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                const format = msg.format === 'gpx' ? 'gpx' : 'geojson';
                if (msg.id === 'current') {
                    // the running trip so far, without the privacy zones
                    const active = rt.detector.trip;
                    if (!active) {
                        return { error: 'No active trip' };
                    }
                    const summary = this.currentSummary(rt, active);
                    const points = this.storablePoints(active.points);
                    return {
                        result:
                            format === 'gpx'
                                ? toGpx(
                                      summary,
                                      points,
                                      `${rt.config.name} ${new Date(summary.start).toLocaleString()}`,
                                  )
                                : toGeoJson(summary, points),
                    };
                }
                const trip = rt.trips.find(t => t.id === msg.id);
                if (!trip) {
                    return { error: 'Unknown trip' };
                }
                if (!trip.track) {
                    return { error: 'The track was not stored or was deleted' };
                }
                const text = await this.store.readText(TripStore.trackPath(rt.id, trip, format));
                return text ? { result: text } : { error: 'Track file not found' };
            }

            case 'updateTrip': {
                // logbook: { object, id, category?, purpose?, partner?, driver? }
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                const values: Partial<Record<LogbookField, unknown>> = {};
                for (const field of LOGBOOK_FIELDS) {
                    if (field in msg) {
                        values[field] = msg[field];
                    }
                }
                const id = typeof msg.id === 'string' ? msg.id : '';
                const trip = await this.queued(rt, () =>
                    this.updateTrip(rt, id, values, from.replace(/^system\.adapter\./, '')),
                );
                return { result: trip };
            }

            case 'exportLogbook': {
                // { object, year? | from?, to?, changes?: true } → CSV
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                const range = this.yearRange(msg);
                if (msg.changes) {
                    const changes =
                        (await this.store.readJson<TripChange[]>(`${rt.id}/changes-${range.year}.json`)) || [];
                    return { result: changesCsv(changes, this.systemLanguage) };
                }
                const trips = rt.trips.filter(t => t.start >= range.from && t.start < range.to);
                return { result: logbookCsv(trips, this.csvOptions(rt)) };
            }

            case 'getChanges': {
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                const { year } = this.yearRange(msg);
                return (await this.store.readJson<TripChange[]>(`${rt.id}/changes-${year}.json`)) || [];
            }

            case 'getJournal': {
                // { object, year? | from?, to?, limit? } → entries, newest first
                const rt = this.findRuntime(msg.object);
                if (!rt?.journal) {
                    return { error: rt ? `${rt.config.name} keeps no journal` : `Unknown object "${msg.object}"` };
                }
                const range =
                    msg.year === undefined && msg.from === undefined
                        ? { from: 0, to: configNumber(msg.to, Infinity) }
                        : this.yearRange(msg);
                const journal = rt.journal;
                const entries = await this.queued(rt, () => journal.list(range.from, range.to));
                const limit = configNumber(msg.limit, 0);
                return limit > 0 ? entries.slice(0, limit) : entries;
            }

            case 'addJournalEntry': {
                // { object, comment? }: an entry by hand, here and now
                const rt = this.findRuntime(msg.object);
                if (!rt?.journal) {
                    return { error: rt ? `${rt.config.name} keeps no journal` : `Unknown object "${msg.object}"` };
                }
                const entry = await this.queued(rt, () =>
                    this.addJournalEntry(rt, 'manual', {
                        tripStart: rt.detector.trip?.start,
                        comment: msg.comment,
                    }),
                );
                return { result: entry };
            }

            case 'updateJournalEntry': {
                // { object, id, comment }
                const rt = this.findRuntime(msg.object);
                if (!rt?.journal) {
                    return { error: rt ? `${rt.config.name} keeps no journal` : `Unknown object "${msg.object}"` };
                }
                const id = typeof msg.id === 'string' ? msg.id : '';
                const entry = await this.queued(rt, () =>
                    this.commentJournalEntry(rt, id, msg.comment, from.replace(/^system\.adapter\./, '')),
                );
                return entry ? { result: entry } : { error: 'Unknown entry' };
            }

            case 'exportJournal': {
                // { object, year? | from?, to? } → CSV, oldest first
                const rt = this.findRuntime(msg.object);
                if (!rt?.journal) {
                    return { error: rt ? `${rt.config.name} keeps no journal` : `Unknown object "${msg.object}"` };
                }
                const range = this.yearRange(msg);
                const journal = rt.journal;
                const entries = await this.queued(rt, () => journal.list(range.from, range.to));
                return { result: journalCsv(entries.reverse(), this.journalOptions(rt)) };
            }

            case 'journalPresets':
                // the button in the settings: { objects, sources, values } of the form → { native: { journalValues } }
                return { native: { journalValues: await this.journalPresets(msg) } };

            case 'endTrip': {
                const rt = this.findRuntime(msg.object);
                if (!rt) {
                    return { error: `Unknown object "${msg.object}"` };
                }
                rt.detector.finish(Date.now());
                return { result: 'ok' };
            }

            default:
                return { error: `Unknown command "${command}"` };
        }
    }

    private async onUnload(callback: () => void): Promise<void> {
        this.unloading = true;
        try {
            if (this.tickTimer) {
                this.clearInterval(this.tickTimer);
            }
            if (this.retentionTimer) {
                this.clearInterval(this.retentionTimer);
            }
            if (this.midnightTimer) {
                this.clearTimeout(this.midnightTimer);
            }
            const runtimes = Object.values(this.runtimes);
            for (const rt of runtimes) {
                rt.sources.forEach(source => source.destroy());
                this.stopWatchTimers(rt);
                if (rt.journalAnchorTimer) {
                    this.clearTimeout(rt.journalAnchorTimer);
                }
            }
            // keep the running trips, but do not block the shutdown for long
            await Promise.race([
                Promise.all(
                    runtimes.map(rt =>
                        rt.queue.then(async () => {
                            await this.saveCheckpoint(rt);
                            await this.saveWatchTrack(rt);
                        }),
                    ),
                ),
                // not this.delay(): it resolves at once while the adapter stops
                new Promise(resolve => globalThis.setTimeout(resolve, 3000)),
            ]);
            await this.saveGeocache();
        } catch {
            // ignore
        } finally {
            callback();
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<AdapterOptions> | undefined) => new TripsAdapter(options);
} else {
    // otherwise start the instance directly
    (() => new TripsAdapter())();
}
