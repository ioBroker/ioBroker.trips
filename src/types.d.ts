export type ObjectType = 'car' | 'boat' | 'person' | 'other';
export type DistanceUnit = 'km' | 'nm' | 'mi';
export type SpeedUnit = 'km/h' | 'kn' | 'm/s' | 'mph';
/** `generic` = the state IDs are configured by hand, the other types fill them from `baseId` */
export type SourceType = 'generic' | 'nmea' | 'serial-gps' | 'teltonika';
/** `separate` = two states latitude/longitude, `latlon` = "lat;lon", `lonlat` = "lon;lat", `json` = JSON object */
export type PositionFormat = 'separate' | 'latlon' | 'lonlat' | 'json';
export type AccuracyType = 'meters' | 'hdop';
/**
 * `distance`/`hours` = estimated from a constant; measured from a state: `counter` = total that grows,
 * `level` = tank level or battery SoC, `rate` = flow in l/h or power in kW
 */
export type ConsumptionMode = 'none' | 'distance' | 'hours' | 'counter' | 'level' | 'rate';

/** Numbers coming from jsonConfig may be strings, an empty string means "default for the object type" */
type ConfigNumber = number | string;

export interface TrackedObjectConfig {
    enabled: boolean;
    /** Name of the object, used for the object ID too */
    name: string;
    type: ObjectType;
    /** Empty = default of the type: nm for boats, km for others */
    distanceUnit: DistanceUnit | '';
    /** Trips start and end with the ignition (car) instead of the movement */
    useIgnition: boolean;
    /** Speed (in the speed unit of the object) above which the object moves */
    startSpeed: ConfigNumber;
    /** Seconds the speed must stay above startSpeed to start a trip */
    startSeconds: ConfigNumber;
    /** Meters away from the parking position that start a trip, also with rare positions */
    startDistance: ConfigNumber;
    /** Meters: a position inside this radius counts as standing */
    stopRadius: ConfigNumber;
    /** Seconds of standing that are recorded as a stop inside a trip */
    minStopSeconds: ConfigNumber;
    /** Minutes of standing (or without positions) that end a trip */
    tripEndMinutes: ConfigNumber;
    /** Meters: smaller movements are GPS jitter and do not count for the distance */
    minDistance: ConfigNumber;
    /** Meters: positions with a worse accuracy are ignored */
    maxAccuracy: ConfigNumber;
    /** Speed (in the speed unit of the object) above which a jump is an outlier */
    maxSpeed: ConfigNumber;

    consumptionMode: ConsumptionMode;
    /** Consumption per 100 distance units or per hour */
    consumption: ConfigNumber;
    /** counter, level, rate: the state of the vehicle */
    consumptionStateId: string;
    /** level: the state is in % */
    levelPercent: boolean;
    /** level in %: capacity of the tank (l) or the battery (kWh) */
    capacity: ConfigNumber;
    /** l or kWh */
    consumptionUnit: string;
    /** Price per consumption unit */
    price: ConfigNumber;
    /** Optional state with the current price (e.g. from tankerkoenig), wins over `price` */
    priceStateId: string;
    /** kg CO₂ per consumption unit */
    co2PerUnit: ConfigNumber;
    /** Send a summary after each trip */
    notify: boolean;

    /** Meters of the anchor/position watch, empty = default of the type */
    watchRadius: ConfigNumber;
    /** Activate the watch at the end of each trip */
    watchAuto: boolean;
    /** Minutes without positions that are an alarm of the watch (half of it a warning), 0 = off */
    watchSignalMinutes: ConfigNumber;
    /** Meters before the edge of the circle where the pre-warning starts, 0 = none, empty = default of the type */
    watchWarningDistance?: ConfigNumber;
    /** In the speed unit: moving faster for 30 s is a warning, in the pre-warning an alarm; 0 = off */
    watchDriftSpeed?: ConfigNumber;
    /** Send the alarms and the changes of the watch to the messenger */
    watchNotify: boolean;
    /** Speak the watch: none, alarms (also when not set), all = also every change */
    watchSpeech: 'none' | 'alarms' | 'all';
    /** Boats: state with the meters of chain out (chain counter), empty = the one of the nmea source, if set there */
    anchorChainId: string;
    /** Boats: state with the depth in meters, empty = the depth of the nmea source */
    anchorDepthId: string;
    /** Boats: state with the heading in degrees (true), empty = the heading of the nmea source */
    anchorHeadingId: string;
    /** Boats: meters from the water surface to the bow roller, empty = 1.5 */
    anchorBowHeight: ConfigNumber;
    /** Boats: meters from the bow roller to the GPS antenna, empty = 7.5 */
    anchorGpsDistance: ConfigNumber;
    /** Boats: meters added to the swing radius for the GPS jitter, empty = 5 */
    anchorMargin: ConfigNumber;

    /** Logbook: kind, purpose and partner per trip, export as CSV */
    logbook: boolean;
    /** Category of a trip if nothing else is set */
    defaultCategory: '' | 'private' | 'business' | 'commute';
    /** State with the odometer in the distance unit of the object */
    odometerId: string;
    /** Without an odometer state: the odometer at the first trip, then continued with the GPS distances */
    odometerInitial: ConfigNumber;

    /** Journal: entries at the departure, the arrival and by hand, with the values of `journalValues` */
    journal: boolean;
    /** An entry every so many hours underway, 0 = none, empty = 1 */
    journalHours: ConfigNumber;
    /** An entry when the engine (the ignition of a source) starts and stops; missing = on */
    journalEngine: boolean;
    /** Boats with a chain counter: an entry when the anchor holds and when it comes up; missing = on */
    journalAnchor: boolean;
}

/** A value the journal keeps in each entry of an object */
export interface JournalValueConfig {
    /** Missing = on */
    enabled: boolean;
    /** Name of the object */
    object: string;
    /** Name of the value in the entries, e.g. "Air pressure" */
    name: string;
    stateId: string;
    /** Empty = the unit of the state */
    unit: string;
    /** Decimals of a number, empty = 2 */
    digits: ConfigNumber;
    /** Minutes: an older value is left out (an engine that is off sends nothing), empty = no limit */
    maxAge: ConfigNumber;
}

export interface SourceConfig {
    enabled: boolean;
    /** Name of the tracked object */
    object: string;
    type: SourceType;
    /** 1 is the best, sources with a better priority win as long as their position is fresh */
    priority: ConfigNumber;
    /** Instance or channel for the presets: `nmea.0`, `serial-gps.0`, `teltonika.0.<router>` */
    baseId: string;
    positionFormat: PositionFormat;
    latitudeId: string;
    longitudeId: string;
    positionId: string;
    speedId: string;
    speedUnit: SpeedUnit;
    /** Boolean ignition or a number like the engine RPM, > 0 is on */
    ignitionId: string;
    accuracyId: string;
    accuracyType: AccuracyType;
    altitudeId: string;
    /** Optional state with the time of the position, otherwise the time stamp of the state is used */
    timestampId: string;
    /** Seconds after which a position of this source is too old for the fusion */
    maxAge: ConfigNumber;
}

export interface PlaceConfig {
    name: string;
    latitude: ConfigNumber;
    longitude: ConfigNumber;
    /** Meters */
    radius: ConfigNumber;
    /** Positions inside are not stored */
    privacy: boolean;
}

export interface TripsAdapterConfig {
    objects: TrackedObjectConfig[];
    sources: SourceConfig[];
    places: PlaceConfig[];
    /** The values of the journals of all objects */
    journalValues: JournalValueConfig[];
    /** Name of the place used for the live distance to home */
    homePlace: string;
    currency: string;
    /** Reverse geocoding of start and destination with OpenStreetMap Nominatim */
    geocoding: boolean;
    /** Instance of a messenger adapter, e.g. `telegram.0` */
    notificationInstance: string;
    /** Optional user/recipient for the messenger */
    notificationUser: string;
    /** Trips shorter than this (in the distance unit of the object) are not notified */
    notificationMinDistance: ConfigNumber;
    /** States the texts of the watch are written to for the speech output, separated by commas */
    speechIds: string;
    /** 1 - 100: volume of the spoken alarms (sayit, alexa2: `70;text`), empty = the volume of the device */
    speechAlarmVolume: ConfigNumber;
    /** Seconds between the repetitions of the spoken alarm until it is acknowledged, 0 = once */
    speechRepeatSeconds: ConfigNumber;
    /** Days after which tracks and coordinates are deleted, 0 = keep forever */
    retentionDays: ConfigNumber;
    /** Seconds between the updates of the live states */
    liveInterval: ConfigNumber;
}
