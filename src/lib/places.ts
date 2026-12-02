import type { PlaceConfig } from '../types';
import { distance } from './geo';

export interface Place {
    name: string;
    lat: number;
    lon: number;
    /** Meters */
    radius: number;
    privacy: boolean;
}

export function parsePlaces(config: PlaceConfig[] | undefined): Place[] {
    const places: Place[] = [];
    for (const item of config || []) {
        const lat = parseFloat(String(item.latitude).replace(',', '.'));
        const lon = parseFloat(String(item.longitude).replace(',', '.'));
        const radius = parseFloat(String(item.radius));
        if (!item.name || !Number.isFinite(lat) || !Number.isFinite(lon)) {
            continue;
        }
        places.push({
            name: item.name.trim(),
            lat,
            lon,
            radius: Number.isFinite(radius) && radius > 0 ? radius : 100,
            privacy: !!item.privacy,
        });
    }
    return places;
}

/** The nearest place that contains the position */
export function findPlace(places: Place[], lat: number, lon: number): Place | null {
    let best: Place | null = null;
    let bestDistance = Infinity;
    for (const place of places) {
        const d = distance(place.lat, place.lon, lat, lon);
        if (d <= place.radius && d < bestDistance) {
            best = place;
            bestDistance = d;
        }
    }
    return best;
}

/** Inside a place whose positions must not be stored */
export function isPrivate(places: Place[], lat: number, lon: number): Place | null {
    for (const place of places) {
        if (place.privacy && distance(place.lat, place.lon, lat, lon) <= place.radius) {
            return place;
        }
    }
    return null;
}

/** Nominatim asks for max. one request per second */
const MIN_INTERVAL = 1100;
const MAX_CACHE = 5000;
/** Key of the cache that names the languages it was filled with: other languages start an empty cache */
const CACHE_VERSION_KEY = '#version';

/** Greek letters: written in Latin letters for readers of other languages */
const GREEK = /\p{Script=Greek}/u;

/** Two Greek letters that are one sound; at the start of a word some are written differently */
const GREEK_PAIRS: Record<string, [string, string?]> = {
    ου: ['ou'],
    αι: ['ai'],
    ει: ['ei'],
    οι: ['oi'],
    αυ: ['av'],
    ευ: ['ev'],
    ηυ: ['iv'],
    μπ: ['mp', 'b'],
    ντ: ['nt', 'd'],
    γκ: ['gk', 'g'],
    γγ: ['ng'],
    γχ: ['nch'],
    τσ: ['ts'],
    τζ: ['tz'],
};

const GREEK_LETTERS: Record<string, string> = {
    α: 'a',
    β: 'v',
    γ: 'g',
    δ: 'd',
    ε: 'e',
    ζ: 'z',
    η: 'i',
    θ: 'th',
    ι: 'i',
    κ: 'k',
    λ: 'l',
    μ: 'm',
    ν: 'n',
    ξ: 'x',
    ο: 'o',
    π: 'p',
    ρ: 'r',
    σ: 's',
    ς: 's',
    τ: 't',
    υ: 'y',
    φ: 'f',
    χ: 'ch',
    ψ: 'ps',
    ω: 'o',
};

/** Administrative words before a name, which say nothing in a logbook: "Municipal unit of ..." */
const GREEK_PREFIXES = /(^|,\s*)(Δημοτική Ενότητα|Δημοτική Κοινότητα|Τοπική Κοινότητα|Δήμος|Περιφερειακή Ενότητα)\s+/gu;

/** The text has Greek letters */
export function hasGreek(text: string | undefined | null): boolean {
    return !!text && GREEK.test(text);
}

/**
 * Greek in Latin letters (after ELOT 743, simplified): `Νυδρίου - Βασιλικής` → `Nydriou - Vasilikis`
 *
 * @param text any text; what is not Greek stays
 */
export function transliterateGreek(text: string): string {
    if (!GREEK.test(text)) {
        return text;
    }
    // the Greek letters without accents and diaeresis: ά → α, ϊ → ι (an ü of another language stays)
    const plain = text.replace(/\p{Script=Greek}/gu, char => char.normalize('NFD').replace(/\p{Mn}/gu, ''));
    let result = '';
    for (let i = 0; i < plain.length; i++) {
        const char = plain[i];
        const lower = char.toLowerCase();
        const upper = char !== lower;
        const startOfWord = i === 0 || !/\p{L}/u.test(plain[i - 1]);
        let latin: string | undefined;
        const pair = GREEK_PAIRS[(lower + (plain[i + 1] || '')).toLowerCase()];
        if (pair) {
            latin = (startOfWord && pair[1]) || pair[0];
            // αυ, ευ, ηυ: f before a voiceless consonant and at the end of a word (Λευκάδα → Lefkada)
            if (latin.endsWith('v') && !/[\p{L}]/u.test(plain[i + 2] || '')) {
                latin = `${latin.slice(0, -1)}f`;
            } else if (latin.endsWith('v') && 'θκξπστφχψ'.includes((plain[i + 2] || '').toLowerCase())) {
                latin = `${latin.slice(0, -1)}f`;
            }
            i++;
        } else {
            latin = GREEK_LETTERS[lower];
        }
        if (latin === undefined) {
            result += char;
            continue;
        }
        if (upper) {
            const next = plain[i + 1];
            // a word in capitals stays in capitals
            const allCaps = !!next && next !== next.toLowerCase();
            latin = allCaps ? latin.toUpperCase() : latin[0].toUpperCase() + latin.slice(1);
        }
        result += latin;
    }
    return result;
}

/**
 * The languages asked from Nominatim: the one of the system, then English - for names that have no name in the
 * language of the system (`Accept-Language: de,en`)
 *
 * @param language the language of the system
 */
export function acceptLanguage(language: string): string {
    const lang = language === 'zh-cn' ? 'zh' : language || 'en';
    return lang === 'en' ? 'en' : `${lang},en`;
}

/**
 * Reverse geocoding with OpenStreetMap Nominatim, with a cache (~11 m grid) and a rate limit.
 * Only used if enabled in the settings: it sends the positions to openstreetmap.org.
 */
export class Geocoder {
    private cache: Record<string, string> = {};
    private queue: Promise<unknown> = Promise.resolve();
    private lastRequest = 0;
    private changed = false;

    private readonly languages: string;

    constructor(
        private readonly userAgent: string,
        private readonly language: string,
        private readonly log: ioBroker.Logger,
        /** `adapter.delay`: stops with the adapter */
        private readonly delay: (ms: number) => Promise<void>,
    ) {
        this.languages = acceptLanguage(language);
    }

    /** The version of the cache: the languages, and the version of the formatting */
    private get version(): string {
        return `${this.languages}|2`;
    }

    load(cache: Record<string, string> | null): void {
        if (cache && typeof cache === 'object' && cache[CACHE_VERSION_KEY] === this.version) {
            this.cache = cache;
        } else {
            // asked in another language, or before English came after it: ask again
            this.cache = {};
            this.changed = !!cache;
        }
        delete this.cache[CACHE_VERSION_KEY];
    }

    /**
     * A name as the logbook shows it: Greek in Latin letters, if the language of the system is not Greek
     *
     * @param name a name from Nominatim
     */
    readable(name: string): string {
        if (this.language === 'el' || !GREEK.test(name)) {
            return name;
        }
        return transliterateGreek(name.replace(GREEK_PREFIXES, '$1')).trim();
    }

    /** The cache, if it changed since the last call */
    takeChanges(): Record<string, string> | null {
        if (!this.changed) {
            return null;
        }
        this.changed = false;
        const keys = Object.keys(this.cache);
        if (keys.length > MAX_CACHE) {
            for (const key of keys.slice(0, keys.length - MAX_CACHE)) {
                delete this.cache[key];
            }
        }
        return { ...this.cache, [CACHE_VERSION_KEY]: this.version };
    }

    reverse(lat: number, lon: number): Promise<string | null> {
        const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
        if (key in this.cache) {
            return Promise.resolve(this.cache[key] || null);
        }
        const job = this.queue.then(() => this.request(key, lat, lon));
        this.queue = job.catch(() => null);
        return job;
    }

    private async request(key: string, lat: number, lon: number): Promise<string | null> {
        if (key in this.cache) {
            return this.cache[key] || null;
        }
        const pause = this.lastRequest + MIN_INTERVAL - Date.now();
        if (pause > 0) {
            await this.delay(pause);
        }
        this.lastRequest = Date.now();
        try {
            const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`;
            const response = await fetch(url, {
                headers: { 'User-Agent': this.userAgent, 'Accept-Language': this.languages },
                signal: AbortSignal.timeout(10000),
            });
            if (!response.ok) {
                this.log.debug(`Nominatim: HTTP ${response.status}`);
                return null;
            }
            const json: any = await response.json();
            const address = formatAddress(json);
            const text = address ? this.readable(address) : null;
            // remember also "nothing here" (open sea), so it is not asked again
            this.cache[key] = text || '';
            this.changed = true;
            return text;
        } catch (e) {
            this.log.debug(`Nominatim: ${e.message}`);
            return null;
        }
    }
}

/** "Street 1, City" from a Nominatim answer */
export function formatAddress(json: any): string | null {
    if (!json || json.error) {
        return null;
    }
    const a = json.address || {};
    const street = a.road || a.pedestrian || a.footway || a.path || a.square || a.marina || a.harbour;
    const streetPart = street ? (a.house_number ? `${street} ${a.house_number}` : street) : json.name || '';
    const city = a.city || a.town || a.village || a.hamlet || a.municipality || a.suburb || a.county || '';
    const parts = [streetPart, city].filter(p => !!p);
    if (parts.length) {
        return parts.join(', ');
    }
    if (typeof json.display_name === 'string') {
        return json.display_name.split(',').slice(0, 2).join(',').trim() || null;
    }
    return null;
}
