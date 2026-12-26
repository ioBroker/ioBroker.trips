import type { JournalValueConfig, ObjectType } from '../types';
import { configNumber } from './objectSettings';
import { tripId } from './summary';
import { text } from './texts';

/**
 * Journal (Logbuch): entries at the departure and the arrival, every few hours underway, when the engine starts or
 * stops, when the anchor holds and when it comes up, and by hand. Each entry keeps the position, the place, the speed
 * and the values the settings name (air pressure, wind, engine...), and a comment that can be written later; every
 * change of a comment is kept in the entry.
 *
 * Stored per object and year in `<object>/journal-<year>.json`, oldest first.
 */
export type JournalEvent = 'start' | 'end' | 'hourly' | 'engineOn' | 'engineOff' | 'anchor' | 'anchorUp' | 'manual';

export const JOURNAL_EVENTS: JournalEvent[] = [
    'start',
    'end',
    'hourly',
    'engineOn',
    'engineOff',
    'anchor',
    'anchorUp',
    'manual',
];

/** One measured value of an entry, with its unit as it was when the entry was made */
export interface JournalValue {
    name: string;
    value: number | string | boolean;
    unit?: string;
}

/** An earlier comment of an entry */
export interface JournalEdit {
    /** When it was replaced */
    ts: number;
    /** The comment before, null: none */
    comment: string | null;
    /** Who replaced it: `state`, `message` or the sender of the message */
    source: string;
}

export interface JournalEntry {
    /** `YYYYMMDD-HHMMSS` of the time, `-2`... if there are several in one second */
    id: string;
    ts: number;
    event: JournalEvent;
    /** Start of the trip the entry belongs to */
    tripStart?: number;
    /** ID of the finished trip (only the arrival) */
    trip?: string;
    /** Not inside a privacy zone */
    lat?: number;
    lon?: number;
    /** The place of the settings (marina, bay...) that contains the position, else the address */
    place?: string;
    /** In the speed unit of the object */
    speed?: number;
    /** Degrees, over ground */
    course?: number;
    /** The trip so far (the arrival: the whole trip), in the distance unit of the object */
    distance?: number;
    /** Ms since the start of the trip (the arrival: the whole trip) */
    duration?: number;
    /** The ignition or the engine, if a source knows it */
    engine?: boolean;
    /** In the distance unit of the object */
    odometer?: number;
    /** Meters of chain out (boats with a chain counter) */
    chain?: number;
    values: JournalValue[];
    comment?: string;
    /** The comments before, oldest first */
    edits?: JournalEdit[];
}

/** The list of the entries goes back so many years at most */
const MAX_YEARS = 10;

/** Longest comment, characters */
const MAX_COMMENT = 2000;

/** Longest text value, characters */
const MAX_TEXT = 200;

/** A comment as stored: trimmed, empty is none */
export function normalizeComment(value: unknown): string | null {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
        return null;
    }
    const result = String(value).trim().substring(0, MAX_COMMENT);
    return result || null;
}

/**
 * Replaces the comment of an entry and keeps the one before
 *
 * @param entry the entry, changed in place
 * @param value the new comment; `null` or '' removes it
 * @param ts time of the change
 * @param source who changed it
 * @returns false if it is the same
 */
export function applyComment(entry: JournalEntry, value: unknown, ts: number, source: string): boolean {
    const comment = normalizeComment(value);
    const old = entry.comment ?? null;
    if (comment === old) {
        return false;
    }
    if (old !== null) {
        // the first comment of an entry is no change; replacing or removing one is
        (entry.edits ||= []).push({ ts, comment: old, source });
    }
    if (comment === null) {
        delete entry.comment;
    } else {
        entry.comment = comment;
    }
    return true;
}

/** A duration as text, e.g. the engine hours of nmea: `3908:18:00` or `3908:18` */
const DURATION_TEXT = /^(\d+):([0-5]?\d)(?::([0-5]?\d(?:\.\d+)?))?$/;

/**
 * The hours of a duration as text (`3908:18:00` → 3908.3), null if it is none
 *
 * @param text the text
 */
export function durationHours(text: string): number | null {
    const m = DURATION_TEXT.exec(text.trim());
    if (!m) {
        return null;
    }
    return Number(m[1]) + Number(m[2]) / 60 + Number(m[3] || 0) / 3600;
}

/**
 * A value of a state as it goes into an entry: numbers rounded, texts shortened, too old values left out. A
 * duration as text (`3908:18:00`) of a value in hours (unit `h`) becomes the number of hours.
 *
 * @param state the state
 * @param config the value of the settings, with the unit it is shown in
 * @param now the time of the entry
 */
export function journalValue(
    state: ioBroker.State | null | undefined,
    config: Pick<JournalValueConfig, 'digits' | 'maxAge'> & { unit?: string },
    now: number,
): number | string | boolean | null {
    if (!state || state.val === null || state.val === undefined) {
        return null;
    }
    const maxAge = configNumber(config.maxAge, 0);
    if (maxAge > 0 && now - (state.ts || 0) > maxAge * 60000) {
        return null;
    }
    let val = state.val;
    if (typeof val === 'boolean') {
        return val;
    }
    if (typeof val === 'string' && config.unit?.trim() === 'h') {
        val = durationHours(val) ?? val;
    }
    if (typeof val === 'number') {
        if (!Number.isFinite(val)) {
            return null;
        }
        const digits = Math.min(6, Math.max(0, Math.round(configNumber(config.digits, 2))));
        const factor = 10 ** digits;
        return Math.round(val * factor) / factor;
    }
    const result = String(val).trim().substring(0, MAX_TEXT);
    return result || null;
}

/** The values of the settings that belong to an object */
export function journalValuesOf(values: JournalValueConfig[] | undefined, object: string): JournalValueConfig[] {
    return (values || []).filter(
        v => v && v.object?.trim() === object && v.stateId?.trim() && v.name?.trim() && v.enabled !== false,
    );
}

/** Where the entries of the journal are stored */
export interface JournalStore {
    readJson<T>(path: string): Promise<T | null>;
    writeJson(path: string, data: unknown): Promise<void>;
}

/** The journal of one object: the entries of each year, read once when they are needed */
export class Journal {
    readonly #years = new Map<number, JournalEntry[]>();

    constructor(
        private readonly store: JournalStore,
        /** ID of the object, the folder of its files */
        private readonly object: string,
    ) {}

    #path(year: number): string {
        return `${this.object}/journal-${year}.json`;
    }

    /**
     * The entries of a year, oldest first
     *
     * @param year the year
     */
    async year(year: number): Promise<JournalEntry[]> {
        let entries = this.#years.get(year);
        if (!entries) {
            const read = await this.store.readJson<JournalEntry[]>(this.#path(year));
            entries = (Array.isArray(read) ? read : []).filter(e => e && typeof e.ts === 'number' && e.id);
            entries.sort((a, b) => a.ts - b.ts);
            this.#years.set(year, entries);
        }
        return entries;
    }

    async #save(year: number): Promise<void> {
        await this.store.writeJson(this.#path(year), await this.year(year));
    }

    /**
     * Adds an entry
     *
     * @param entry the entry without its ID
     * @returns the entry with its ID
     */
    async add(entry: Omit<JournalEntry, 'id'>): Promise<JournalEntry> {
        const year = new Date(entry.ts).getFullYear();
        const entries = await this.year(year);
        const base = tripId(entry.ts);
        let id = base;
        for (let i = 2; entries.some(e => e.id === id); i++) {
            id = `${base}-${i}`;
        }
        const added: JournalEntry = { id, ...entry };
        entries.push(added);
        entries.sort((a, b) => a.ts - b.ts);
        await this.#save(year);
        return added;
    }

    /**
     * The entry with this ID
     *
     * @param id `YYYYMMDD-HHMMSS`: the year is in it
     */
    async find(id: string): Promise<JournalEntry | null> {
        const year = parseInt(id.substring(0, 4), 10);
        if (!Number.isFinite(year)) {
            return null;
        }
        return (await this.year(year)).find(e => e.id === id) ?? null;
    }

    /** The newest entry: of this year or of the year before */
    async last(now: number = Date.now()): Promise<JournalEntry | null> {
        const year = new Date(now).getFullYear();
        for (const y of [year, year - 1]) {
            const entries = await this.year(y);
            if (entries.length) {
                return entries[entries.length - 1];
            }
        }
        return null;
    }

    /**
     * Changes the comment of an entry
     *
     * @param id the entry
     * @param comment the new comment
     * @param ts time of the change
     * @param source who changed it
     * @returns the entry, null if there is none with this ID
     */
    async comment(id: string, comment: unknown, ts: number, source: string): Promise<JournalEntry | null> {
        const entry = await this.find(id);
        if (!entry) {
            return null;
        }
        if (applyComment(entry, comment, ts, source)) {
            await this.#save(new Date(entry.ts).getFullYear());
        }
        return entry;
    }

    /**
     * The entries between two times, newest first
     *
     * @param from from this time on
     * @param to before this time
     */
    async list(from: number, to: number): Promise<JournalEntry[]> {
        const result: JournalEntry[] = [];
        // a year without a file is read once; not more than the years a journal can have
        const year = new Date().getFullYear();
        const first = Math.max(new Date(Math.max(from, 0)).getFullYear(), year - MAX_YEARS);
        const last = Number.isFinite(to) ? Math.min(new Date(to).getFullYear(), year + 1) : year + 1;
        for (let year = last; year >= first; year--) {
            const entries = await this.year(year);
            for (let i = entries.length - 1; i >= 0; i--) {
                if (entries[i].ts >= from && entries[i].ts < to) {
                    result.push(entries[i]);
                }
            }
        }
        return result;
    }

    /**
     * Takes the automatic entries of a trip out that was too short to be kept (moved in the harbour): the ones
     * with a comment stay
     *
     * @param tripStart the start of the trip
     * @returns how many were taken out
     */
    async dropTrip(tripStart: number): Promise<number> {
        const year = new Date(tripStart).getFullYear();
        const entries = await this.year(year);
        const kept = entries.filter(e => e.tripStart !== tripStart || e.event === 'manual' || e.comment);
        const dropped = entries.length - kept.length;
        if (dropped) {
            entries.splice(0, entries.length, ...kept);
            await this.#save(year);
        }
        return dropped;
    }

    /**
     * Takes the coordinates out of the entries before a time (the retention of the settings); the places stay
     *
     * @param before the time
     * @param years the years that may have such entries
     * @returns how many entries lost their coordinates
     */
    async forgetPositions(before: number, years: number[]): Promise<number> {
        let count = 0;
        for (const year of years) {
            const entries = await this.year(year);
            let changed = false;
            for (const entry of entries) {
                if (entry.ts < before && (entry.lat !== undefined || entry.lon !== undefined)) {
                    delete entry.lat;
                    delete entry.lon;
                    changed = true;
                    count++;
                }
            }
            if (changed) {
                await this.#save(year);
            }
        }
        return count;
    }
}

// ------------------------------------------------------------------ text and CSV

export interface JournalTextOptions {
    lang: ioBroker.Languages;
    distanceUnit: string;
    speedUnit: string;
    formatNumber: (value: number, digits: number) => string;
}

function valueText(value: JournalValue, options: JournalTextOptions): string {
    const v = value.value;
    const shown =
        typeof v === 'number'
            ? options.formatNumber(v, Math.min(6, (String(v).split('.')[1] || '').length))
            : typeof v === 'boolean'
              ? text(options.lang, v ? 'on' : 'off')
              : v;
    if (!value.unit) {
        return String(shown);
    }
    // 250°, but 12 kn
    return value.unit === '°' ? `${shown}°` : `${shown} ${value.unit}`;
}

/**
 * The entry in one line, e.g. for `journal.lastText` and the messenger: `Anchored 14:20, Marina, 35 m chain, ...`
 *
 * @param entry the entry
 * @param options language and units
 */
export function journalText(entry: JournalEntry, options: JournalTextOptions): string {
    const { lang, formatNumber } = options;
    const time = new Date(entry.ts).toLocaleTimeString(lang === 'zh-cn' ? 'zh-CN' : lang, {
        hour: '2-digit',
        minute: '2-digit',
    });
    const parts = [`${text(lang, `journal_${entry.event}`)} ${time}`];
    if (entry.place) {
        parts.push(entry.place);
    }
    if (entry.speed !== undefined && entry.event !== 'anchor') {
        parts.push(`${formatNumber(entry.speed, 1)} ${options.speedUnit}`);
    }
    if (entry.distance !== undefined && (entry.event === 'end' || entry.event === 'hourly')) {
        parts.push(`${formatNumber(entry.distance, 1)} ${options.distanceUnit}`);
    }
    if (entry.chain !== undefined && entry.chain > 0) {
        parts.push(text(lang, 'journalChain', { chain: formatNumber(entry.chain, 0) }));
    }
    for (const value of entry.values) {
        parts.push(`${value.name} ${valueText(value, options)}`);
    }
    if (entry.comment) {
        parts.push(`"${entry.comment}"`);
    }
    return parts.join(', ');
}

function csvField(value: string | number | null | undefined): string {
    if (value === null || value === undefined) {
        return '';
    }
    const s = String(value);
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Byte order mark: Excel reads the file as UTF-8 only with it */
const BOM = String.fromCharCode(0xfeff);

/**
 * The journal as CSV (separated by `;`, as Excel expects it in most countries): one column for each value name that
 * occurs, with the unit in the head if all entries have the same one
 *
 * @param entries oldest first
 * @param options language and units
 */
export function journalCsv(entries: JournalEntry[], options: JournalTextOptions): string {
    const { lang, formatNumber } = options;
    const t = (key: string): string => text(lang, key);
    const locale = lang === 'zh-cn' ? 'zh-CN' : lang;
    // the value columns in the order they first occur, with their unit if it is always the same
    const names: string[] = [];
    const units = new Map<string, string | null>();
    for (const entry of entries) {
        for (const value of entry.values) {
            if (!units.has(value.name)) {
                names.push(value.name);
                units.set(value.name, value.unit ?? '');
            } else if (units.get(value.name) !== (value.unit ?? '')) {
                units.set(value.name, null);
            }
        }
    }
    const head = [
        t('date'),
        t('journalTime'),
        t('journalEvent'),
        t('journalPlace'),
        t('journalLatitude'),
        t('journalLongitude'),
        `${t('journalSpeed')} (${options.speedUnit})`,
        `${t('journalCourse')} (°)`,
        `${t('distance')} (${options.distanceUnit})`,
        t('journalEngine'),
        `${t('journalChainHead')} (m)`,
        ...names.map(name => (units.get(name) ? `${name} (${units.get(name)})` : name)),
        t('journalComment'),
    ];
    const lines = [head.map(csvField).join(';')];
    for (const entry of entries) {
        const date = new Date(entry.ts);
        const values = new Map(entry.values.map(v => [v.name, v]));
        const fields: (string | number | undefined)[] = [
            date.toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }),
            date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
            t(`journal_${entry.event}`),
            entry.place,
            entry.lat?.toFixed(6),
            entry.lon?.toFixed(6),
            entry.speed !== undefined ? formatNumber(entry.speed, 1) : undefined,
            entry.course !== undefined ? Math.round(entry.course) : undefined,
            entry.distance !== undefined ? formatNumber(entry.distance, 1) : undefined,
            entry.engine === undefined ? undefined : t(entry.engine ? 'on' : 'off'),
            entry.chain !== undefined ? formatNumber(entry.chain, 0) : undefined,
            ...names.map(name => {
                const value = values.get(name);
                if (!value) {
                    return undefined;
                }
                // without the unit when the head has it
                return units.get(name) !== null
                    ? valueText({ ...value, unit: undefined }, options)
                    : valueText(value, options);
            }),
            entry.comment,
        ];
        lines.push(fields.map(csvField).join(';'));
    }
    return `${BOM}${lines.join('\r\n')}\r\n`;
}

// ------------------------------------------------------------------ presets

/** A value the presets look for */
interface PresetValue {
    /** Key of the name in `texts.ts`: `journalValue_<key>` */
    key: string;
    /** State IDs, the best first; `*` for the instance */
    candidates: string[];
    digits: number;
    /** Minutes, 0: no limit */
    maxAge: number;
}

const WEATHER_TEXT = [
    'open-meteo-weather.*.weather.current.weather_text',
    'openweathermap.*.forecast.current.state',
    'daswetter.*.NextHours.Location_1.Day_1.current.symbol_desc',
];
const AIR_TEMPERATURE_WEATHER = [
    'open-meteo-weather.*.weather.current.temperature_2m',
    'openweathermap.*.forecast.current.temperature',
];
const PRESSURE_WEATHER = [
    'open-meteo-weather.*.weather.current.pressure_msl',
    'openweathermap.*.forecast.current.pressure',
];

/** The values of each object type: the sensors of the boat first, then a weather adapter */
const PRESETS: Record<ObjectType, PresetValue[]> = {
    boat: [
        {
            key: 'pressure',
            candidates: [
                'nmea.*.actualPressure.pressure',
                'nmea.*.environmentalParameters.atmosphericPressure',
                ...PRESSURE_WEATHER,
            ],
            digits: 0,
            maxAge: 60,
        },
        { key: 'weather', candidates: WEATHER_TEXT, digits: 0, maxAge: 180 },
        {
            key: 'wind',
            candidates: [
                'nmea.*.windData.windSpeedAverage',
                'nmea.*.windData.windSpeedTrue',
                'open-meteo-weather.*.weather.current.wind_speed_10m',
                'openweathermap.*.forecast.current.windSpeed',
            ],
            digits: 1,
            maxAge: 30,
        },
        {
            key: 'gusts',
            candidates: [
                'nmea.*.windData.windSpeedMax',
                'open-meteo-weather.*.weather.current.wind_gusts_10m',
                'openweathermap.*.forecast.current.windGust',
            ],
            digits: 1,
            maxAge: 30,
        },
        {
            key: 'windDirection',
            candidates: [
                'nmea.*.windData.windDirectionAverage',
                'nmea.*.windData.windDirectionTrue',
                'open-meteo-weather.*.weather.current.wind_direction_10m',
                'openweathermap.*.forecast.current.windDirection',
            ],
            digits: 0,
            maxAge: 30,
        },
        { key: 'waves', candidates: ['witmotion.*.waves.height'], digits: 1, maxAge: 30 },
        {
            key: 'airTemperature',
            candidates: [
                'nmea.*.temperature.actualTemperatureOutside_Temperature',
                'nmea.*.environmentalParameters.outsideTemperature',
                ...AIR_TEMPERATURE_WEATHER,
            ],
            digits: 1,
            maxAge: 60,
        },
        {
            key: 'waterTemperature',
            candidates: [
                'nmea.*.temperature.actualTemperatureSea_Temperature',
                'nmea.*.environmentalParameters.waterTemperature',
            ],
            digits: 1,
            maxAge: 60,
        },
        {
            key: 'depth',
            candidates: ['nmea.*.waterDepth.waterDepthTrue', 'nmea.*.waterDepth.depth'],
            digits: 1,
            maxAge: 10,
        },
        { key: 'engineTemperature', candidates: ['nmea.*.engineParametersDynamic.temperature'], digits: 0, maxAge: 10 },
        { key: 'rpm', candidates: ['nmea.*.engineParametersRapidUpdate.speed'], digits: 0, maxAge: 10 },
        { key: 'engineHours', candidates: ['nmea.*.engineParametersDynamic.totalEngineHours'], digits: 1, maxAge: 0 },
        { key: 'battery', candidates: ['nmea.*.batteryStatus.voltage'], digits: 1, maxAge: 60 },
    ],
    car: [
        { key: 'weather', candidates: WEATHER_TEXT, digits: 0, maxAge: 180 },
        { key: 'airTemperature', candidates: AIR_TEMPERATURE_WEATHER, digits: 1, maxAge: 120 },
    ],
    person: [
        { key: 'weather', candidates: WEATHER_TEXT, digits: 0, maxAge: 180 },
        { key: 'airTemperature', candidates: AIR_TEMPERATURE_WEATHER, digits: 1, maxAge: 120 },
    ],
    other: [
        { key: 'weather', candidates: WEATHER_TEXT, digits: 0, maxAge: 180 },
        { key: 'airTemperature', candidates: AIR_TEMPERATURE_WEATHER, digits: 1, maxAge: 120 },
        { key: 'pressure', candidates: PRESSURE_WEATHER, digits: 0, maxAge: 120 },
    ],
};

/** A sensor of the boat is taken while its value is newer than this; otherwise the newest candidate wins */
const FRESH_MS = 24 * 3600000;

/** A state the presets found */
export interface FoundState {
    id: string;
    unit?: string;
    /** Time stamp of its value, 0 if it has none */
    ts: number;
}

/**
 * The values of the presets for one object: for each one the first candidate with a fresh value, else the one
 * with the newest value (a pressure sensor that sends no more loses against a weather adapter)
 *
 * @param type the object type
 * @param find the states that match an ID with `*`
 * @param nmea the instance of the nmea source of the object, e.g. `nmea.0`: its states win over other instances
 * @param lang the language of the names
 * @param now the time
 */
export async function presetValues(
    type: ObjectType,
    find: (pattern: string) => Promise<FoundState[]>,
    nmea: string,
    lang: ioBroker.Languages,
    now: number = Date.now(),
): Promise<Omit<JournalValueConfig, 'object'>[]> {
    const result: Omit<JournalValueConfig, 'object'>[] = [];
    for (const preset of PRESETS[type] || PRESETS.other) {
        let best: FoundState | null = null;
        for (const candidate of preset.candidates) {
            const pattern = nmea && candidate.startsWith('nmea.*.') ? `${nmea}.${candidate.substring(7)}` : candidate;
            const found = (await find(pattern)).sort((a, b) => b.ts - a.ts)[0];
            if (!found?.ts) {
                continue;
            }
            if (now - found.ts < FRESH_MS) {
                best = found;
                break;
            }
            if (!best || found.ts > best.ts) {
                best = found;
            }
        }
        if (best) {
            result.push({
                enabled: true,
                name: text(lang, `journalValue_${preset.key}`),
                stateId: best.id,
                unit: best.unit ?? '',
                digits: preset.digits,
                maxAge: preset.maxAge || '',
            });
        }
    }
    return result;
}
