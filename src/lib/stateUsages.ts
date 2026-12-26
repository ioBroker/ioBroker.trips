/**
 * Which foreign states the instance uses - the answer to the message `getStateUsages`, which admin sends to every
 * instance with `common.supportedMessages.stateUsages`. admin shows it in the object browser (tab "Usage", markers in
 * the tree) and warns with it before an object is deleted.
 *
 * The states come from the settings (`native`): the sources with their presets, the consumption, price and odometer
 * states, the anchor watch of the boats and the speech output. The settings do not change while the instance runs (a
 * change restarts it), so they are analyzed once; the places are put into words per language.
 */
import { journalValuesOf } from './journal';
import type { TrackedObjectConfig, TripsAdapterConfig } from '../types';
import { resolveSource, type ObjectExists, type ResolvedSource } from './source';
import { resolveAnchorStates, type GetObject } from './anchorStates';
import { shouldSpeak, speechTargets } from './speech';

// The contract of js-controller (`StateUsagesRequest`, `StateUsagesAnswer`, `StateUsage` in objects.d.ts). The
// published @iobroker/types may not have it yet, so it is repeated here.

/** read: the value is read or shown, write: it is written or controlled, trigger: its change starts something */
export type StateUsageAccess = 'read' | 'write' | 'trigger';

/** The request of admin */
export interface StateUsagesRequest {
    /** Only the usages of these IDs. Without it: all usages */
    ids?: string[];
    /** Language of the texts in `StateUsage.where` */
    lang?: ioBroker.Languages;
}

/** The answer to `getStateUsages` */
export interface StateUsagesAnswer {
    version: 1;
    usages: StateUsage[];
    error?: string;
}

/** One usage of a state: one entry per ID and place */
export interface StateUsage {
    /** ID of the state or object, or a pattern if `pattern` is set */
    id: string;
    /** `*` wildcard (like subscribeForeignStates) or a regular expression as `/.../flags` */
    pattern?: boolean;
    access?: StateUsageAccess[];
    /** The place, coarse to fine, in the requested language, e.g. `['VitaNova', 'Source 1 (nmea.0)', 'Speed']` */
    where: string[];
    /** The object that holds the usage: the instance object, the settings are in its `native` */
    objectId?: string;
    /** Starting with `#`: a route inside admin; otherwise a URL */
    link?: string;
    /** false if the usage is not active now (the object or the source is switched off) */
    active?: boolean;
    /** Only seen at runtime */
    runtime?: boolean;
}

/** The words of the places: the labels of the settings (admin/i18n), so they read as there */
const WORDS = {
    'Source %s': {
        en: 'Source %s',
        de: 'Quelle %s',
        ru: 'Источник %s',
        pt: 'Fonte %s',
        nl: 'Bron %s',
        fr: 'Source %s',
        it: 'Sorgente %s',
        es: 'Fuente %s',
        pl: 'Źródło %s',
        uk: 'Джерело %s',
        'zh-cn': '数据源 %s',
    },
    Position: {
        en: 'Position',
        de: 'Position',
        ru: 'Позиция',
        pt: 'Posição',
        nl: 'Positie',
        fr: 'Position',
        it: 'Posizione',
        es: 'Posición',
        pl: 'Pozycja',
        uk: 'Позиція',
        'zh-cn': '位置',
    },
    Latitude: {
        en: 'Latitude',
        de: 'Breitengrad',
        ru: 'Широта',
        pt: 'Latitude',
        nl: 'Breedtegraad',
        fr: 'Latitude',
        it: 'Latitudine',
        es: 'Latitud',
        pl: 'Szerokość geograficzna',
        uk: 'Широта',
        'zh-cn': '纬度',
    },
    Longitude: {
        en: 'Longitude',
        de: 'Längengrad',
        ru: 'Долгота',
        pt: 'Longitude',
        nl: 'Lengtegraad',
        fr: 'Longitude',
        it: 'Longitudine',
        es: 'Longitud',
        pl: 'Długość geograficzna',
        uk: 'Довгота',
        'zh-cn': '经度',
    },
    Speed: {
        en: 'Speed',
        de: 'Geschwindigkeit',
        ru: 'Скорость',
        pt: 'Velocidade',
        nl: 'Snelheid',
        fr: 'Vitesse',
        it: 'Velocità',
        es: 'Velocidad',
        pl: 'Prędkość',
        uk: 'Швидкість',
        'zh-cn': '速度',
    },
    'Ignition / engine': {
        en: 'Ignition / engine',
        de: 'Zündung / Motor',
        ru: 'Зажигание/двигатель',
        pt: 'Ignição / motor',
        nl: 'Ontsteking/motor',
        fr: 'Allumage / moteur',
        it: 'Accensione/motore',
        es: 'Encendido / motor',
        pl: 'Zapłon/silnik',
        uk: 'Запалювання / двигун',
        'zh-cn': '点火/发动机',
    },
    Accuracy: {
        en: 'Accuracy',
        de: 'Genauigkeit',
        ru: 'Точность',
        pt: 'Precisão',
        nl: 'Nauwkeurigheid',
        fr: 'Précision',
        it: 'Precisione',
        es: 'Exactitud',
        pl: 'Dokładność',
        uk: 'Точність',
        'zh-cn': '准确性',
    },
    Altitude: {
        en: 'Altitude',
        de: 'Höhe',
        ru: 'Высота',
        pt: 'Altitude',
        nl: 'Hoogte',
        fr: 'Altitude',
        it: 'Altitudine',
        es: 'Altitud',
        pl: 'Wysokość',
        uk: 'Висота',
        'zh-cn': '高度',
    },
    'Time of the position': {
        en: 'Time of the position',
        de: 'Zeit der Position',
        ru: 'Время позиции',
        pt: 'Hora da posição',
        nl: 'Tijd van de positie',
        fr: 'Heure de la position',
        it: 'Orario della posizione',
        es: 'Hora de la posición',
        pl: 'Czas pozycji',
        uk: 'Час позиції',
        'zh-cn': '位置时间',
    },
    'Position confirmation': {
        en: 'Position confirmation',
        de: 'Bestätigung der Position',
        ru: 'Подтверждение позиции',
        pt: 'Confirmação da posição',
        nl: 'Bevestiging van de positie',
        fr: 'Confirmation de la position',
        it: 'Conferma della posizione',
        es: 'Confirmación de la posición',
        pl: 'Potwierdzenie pozycji',
        uk: 'Підтвердження позиції',
        'zh-cn': '位置确认',
    },
    'State of the consumption': {
        en: 'State of the consumption',
        de: 'Datenpunkt des Verbrauchs',
        ru: 'Состояние расхода',
        pt: 'Estado do consumo',
        nl: 'Datapunt van het verbruik',
        fr: 'État de la consommation',
        it: 'Stato del consumo',
        es: 'Estado del consumo',
        pl: 'Stan zużycia',
        uk: 'Стан витрати',
        'zh-cn': '消耗状态',
    },
    'Price state': {
        en: 'Price state',
        de: 'Preis-Datenpunkt',
        ru: 'Состояние цены',
        pt: 'Estado do preço',
        nl: 'Datapunt voor de prijs',
        fr: 'État du prix',
        it: 'Stato del prezzo',
        es: 'Estado del precio',
        pl: 'Stan ceny',
        uk: 'Стан ціни',
        'zh-cn': '价格状态',
    },
    'Odometer state': {
        en: 'Odometer state',
        de: 'Datenpunkt Kilometerstand',
        ru: 'Состояние пробега',
        pt: 'Estado do odómetro',
        nl: 'Datapunt kilometerstand',
        fr: 'État du compteur kilométrique',
        it: 'Stato del contachilometri',
        es: 'Estado del cuentakilómetros',
        pl: 'Stan licznika kilometrów',
        uk: 'Стан пробігу',
        'zh-cn': '里程状态',
    },
    'Anchor watch / position watch': {
        en: 'Anchor watch / position watch',
        de: 'Ankerwache / Positionswache',
        ru: 'Якорная вахта / охрана позиции',
        pt: 'Vigia de âncora / vigia de posição',
        nl: 'Ankerwacht / positiebewaking',
        fr: "Veille d'ancre / surveillance de position",
        it: "Guardia all'ancora / sorveglianza della posizione",
        es: 'Guardia de fondeo / vigilancia de posición',
        pl: 'Wachta kotwiczna / straż pozycji',
        uk: 'Якірна вахта / охорона позиції',
        'zh-cn': '锚位监视 / 位置监视',
    },
    'Chain counter (m)': {
        en: 'Chain counter (m)',
        de: 'Kettenzähler (m)',
        ru: 'Счётчик цепи (м)',
        pt: 'Contador de corrente (m)',
        nl: 'Kettingteller (m)',
        fr: 'Compteur de chaîne (m)',
        it: 'Contacatena (m)',
        es: 'Contador de cadena (m)',
        pl: 'Licznik łańcucha (m)',
        uk: 'Лічильник ланцюга (м)',
        'zh-cn': '锚链计数器（米）',
    },
    'Depth (m)': {
        en: 'Depth (m)',
        de: 'Tiefe (m)',
        ru: 'Глубина (м)',
        pt: 'Profundidade (m)',
        nl: 'Diepte (m)',
        fr: 'Profondeur (m)',
        it: 'Profondità (m)',
        es: 'Profundidad (m)',
        pl: 'Głębokość (m)',
        uk: 'Глибина (м)',
        'zh-cn': '水深（米）',
    },
    'Heading (°)': {
        en: 'Heading (°)',
        de: 'Kurs (°)',
        ru: 'Курс (°)',
        pt: 'Rumo (°)',
        nl: 'Koers (°)',
        fr: 'Cap (°)',
        it: 'Prua (°)',
        es: 'Rumbo (°)',
        pl: 'Kurs (°)',
        uk: 'Курс (°)',
        'zh-cn': '航向 (°)',
    },
    'Connection of the heading source': {
        en: 'Connection of the heading source',
        de: 'Verbindung der Kursquelle',
        ru: 'Соединение источника курса',
        pt: 'Ligação da fonte do rumo',
        nl: 'Verbinding van de koersbron',
        fr: 'Connexion de la source du cap',
        it: 'Connessione della sorgente della prua',
        es: 'Conexión de la fuente del rumbo',
        pl: 'Połączenie źródła kursu',
        uk: 'Зʼєднання джерела курсу',
        'zh-cn': '航向数据源的连接',
    },
    'State for the speech output': {
        en: 'State for the speech output',
        de: 'Datenpunkt für die Sprachausgabe',
        ru: 'Состояние для голосового вывода',
        pt: 'Estado para a saída de voz',
        nl: 'State voor de spraakuitvoer',
        fr: 'État pour la sortie vocale',
        it: 'Stato per l’uscita vocale',
        es: 'Estado para la salida de voz',
        pl: 'Stan dla komunikatów głosowych',
        uk: 'Стан для голосового виводу',
        'zh-cn': '语音输出状态',
    },
    Journal: {
        en: 'Journal',
        de: 'Logbuch',
        ru: 'Бортовой журнал',
        pt: 'Diário de viagem',
        nl: 'Logboek',
        fr: 'Journal de bord',
        it: 'Giornale di bordo',
        es: 'Cuaderno de bitácora',
        pl: 'Dziennik',
        uk: 'Бортовий журнал',
        'zh-cn': '日志',
    },
} satisfies Record<string, ioBroker.Translated>;

type Word = keyof typeof WORDS;

/** A part of a place: a text as it is (the name of an object) or a word, with the text for `%s` */
type Part = string | { word: Word; arg?: string };

/** A usage before it is put into words */
export interface RawUsage {
    id: string;
    access: StateUsageAccess[];
    where: Part[];
    active: boolean;
}

/** The states of a source and how they are called in the settings */
const SOURCE_FIELDS: [keyof ResolvedSource, Word][] = [
    ['positionId', 'Position'],
    ['latitudeId', 'Latitude'],
    ['longitudeId', 'Longitude'],
    ['speedId', 'Speed'],
    ['ignitionId', 'Ignition / engine'],
    ['accuracyId', 'Accuracy'],
    ['altitudeId', 'Altitude'],
    ['timestampId', 'Time of the position'],
    ['aliveId', 'Position confirmation'],
];

/** The modes of the consumption that read a state */
const MEASURED_MODES = ['counter', 'level', 'rate'];

/** What the analysis reads */
export interface AnalyzeDeps {
    /** Whether an object exists: some presets of the sources choose between states */
    exists: ObjectExists;
    /** Reads an object: the nmea instance (its chain counter) and the states of the anchor watch */
    getObject: GetObject;
    /** The ID of a tracked object from its name, like the adapter builds it */
    objectId: (name: string) => string;
}

/**
 * Lists every foreign state the settings name, the way the adapter resolves them when it starts:
 * - the states of each source, after its preset (nmea, serial-gps, teltonika): read, every change is a position, a
 *   speed or the ignition (trigger)
 * - the measured consumption (counter, level, rate): read and followed (trigger); the price and the odometer: read
 *   at the start and at the end of a trip
 * - the anchor watch of a boat: the chain counter, the depth, the heading and the connection of the instance of the
 *   heading, its own states or those of its nmea source; read and followed (trigger)
 * - the values of the journal of an object: read when an entry is made
 * - the states of the speech output: written; not active if no object speaks
 *
 * A usage of an object or a source that is switched off is not active.
 *
 * @param config the settings of the instance
 * @param deps reads the objects
 */
export async function analyzeConfig(config: Partial<TripsAdapterConfig>, deps: AnalyzeDeps): Promise<RawUsage[]> {
    const usages: RawUsage[] = [];
    const add = (id: unknown, access: StateUsageAccess[], where: Part[], active: boolean): void => {
        if (typeof id === 'string' && id.trim()) {
            usages.push({ id: id.trim(), access, where, active });
        }
    };
    const objects = (Array.isArray(config.objects) ? config.objects : []).filter(
        (obj): obj is TrackedObjectConfig => !!obj && typeof obj.name === 'string' && !!obj.name.trim(),
    );
    const sources = Array.isArray(config.sources) ? config.sources : [];

    const seen = new Set<string>();
    for (const obj of objects) {
        const name = obj.name.trim();
        const id = deps.objectId(name);
        if (seen.has(id)) {
            // the adapter ignores an object that is configured twice
            continue;
        }
        seen.add(id);
        const active = !!obj.enabled;

        // like findRuntime(): a source names its object by its name or its ID
        let nmea = '';
        let nmeaOff = '';
        for (let i = 0; i < sources.length; i++) {
            const source = sources[i];
            const of = typeof source?.object === 'string' ? source.object.trim() : '';
            if (!of || (of !== name && of !== id && deps.objectId(of) !== id)) {
                continue;
            }
            const resolved = await resolveSource(source, deps.exists);
            if (!resolved) {
                continue;
            }
            const on = active && !!source.enabled;
            const place: Part = { word: 'Source %s', arg: `${i + 1} (${resolved.label})` };
            for (const [field, word] of SOURCE_FIELDS) {
                add(resolved[field], ['read', 'trigger'], [name, place, { word }], on);
            }
            if (resolved.type === 'nmea') {
                if (source.enabled && !nmea) {
                    nmea = resolved.label;
                } else if (!nmeaOff) {
                    nmeaOff = resolved.label;
                }
            }
        }

        if (MEASURED_MODES.includes(obj.consumptionMode)) {
            add(obj.consumptionStateId, ['read', 'trigger'], [name, { word: 'State of the consumption' }], active);
        }
        // the price counts only with a consumption
        add(
            obj.priceStateId,
            ['read'],
            [name, { word: 'Price state' }],
            active && !!obj.consumptionMode && obj.consumptionMode !== 'none',
        );
        add(obj.odometerId, ['read'], [name, { word: 'Odometer state' }], active);

        if (obj.type === 'boat') {
            // a boat that is switched off has no running sources: the nmea source it would take
            const anchor = await resolveAnchorStates(obj, nmea || (active ? '' : nmeaOff), deps.getObject);
            if (anchor) {
                const watch: Part = { word: 'Anchor watch / position watch' };
                add(anchor.chainId, ['read', 'trigger'], [name, watch, { word: 'Chain counter (m)' }], active);
                add(anchor.depthId, ['read', 'trigger'], [name, watch, { word: 'Depth (m)' }], active);
                add(anchor.headingId, ['read', 'trigger'], [name, watch, { word: 'Heading (°)' }], active);
                add(
                    anchor.onlineId,
                    ['read', 'trigger'],
                    [name, watch, { word: 'Connection of the heading source' }],
                    active,
                );
            }
        }

        for (const value of journalValuesOf(config.journalValues, name)) {
            add(value.stateId, ['read'], [name, { word: 'Journal' }, value.name.trim()], active && !!obj.journal);
        }
    }

    const speaking = objects.some(obj => obj.enabled && shouldSpeak(obj.watchSpeech, true));
    for (const id of speechTargets(typeof config.speechIds === 'string' ? config.speechIds : '')) {
        add(
            id,
            ['write'],
            [{ word: 'Anchor watch / position watch' }, { word: 'State for the speech output' }],
            speaking,
        );
    }
    return usages;
}

/**
 * Translates one of the fixed words; English if the language is unknown
 *
 * @param part the part of the place
 * @param lang the language
 */
function translate(part: Part, lang: ioBroker.Languages | undefined): string {
    if (typeof part === 'string') {
        return part;
    }
    const words: ioBroker.Translated = WORDS[part.word];
    const text = (lang && words[lang]) || words.en;
    return part.arg === undefined ? text : text.replace('%s', part.arg);
}

/**
 * The usages as admin gets them, in a language. Every link opens the settings of the instance.
 *
 * @param raw the usages of the settings
 * @param namespace the namespace of the instance, e.g. `trips.0`
 * @param lang the language of the places
 */
export function toStateUsages(raw: RawUsage[], namespace: string, lang?: ioBroker.Languages): StateUsage[] {
    const objectId = `system.adapter.${namespace}`;
    const link = `#tab-instances/config/${objectId}`;
    return raw.map(usage => {
        const result: StateUsage = {
            id: usage.id,
            access: usage.access,
            where: usage.where.map(part => translate(part, lang)),
            objectId,
            link,
        };
        if (!usage.active) {
            result.active = false;
        }
        return result;
    });
}

/**
 * Keeps only the usages of the requested IDs
 *
 * @param usages the usages
 * @param ids the requested IDs; empty or missing: all
 */
export function filterStateUsages(usages: StateUsage[], ids?: string[]): StateUsage[] {
    if (!ids?.length) {
        return usages;
    }
    const wanted = new Set(ids);
    return usages.filter(usage => wanted.has(usage.id));
}

/** The usages of the settings: analyzed once, as the settings do not change while the instance runs */
export class StateUsages {
    private raw: Promise<RawUsage[]> | null = null;
    private readonly byLang = new Map<string, StateUsage[]>();

    /**
     * @param config the settings of the instance
     * @param namespace the namespace of the instance, e.g. `trips.0`
     * @param deps reads the objects
     */
    constructor(
        private readonly config: Partial<TripsAdapterConfig>,
        private readonly namespace: string,
        private readonly deps: AnalyzeDeps,
    ) {}

    /**
     * The answer to `getStateUsages`
     *
     * @param request `{ids?, lang?}` as admin sends it, not trusted
     */
    async answer(request: unknown): Promise<StateUsagesAnswer> {
        const { ids, lang } = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>;
        const language = typeof lang === 'string' && lang ? (lang as ioBroker.Languages) : 'en';
        try {
            this.raw ||= analyzeConfig(this.config, this.deps);
            let raw: RawUsage[];
            try {
                raw = await this.raw;
            } catch (e) {
                // asked again, it is analyzed again
                this.raw = null;
                throw e;
            }
            let usages = this.byLang.get(language);
            if (!usages) {
                usages = toStateUsages(raw, this.namespace, language);
                this.byLang.set(language, usages);
            }
            return {
                version: 1,
                usages: filterStateUsages(
                    usages,
                    Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!id) : undefined,
                ),
            };
        } catch (e) {
            return { version: 1, usages: [], error: e instanceof Error ? e.message : String(e) };
        }
    }
}
