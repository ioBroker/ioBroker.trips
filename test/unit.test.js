'use strict';

const assert = require('node:assert');
const { TripDetector } = require('../build/lib/tripDetector');
const { objectSettings } = require('../build/lib/objectSettings');
const { parsePosition, simplify, distance } = require('../build/lib/geo');
const { parseIgnition, parseTimestamp, SourceAssembler, Fusion } = require('../build/lib/source');
const { toGpx, toGeoJson, pointsFromGeoJson } = require('../build/lib/export');
const { aggregate, periodStart } = require('../build/lib/summary');
const { formatAddress } = require('../build/lib/places');

/** Plain timers instead of the ones of the adapter */
const TIMERS = {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: timer => clearTimeout(timer),
    delay: ms => new Promise(resolve => setTimeout(resolve, ms)),
};

const LAT = 52.5;
const LON = 13.4;
const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LON = 111320 * Math.cos((LAT * Math.PI) / 180);

/** deterministic random numbers, so the tests are reproducible */
function random(seed) {
    let s = seed;
    return () => {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        return s / 0x7fffffff;
    };
}

/**
 * Builds a timeline of positions.
 * Segments: { stand: seconds } or { drive: meters, speed: km/h }, all eastwards on one line.
 */
function track(segments, options = {}) {
    const rnd = random(options.seed || 1);
    const interval = options.interval || 1; // seconds between positions
    const jitter = options.jitter ?? 6; // meters
    const withSpeed = options.withSpeed !== false;
    const fixes = [];
    let ts = options.start || Date.UTC(2026, 10, 23, 7, 0, 0);
    let x = 0; // meters east
    const marks = [];
    for (const seg of segments) {
        if (seg.stand) {
            marks.push({ type: 'stand', from: ts, x });
            for (let t = 0; t < seg.stand; t += interval) {
                fixes.push(fixAt(ts, x, withSpeed ? rnd() * 0.3 : null));
                ts += interval * 1000;
            }
        } else {
            marks.push({ type: 'drive', from: ts, x });
            const ms = seg.speed / 3.6;
            const steps = Math.ceil(seg.drive / ms / interval);
            for (let i = 0; i < steps; i++) {
                x += Math.min(ms * interval, seg.drive - i * ms * interval);
                fixes.push(fixAt(ts, x, withSpeed ? ms : null));
                ts += interval * 1000;
            }
        }
    }
    marks.push({ type: 'end', from: ts, x });
    return { fixes, marks, end: ts, x };

    function fixAt(time, meters, speed) {
        const jx = (rnd() - 0.5) * 2 * jitter;
        const jy = (rnd() - 0.5) * 2 * jitter;
        const fix = {
            ts: time,
            lat: LAT + jy / M_PER_DEG_LAT,
            lon: LON + (meters + jx) / M_PER_DEG_LON,
            accuracy: options.accuracy ?? 8,
        };
        if (speed !== null) {
            fix.speed = speed;
        }
        return fix;
    }
}

/** Feeds the positions in real time order and calls tick() every 5 s, then waits `after` seconds */
function run(detector, fixes, after = 3600, tickEvery = 5) {
    let lastTick = 0;
    let now = 0;
    for (const fix of fixes) {
        now = fix.ts;
        detector.processFix(fix, now);
        if (now - lastTick >= tickEvery * 1000) {
            detector.tick(now);
            lastTick = now;
        }
    }
    for (let t = 0; t < after; t += tickEvery) {
        now += tickEvery * 1000;
        detector.tick(now);
    }
    return now;
}

function makeDetector(type = 'car', overrides = {}, saved) {
    const settings = objectSettings({ type, name: 'test', ...overrides });
    const trips = [];
    const started = [];
    const detector = new TripDetector(
        settings.detector,
        { onStart: t => started.push(t), onEnd: t => trips.push(t) },
        saved,
    );
    return { detector, trips, started, settings };
}

describe('geo', () => {
    it('distance of 1° latitude', () => {
        const d = distance(52, 13, 53, 13);
        assert.ok(Math.abs(d - 111195) < 100, `got ${d}`);
    });
    it('parses positions', () => {
        assert.deepStrictEqual(parsePosition('52.5;13.4', 'latlon'), { lat: 52.5, lon: 13.4 });
        assert.deepStrictEqual(parsePosition('13.4;52.5', 'lonlat'), { lat: 52.5, lon: 13.4 });
        assert.deepStrictEqual(parsePosition('52,5;13,4', 'latlon'), { lat: 52.5, lon: 13.4 }, 'comma decimals');
        assert.deepStrictEqual(parsePosition('52.5,13.4', 'latlon'), { lat: 52.5, lon: 13.4 });
        assert.deepStrictEqual(parsePosition('{"lat":52.5,"lng":13.4,"acc":12}', 'json'), {
            lat: 52.5,
            lon: 13.4,
            accuracy: 12,
        });
        assert.deepStrictEqual(parsePosition({ type: 'Point', coordinates: [13.4, 52.5] }, 'json'), {
            lat: 52.5,
            lon: 13.4,
        });
        assert.strictEqual(parsePosition('0;0', 'latlon'), null, '0/0 is no fix');
        assert.strictEqual(parsePosition('95;13', 'latlon'), null);
    });
    it('simplifies a straight line to two points and keeps forced points', () => {
        const points = [];
        for (let i = 0; i < 100; i++) {
            points.push({ lat: LAT, lon: LON + i * 0.0001, ts: i, keep: i === 50 });
        }
        const result = simplify(points, 2);
        assert.strictEqual(result.length, 3);
        assert.strictEqual(result[1].ts, 50);
    });
});

describe('source helpers', () => {
    it('parses the ignition', () => {
        assert.strictEqual(parseIgnition(true), true);
        assert.strictEqual(parseIgnition(0), false);
        assert.strictEqual(parseIgnition(850), true, 'RPM > 0 is on');
        assert.strictEqual(parseIgnition('ON'), true);
        assert.strictEqual(parseIgnition('aus'), false);
        assert.strictEqual(parseIgnition(null), null);
    });
    it('parses time stamps', () => {
        assert.strictEqual(parseTimestamp(1700000000), 1700000000000, 'seconds');
        assert.strictEqual(parseTimestamp(1700000000000), 1700000000000);
        assert.strictEqual(parseTimestamp('2026-11-23T07:00:00Z'), Date.UTC(2026, 10, 23, 7));
        assert.strictEqual(parseTimestamp('nonsense'), null);
    });
    it('combines latitude and longitude from two states', async () => {
        const fixes = [];
        const source = {
            label: 'gen',
            object: 'car',
            priority: 1,
            maxAge: 60000,
            positionFormat: 'separate',
            latitudeId: 'a.lat',
            longitudeId: 'a.lon',
            positionId: '',
            speedId: 'a.speed',
            speedUnit: 'km/h',
            ignitionId: '',
            accuracyId: 'a.hdop',
            accuracyType: 'hdop',
            altitudeId: '',
            timestampId: '',
        };
        const assembler = new SourceAssembler(
            source,
            fix => fixes.push(fix),
            () => {},
            TIMERS,
        );
        assembler.init('a.speed', { val: 36, ts: 1, ack: true });
        assembler.init('a.hdop', { val: 1.2, ts: 1, ack: true });
        assembler.onStateChange('a.lat', { val: 52.5, ts: 1000, ack: true });
        assembler.onStateChange('a.lon', { val: 13.4, ts: 1001, ack: true });
        await new Promise(resolve => setTimeout(resolve, 400));
        assert.strictEqual(fixes.length, 1);
        assert.strictEqual(fixes[0].lat, 52.5);
        assert.strictEqual(fixes[0].lon, 13.4);
        assert.strictEqual(fixes[0].ts, 1001);
        assert.ok(Math.abs(fixes[0].speed - 10) < 1e-9, '36 km/h = 10 m/s');
        assert.ok(Math.abs(fixes[0].accuracy - 6) < 1e-9, 'HDOP 1.2 * 5 m');
        assembler.destroy();
    });
    it('a source that writes the position only after a movement confirms it with the fix quality', async () => {
        // serial-gps with minDistance: the position of a standing boat is days old, the fix quality comes every 60 s
        const fixes = [];
        const source = {
            label: 'serial-gps.0',
            object: 'boat',
            priority: 1,
            maxAge: 60000,
            positionFormat: 'latlon',
            latitudeId: '',
            longitudeId: '',
            positionId: 'g.latlon',
            speedId: 'g.speed',
            speedUnit: 'km/h',
            ignitionId: '',
            accuracyId: '',
            accuracyType: 'hdop',
            altitudeId: '',
            timestampId: 'g.timestamp',
            aliveId: 'g.fix_quality',
        };
        const now = Date.now();
        const wait = () => new Promise(resolve => setTimeout(resolve, 400));
        const assembler = new SourceAssembler(
            source,
            fix => fixes.push(fix),
            () => {},
            TIMERS,
        );
        assembler.init('g.latlon', { val: '38.69865;20.70798', ts: now - 4 * 86400000, ack: true });
        assembler.init('g.speed', { val: 0, ts: now, ack: true });
        assembler.onStateChange('g.timestamp', { val: now - 1000, ts: now, ack: true });
        assembler.onStateChange('g.fix_quality', { val: 1, ts: now, ack: true });
        await wait();
        assert.strictEqual(fixes.length, 1, 'confirmed after the start, without a new position');
        assert.strictEqual(fixes[0].lat, 38.69865);
        assert.strictEqual(fixes[0].ts, now - 1000, 'time of the GPS');

        // the boat moves: the timestamp, the fix quality and the position come in the same cycle
        assembler.onStateChange('g.timestamp', { val: now + 59000, ts: now + 60000, ack: true });
        assembler.onStateChange('g.fix_quality', { val: 1, ts: now + 60000, ack: true });
        assembler.onStateChange('g.latlon', { val: '38.69900;20.70798', ts: now + 60000, ack: true });
        await wait();
        assert.strictEqual(fixes.length, 2, 'the new position only, no confirmation of the old one');
        assert.strictEqual(fixes[1].lat, 38.699);

        // no fix: nothing is confirmed
        assembler.onStateChange('g.timestamp', { val: now + 119000, ts: now + 120000, ack: true });
        assembler.onStateChange('g.fix_quality', { val: 0, ts: now + 120000, ack: true });
        await wait();
        assert.strictEqual(fixes.length, 2);

        // the same time again: not newer, not confirmed
        assembler.onStateChange('g.fix_quality', { val: 1, ts: now + 125000, ack: true });
        assembler.onStateChange('g.timestamp', { val: now + 59000, ts: now + 125000, ack: true });
        await wait();
        assert.strictEqual(fixes.length, 2);
        assembler.destroy();
    });
    it('fusion prefers the better priority while it is fresh', () => {
        const make = (priority, accuracy) => ({
            source: { priority, maxAge: 60000 },
            lastFix: { accuracy },
            lastFixAt: 0,
            ignition: null,
        });
        const nmea = make(1, 5);
        const phone = make(2, 15);
        const fusion = new Fusion([nmea, phone], 50);
        const now = 1000000;
        nmea.lastFixAt = now;
        phone.lastFixAt = now;
        assert.strictEqual(fusion.accept(phone, now), false, 'NMEA is fresh');
        assert.strictEqual(fusion.accept(nmea, now), true);
        nmea.lastFixAt = now - 120000;
        assert.strictEqual(fusion.accept(phone, now), true, 'NMEA is too old: fallback');
        nmea.lastFixAt = now;
        nmea.lastFix.accuracy = 80;
        assert.strictEqual(fusion.accept(phone, now), true, 'NMEA is too inaccurate');
    });
});

describe('trip detection', () => {
    it('ignores GPS jitter of a parked car', () => {
        const { detector, trips, started } = makeDetector('car');
        const { fixes } = track([{ stand: 3600 }], { jitter: 15, withSpeed: false });
        run(detector, fixes);
        assert.strictEqual(started.length, 0);
        assert.strictEqual(trips.length, 0);
    });

    for (const withSpeed of [true, false]) {
        it(`detects a car trip with a stop (${withSpeed ? 'speed of the source' : 'derived speed'})`, () => {
            const { detector, trips } = makeDetector('car');
            const t = track(
                [
                    { stand: 300 },
                    { drive: 10000, speed: 50 },
                    { stand: 180 },
                    { drive: 2000, speed: 30 },
                    { stand: 900 },
                ],
                { withSpeed },
            );
            run(detector, t.fixes);
            assert.strictEqual(trips.length, 1, 'one trip');
            const trip = trips[0];
            assert.ok(Math.abs(trip.distance - 12000) < 400, `distance ${trip.distance}`);
            const departure = t.marks[1].from;
            const arrival = t.marks[4].from;
            assert.ok(Math.abs(trip.start - departure) <= 30000, `start ${(trip.start - departure) / 1000} s off`);
            assert.ok(Math.abs(trip.end - arrival) <= 30000, `end ${(trip.end - arrival) / 1000} s off`);
            assert.strictEqual(trip.stops.length, 1, 'the stop of 3 minutes');
            assert.ok(Math.abs(trip.stops[0].end - trip.stops[0].start - 180000) < 30000);
            const movingExpected = (10000 / 50 + 2000 / 30) * 3600;
            assert.ok(
                Math.abs(trip.movingTime - movingExpected) < 60000,
                `moving time ${trip.movingTime / 1000} s, expected ${movingExpected / 1000} s`,
            );
            assert.ok(trip.maxSpeed > 45 / 3.6 && trip.maxSpeed < 70 / 3.6, `max speed ${trip.maxSpeed * 3.6}`);
        });
    }

    it('drops a single outlier', () => {
        const { detector, trips } = makeDetector('car');
        const t = track([{ stand: 60 }, { drive: 5000, speed: 60 }, { stand: 600 }]);
        const index = 200;
        t.fixes.splice(index, 0, { ...t.fixes[index], ts: t.fixes[index].ts + 1, lat: t.fixes[index].lat + 0.45 });
        run(detector, t.fixes);
        assert.strictEqual(trips.length, 1);
        assert.ok(Math.abs(trips[0].distance - 5000) < 300, `distance ${trips[0].distance}`);
    });

    it('accepts a relocation without counting its distance', () => {
        const { detector, trips } = makeDetector('car');
        const a = track([{ stand: 60 }, { drive: 3000, speed: 50 }, { stand: 30 }]);
        const b = track([{ drive: 3000, speed: 50 }, { stand: 900 }], { start: a.end + 1000, seed: 7 });
        // the second part is 200 km away (ferry), without positions in between
        for (const fix of b.fixes) {
            fix.lat += 1.8;
        }
        run(detector, [...a.fixes, ...b.fixes]);
        assert.strictEqual(trips.length, 1);
        assert.ok(Math.abs(trips[0].distance - 6000) < 500, `distance ${trips[0].distance}`);
        assert.strictEqual(trips[0].gaps, 1);
    });

    it('uses the ignition: a traffic jam does not end the trip, the ignition off does', () => {
        const { detector, trips, started } = makeDetector('car');
        const t = track([
            { stand: 120 },
            { drive: 3000, speed: 50 },
            { stand: 900 },
            { drive: 3000, speed: 50 },
            { stand: 600 },
        ]);
        const ignitionOn = t.marks[1].from - 30000;
        const ignitionOff = t.marks[4].from + 20000;
        let lastTick = 0;
        let switchedOn = false;
        let switchedOff = false;
        let now = 0;
        for (const fix of t.fixes) {
            now = fix.ts;
            if (!switchedOn && now >= ignitionOn) {
                detector.setIgnition(true, now, now);
                switchedOn = true;
            }
            if (!switchedOff && now >= ignitionOff) {
                detector.setIgnition(false, now, now);
                switchedOff = true;
            }
            detector.processFix(fix, now);
            if (now - lastTick >= 5000) {
                detector.tick(now);
                lastTick = now;
            }
        }
        for (let i = 0; i < 100; i++) {
            now += 5000;
            detector.tick(now);
        }
        assert.strictEqual(started.length, 1);
        assert.strictEqual(trips.length, 1, 'the 15 minutes jam with the engine on is no trip end');
        const trip = trips[0];
        assert.strictEqual(trip.reason, 'ignition');
        assert.ok(Math.abs(trip.start - ignitionOn) < 2000);
        assert.ok(Math.abs(trip.end - ignitionOff) < 2000);
        assert.ok(Math.abs(trip.distance - 6000) < 300, `distance ${trip.distance}`);
        assert.ok(Math.abs(trip.engineTime - (ignitionOff - ignitionOn)) < 2000);
    });

    it('a late ignition event keeps the positions that arrived before it', () => {
        const { detector, trips } = makeDetector('car');
        const t = track([{ stand: 120 }, { drive: 4000, speed: 50 }, { stand: 60 }]);
        const ignitionOn = t.marks[1].from - 5000;
        let delivered = false;
        let now = 0;
        for (const fix of t.fixes) {
            now = fix.ts;
            detector.processFix(fix, now);
            // the ignition event comes 30 s late, the car already moved ~400 m
            if (!delivered && now >= ignitionOn + 30000) {
                detector.setIgnition(true, ignitionOn, now);
                delivered = true;
            }
        }
        detector.setIgnition(false, now, now);
        detector.tick(now + 200000);
        assert.strictEqual(trips.length, 1);
        const trip = trips[0];
        assert.ok(Math.abs(trip.distance - 4000) < 300, `distance ${trip.distance}`);
        for (let i = 1; i < trip.points.length; i++) {
            assert.ok(trip.points[i].ts >= trip.points[i - 1].ts, 'points in time order');
        }
    });

    it('ignition on for a short time without driving is no trip', () => {
        const { detector, trips } = makeDetector('car');
        const t = track([{ stand: 600 }]);
        const now0 = t.fixes[0].ts;
        detector.setIgnition(true, now0 + 60000, now0 + 60000);
        detector.setIgnition(false, now0 + 120000, now0 + 120000);
        run(detector, t.fixes);
        assert.strictEqual(trips.length, 1);
        assert.ok(trips[0].distance < 100, 'the adapter discards trips below 100 m');
    });

    it('detects trips from rare phone positions and ends them without further positions', () => {
        const { detector, trips } = makeDetector('person');
        const t = track([{ stand: 1800 }, { drive: 15000, speed: 40 }, { stand: 120 }], {
            interval: 120,
            jitter: 25,
            withSpeed: false,
            accuracy: 30,
        });
        run(detector, t.fixes, 3600, 10);
        assert.strictEqual(trips.length, 1);
        assert.ok(Math.abs(trips[0].distance - 15000) < 1500, `distance ${trips[0].distance}`);
    });

    it('a boat swinging at anchor makes no trip', () => {
        const { detector, trips } = makeDetector('boat');
        const fixes = [];
        const start = Date.UTC(2026, 6, 1);
        for (let i = 0; i < 6 * 3600; i++) {
            // circle of 60 m radius around the anchor, one turn in 20 minutes
            const a = (i / 1200) * 2 * Math.PI;
            fixes.push({
                ts: start + i * 1000,
                lat: LAT + (60 * Math.sin(a)) / M_PER_DEG_LAT,
                lon: LON + (60 * Math.cos(a)) / M_PER_DEG_LON,
                speed: ((2 * Math.PI * 60) / 1200) * (1 + 0.5 * Math.sin(i / 7)),
            });
        }
        run(detector, fixes);
        assert.strictEqual(trips.length, 0);
    });

    it('manual trip holds while standing and ends by hand', () => {
        const { detector, trips } = makeDetector('car');
        const t = track([{ stand: 60 }, { drive: 2000, speed: 30 }, { stand: 1800 }, { drive: 2000, speed: 30 }]);
        detector.setManual(true, t.fixes[0].ts);
        const now = run(detector, t.fixes, 0);
        assert.strictEqual(trips.length, 0, 'still running');
        detector.setManual(false, now);
        assert.strictEqual(trips.length, 1);
        assert.strictEqual(trips[0].reason, 'manual');
        assert.ok(Math.abs(trips[0].distance - 4000) < 300, `distance ${trips[0].distance}`);
    });

    it('continues a trip after a restart', () => {
        const first = makeDetector('car');
        const t = track([{ stand: 60 }, { drive: 8000, speed: 50 }, { stand: 900 }]);
        const half = Math.floor(t.fixes.length / 2);
        run(first.detector, t.fixes.slice(0, half), 0);
        assert.ok(first.detector.trip, 'trip runs');
        const saved = JSON.parse(JSON.stringify(first.detector.state));
        const second = makeDetector('car', {}, saved);
        run(second.detector, t.fixes.slice(half));
        assert.strictEqual(second.trips.length, 1);
        assert.ok(Math.abs(second.trips[0].distance - 8000) < 300, `distance ${second.trips[0].distance}`);
    });

    it('uses the unit of the object for the speeds in the settings', () => {
        const boat = objectSettings({ type: 'boat', name: 'b', startSpeed: '2' });
        assert.ok(Math.abs(boat.detector.startSpeed - (2 * 1852) / 3600) < 1e-9, '2 kn');
        const boatKm = objectSettings({ type: 'boat', name: 'b', distanceUnit: 'km' });
        assert.strictEqual(boatKm.speedUnit, 'km/h');
        assert.ok(Math.abs(boatKm.detector.startSpeed - (1.5 * 1852) / 3600) < 1e-9, 'default stays 1.5 kn');
        const car = objectSettings({ type: 'car', name: 'c', useIgnition: false });
        assert.strictEqual(car.detector.useIgnition, false);
    });
});

describe('exports and statistics', () => {
    const summary = {
        id: '20261123-080000',
        object: 'Car',
        start: Date.UTC(2026, 10, 23, 7),
        end: Date.UTC(2026, 10, 23, 8),
        duration: 3600,
        movingTime: 3000,
        distance: 42000,
        avgSpeed: 14,
        maxSpeed: 30,
        startLat: LAT,
        startLon: LON,
        endLat: LAT,
        endLon: LON + 0.5,
        stops: [{ start: Date.UTC(2026, 10, 23, 7, 30), end: Date.UTC(2026, 10, 23, 7, 35), lat: LAT, lon: LON + 0.2 }],
        gaps: 1,
        points: 3,
        reason: 'movement',
        track: true,
        consumption: 3,
        cost: 5.4,
        co2: 7.1,
    };
    const points = [
        { ts: summary.start, lat: LAT, lon: LON, alt: 30 },
        { ts: summary.start + 60000, lat: LAT, lon: LON + 0.1, speed: 12.5 },
        { ts: summary.end, lat: LAT, lon: LON + 0.5, gap: true },
    ];

    it('writes GPX with a new segment after a gap', () => {
        const gpx = toGpx(summary, points, 'Car <test>');
        assert.strictEqual((gpx.match(/<trkseg>/g) || []).length, 2);
        assert.ok(gpx.includes('Car &lt;test&gt;'));
        assert.ok(gpx.includes('<ele>30</ele>'));
        assert.ok(gpx.includes('<wpt '));
    });

    it('writes GeoJSON that can be read back', () => {
        const geojson = toGeoJson(summary, points);
        const json = JSON.parse(geojson);
        assert.strictEqual(json.features[0].geometry.type, 'MultiLineString');
        const back = pointsFromGeoJson(geojson);
        assert.strictEqual(back.length, 3);
        assert.strictEqual(back[1].speed, 12.5);
        assert.strictEqual(back[2].gap, true);
    });

    it('aggregates the periods', () => {
        const now = new Date(2026, 10, 25, 12); // Wednesday
        const trips = [
            { ...summary, start: new Date(2026, 10, 25, 8).getTime() },
            { ...summary, start: new Date(2026, 10, 23, 8).getTime(), distance: 1000 }, // Monday
            { ...summary, start: new Date(2026, 10, 2, 8).getTime() },
            { ...summary, start: new Date(2025, 5, 1).getTime() },
        ];
        assert.strictEqual(aggregate(trips, periodStart('today', now)).trips, 1);
        const week = aggregate(trips, periodStart('week', now));
        assert.strictEqual(week.trips, 2);
        assert.strictEqual(week.distance, 43000);
        assert.strictEqual(week.longestTrip, 42000);
        assert.strictEqual(aggregate(trips, periodStart('month', now)).trips, 3);
        assert.strictEqual(aggregate(trips, periodStart('year', now)).trips, 3);
        const total = aggregate(trips, periodStart('total', now));
        assert.strictEqual(total.trips, 4);
        assert.ok(Math.abs(total.cost - 21.6) < 1e-9);
    });

    it('formats Nominatim addresses', () => {
        assert.strictEqual(
            formatAddress({ address: { road: 'Hauptstraße', house_number: '5', town: 'Kiel' } }),
            'Hauptstraße 5, Kiel',
        );
        assert.strictEqual(formatAddress({ error: 'Unable to geocode' }), null);
    });
});

describe('boat: sailing and motoring', () => {
    const { ConsumptionMeter } = require('../build/lib/meter');

    it('counts the distance with the engine on, the rest was sailed', () => {
        const { detector, trips } = makeDetector('boat');
        // 1 nm out of the harbour with the engine, 3 nm under sail, 1 nm back in with the engine
        const t = track(
            [
                { stand: 120 },
                { drive: 1852, speed: 11 },
                { drive: 5556, speed: 11 },
                { drive: 1852, speed: 11 },
                { stand: 60 },
            ],
            { jitter: 3 },
        );
        const events = [
            { ts: t.marks[1].from - 30000, on: true },
            { ts: t.marks[2].from, on: false },
            { ts: t.marks[3].from, on: true },
            { ts: t.marks[4].from + 30000, on: false },
        ];
        detector.setIgnition(false, t.fixes[0].ts, t.fixes[0].ts);
        let now = 0;
        for (const fix of t.fixes) {
            while (events.length && events[0].ts <= fix.ts) {
                const e = events.shift();
                detector.setIgnition(e.on, e.ts, fix.ts);
            }
            now = fix.ts;
            detector.processFix(fix, now);
            detector.tick(now);
        }
        for (let i = 0; i < 400; i++) {
            now += 5000;
            detector.tick(now);
        }
        assert.strictEqual(trips.length, 1);
        const trip = trips[0];
        assert.ok(trip.engineKnown);
        assert.ok(Math.abs(trip.distance - 9260) < 400, `distance ${trip.distance}`);
        assert.ok(Math.abs(trip.engineDistance - 3704) < 300, `engine ${trip.engineDistance}`);
    });

    it('the engine state unknown: nothing about sailing', () => {
        const { detector, trips } = makeDetector('boat');
        const t = track([{ stand: 60 }, { drive: 3000, speed: 11 }, { stand: 60 }]);
        run(detector, t.fixes);
        assert.strictEqual(trips.length, 1);
        assert.strictEqual(trips[0].engineKnown, false);
        assert.strictEqual(trips[0].engineDistance, 0);
    });

    it('aggregates the share under sail', () => {
        const stats = aggregate(
            [
                { start: 1, distance: 10000, sailDistance: 6000, duration: 0, movingTime: 0, maxSpeed: 0 },
                { start: 2, distance: 5000, duration: 0, movingTime: 0, maxSpeed: 0 },
                { start: 3, distance: 10000, sailDistance: 9000, duration: 0, movingTime: 0, maxSpeed: 0 },
            ],
            0,
        );
        assert.strictEqual(stats.sailDistance, 15000);
        assert.strictEqual(stats.sailBase, 20000);
    });

    it('meter: counter difference, reset of the counter', () => {
        const meter = new ConsumptionMeter('counter');
        meter.update(1000, 1);
        meter.start(2);
        meter.update(1002.5, 3);
        meter.update(3, 4); // counter reset
        meter.update(4, 5);
        assert.ok(Math.abs(meter.stop(6) - 3.5) < 1e-9);
        meter.update(10, 7); // outside a trip
        meter.start(8);
        meter.update(11, 9);
        assert.ok(Math.abs(meter.stop(10) - 1) < 1e-9);
    });

    it('meter: level in % with refuelling and recuperation', () => {
        const meter = new ConsumptionMeter('level', { percent: true, capacity: 60 });
        meter.update(80, 1);
        meter.start(2);
        meter.update(78, 3);
        meter.update(78.5, 4); // recuperation: subtracted again
        meter.update(75, 5);
        meter.update(95, 6); // charging/refuelling: skipped
        meter.update(90, 7);
        // (80 - 75) + (95 - 90) = 10 % of 60 = 6
        assert.ok(Math.abs(meter.stop(8) - 6) < 1e-9);
    });

    it('meter: the start detected later, the end decided later', () => {
        // counter +1 per second; the trip runs from 4.5 s to 15.5 s, but is known only at 10 s and ends at 20 s
        const meter = new ConsumptionMeter('counter');
        for (let i = 0; i <= 10; i++) {
            meter.update(100 + i, i * 1000);
        }
        meter.start(4500);
        assert.strictEqual(meter.current(10000), 6, 'counted from the value at the start');
        for (let i = 11; i <= 20; i++) {
            meter.update(100 + i, i * 1000);
        }
        assert.strictEqual(meter.stop(15500), 11, 'from 104 to 115, not to 120');

        // the same for the flow: 3600 l/h = 1 l/s
        const rate = new ConsumptionMeter('rate');
        for (let i = 0; i <= 10; i++) {
            rate.update(3600, i * 1000);
        }
        rate.start(4500);
        for (let i = 11; i <= 20; i++) {
            rate.update(3600, i * 1000);
        }
        assert.ok(Math.abs(rate.stop(15500) - 11) < 1e-9);
    });

    it('meter: no value between the start and the end', () => {
        const meter = new ConsumptionMeter('counter');
        meter.update(50, 0);
        meter.start(1000);
        meter.update(55, 9000);
        assert.strictEqual(meter.stop(5000), 0);
        meter.start(10000);
        meter.update(57, 11000);
        assert.strictEqual(meter.stop(12000), 2, 'the next trip starts at the last value');
    });

    it('meter: rate integrated over the trip, long gaps capped', () => {
        const meter = new ConsumptionMeter('rate', { maxGapSeconds: 300 });
        meter.update(10, 0); // 10 l/h before the trip: not counted
        const start = 3600000;
        meter.start(start);
        // 30 min at 12 l/h, a value every minute = 6 l
        for (let i = 0; i <= 30; i++) {
            meter.update(12, start + i * 60000);
        }
        // then no value for 1 h: only 5 min count = 1 l
        meter.update(0, start + 30 * 60000 + 3600000);
        const used = meter.stop(start + 3 * 3600000);
        assert.ok(Math.abs(used - 7) < 1e-6, `used ${used}`);
    });
});

describe('anchor holding: the chain on the bottom starts and ends the watch', () => {
    const { AnchorTracker } = require('../build/lib/anchor');
    const SETTINGS = { bowHeight: 1.5, gpsToBow: 0, margin: 5 };
    const pos = { lat: LAT, lon: LON };

    it('holds above depth + bow height, lifted only 1 m below it (hysteresis)', () => {
        // 6 m depth: on the bottom above 7.5 m chain, hanging free below 6.5 m
        const anchor = new AnchorTracker(SETTINGS);
        anchor.onDepth(6);
        anchor.onChain(0, 0, pos);
        assert.strictEqual(anchor.onChain(3, 1000, pos), 'dropped');
        assert.strictEqual(anchor.onChain(7, 2000, pos), null);
        assert.strictEqual(anchor.state.holding, false, 'the chain does not reach the bottom yet');
        assert.strictEqual(anchor.onChain(8, 3000, pos), 'bottom');
        assert.strictEqual(anchor.state.holding, true);
        assert.strictEqual(anchor.onChain(7, 4000, pos), null, 'inside the hysteresis');
        assert.strictEqual(anchor.onChain(7.6, 5000, pos), null);
        assert.strictEqual(anchor.onChain(6.8, 6000, pos), null);
        assert.strictEqual(anchor.state.holding, true);
        assert.strictEqual(anchor.onChain(6.4, 7000, pos), 'lifted');
        assert.strictEqual(anchor.state.holding, false);
        assert.strictEqual(anchor.onChain(7, 8000, pos), null, 'paid out again, not on the bottom yet');
        assert.strictEqual(anchor.onChain(8, 9000, pos), 'bottom', 'set again');
        assert.strictEqual(anchor.onChain(0.5, 10000, pos), 'up');
        assert.strictEqual(anchor.state.holding, false);
    });

    it('lifted and up also when the anchor position is not known (chain out at the start)', () => {
        const anchor = new AnchorTracker(SETTINGS);
        anchor.onDepth(6);
        // read at the start, not live: no position
        assert.strictEqual(anchor.onChain(30, 0, null), null);
        assert.strictEqual(anchor.state.lat, null);
        assert.strictEqual(anchor.state.holding, true, 'the chain lies on the bottom');
        assert.strictEqual(anchor.onChain(20, 1000, pos), null);
        assert.strictEqual(anchor.onChain(6.2, 2000, pos), 'lifted');
        assert.strictEqual(anchor.state.lat, LAT, 'the anchor hangs under the bow');
        assert.strictEqual(anchor.onChain(0, 3000, pos), 'up');

        const up = new AnchorTracker(SETTINGS);
        up.onDepth(6);
        up.onChain(30, 0, null);
        assert.strictEqual(up.onChain(0.5, 1000, pos), 'up', 'without passing the hysteresis');
    });

    it('a short chain in the harbour never holds', () => {
        const anchor = new AnchorTracker(SETTINGS);
        anchor.onDepth(4);
        anchor.onChain(0, 0, pos);
        anchor.onChain(2, 1000, pos);
        assert.strictEqual(anchor.state.holding, false);
        anchor.onChain(0, 2000, pos);
        assert.strictEqual(anchor.state.holding, false);
    });

    it('without a depth any chain out holds', () => {
        const anchor = new AnchorTracker(SETTINGS);
        anchor.onChain(0, 0, pos);
        assert.strictEqual(anchor.onChain(3, 1000, pos), 'dropped');
        assert.strictEqual(anchor.state.holding, true);
        assert.strictEqual(anchor.onChain(0, 2000, pos), 'up');
    });

    it('an anchor saved on the bottom by an older version holds', () => {
        const anchor = new AnchorTracker(SETTINGS, { chain: 20, depth: 6, lat: LAT, lon: LON, bottom: true });
        assert.strictEqual(anchor.state.holding, true);
        assert.strictEqual(new AnchorTracker(SETTINGS, { chain: 0 }).state.holding, false);
    });
});

describe('anchor watch', () => {
    const { PositionWatch } = require('../build/lib/watch');
    const at = (meters, ts) => ({ ts, lat: LAT, lon: LON + meters / M_PER_DEG_LON });

    it('alarm after three positions outside, not for one outlier', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 300 }, 50);
        watch.activate(LAT, LON, 0);
        assert.strictEqual(watch.onFix(at(30, 1000), 1000), null);
        assert.strictEqual(watch.onFix(at(200, 2000), 2000), null, 'one outlier');
        assert.strictEqual(watch.onFix(at(35, 3000), 3000), null);
        assert.strictEqual(watch.state.maxDistance, 35, 'the outlier does not grow the swing circle');
        watch.onFix(at(60, 4000), 4000);
        watch.onFix(at(65, 5000), 5000);
        assert.strictEqual(watch.onFix(at(70, 6000), 6000), 'alarm');
        assert.strictEqual(watch.state.alarm, true);
        assert.strictEqual(watch.onFix(at(75, 7000), 7000), null, 'only once');
        watch.acknowledge();
        watch.onFix(at(80, 8000), 8000);
        watch.onFix(at(80, 9000), 9000);
        assert.strictEqual(watch.onFix(at(80, 10000), 10000), 'alarm', 'again after the acknowledgement');
    });

    it('the alarm is over when the boat stays back inside the circle for a minute', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 300 }, 50);
        watch.activate(LAT, LON, 0);
        watch.onFix(at(60, 1000), 1000);
        watch.onFix(at(60, 2000), 2000);
        assert.strictEqual(watch.onFix(at(60, 3000), 3000), 'alarm');
        // swings back in, out again before a minute is over: still the alarm
        assert.strictEqual(watch.onFix(at(40, 4000), 4000), null);
        assert.strictEqual(watch.onFix(at(40, 50000), 50000), null);
        assert.strictEqual(watch.onFix(at(55, 60000), 60000), null, 'out again, no second alarm');
        assert.strictEqual(watch.state.alarm, true);
        // back inside: the minute counts from here
        assert.strictEqual(watch.onFix(at(40, 70000), 70000), null);
        assert.strictEqual(watch.onFix(at(30, 120000), 120000), null);
        assert.strictEqual(watch.onFix(at(30, 130000), 130000), 'alarmEnd');
        assert.strictEqual(watch.state.alarm, false);
        assert.strictEqual(watch.onFix(at(30, 200000), 200000), null, 'only once');
        // out again: a new alarm
        watch.onFix(at(70, 201000), 201000);
        watch.onFix(at(70, 202000), 202000);
        assert.strictEqual(watch.onFix(at(70, 203000), 203000), 'alarm');
    });

    it('lost positions during the alarm: back inside counts again from the next position', () => {
        const watch = new PositionWatch({ confirmFixes: 1, signalLostSeconds: 300 }, 50);
        watch.activate(LAT, LON, 0);
        assert.strictEqual(watch.onFix(at(60, 1000), 1000), 'alarm');
        watch.onFix(at(40, 2000), 2000);
        assert.strictEqual(watch.tick(400000), 'signalLost');
        assert.strictEqual(watch.onFix(at(40, 500000), 500000), 'signalBack', 'not over yet');
        assert.strictEqual(watch.state.alarm, true);
        assert.strictEqual(watch.onFix(at(40, 560000), 560000), 'alarmEnd');
    });

    it('alarm when the positions stop, and when they come back', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 300 }, 50);
        watch.activate(LAT, LON, 0);
        watch.onFix(at(10, 1000), 1000);
        assert.strictEqual(watch.tick(100000), null);
        assert.strictEqual(watch.tick(200000), 'signalWarning', 'after half of the time');
        assert.strictEqual(watch.tick(250000), null, 'the warning only once');
        assert.strictEqual(watch.tick(302000), 'signalLost');
        assert.strictEqual(watch.tick(400000), null, 'only once');
        assert.strictEqual(watch.onFix(at(10, 500000), 500000), 'signalBack');
    });

    it('restores an active watch and ignores one without position', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0 }, 50, {
            active: true,
            lat: LAT,
            lon: LON,
            radius: 80,
        });
        assert.strictEqual(watch.state.active, true);
        assert.strictEqual(watch.state.radius, 80);
        assert.strictEqual(watch.tick(1e12), null, 'signal check off');
        const broken = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0 }, 50, { active: true, lat: null });
        assert.strictEqual(broken.state.active, false);
    });

    it('pre-warning near the edge, over when the boat stays inside its line for a minute', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0, warningDistance: 10 }, 50);
        watch.activate(LAT, LON, 0);
        assert.strictEqual(watch.warningRadius, 40);
        assert.strictEqual(watch.onFix(at(45, 1000), 1000), null);
        assert.strictEqual(watch.onFix(at(46, 2000), 2000), null);
        assert.strictEqual(watch.onFix(at(45, 3000), 3000), 'warning');
        assert.strictEqual(watch.state.warning, true);
        assert.strictEqual(watch.state.alarm, false);
        assert.strictEqual(watch.onFix(at(30, 4000), 4000), null);
        assert.strictEqual(watch.onFix(at(30, 64000), 64000), 'warningEnd');
        assert.strictEqual(watch.state.warning, false);
        // a small circle keeps half of its radius
        watch.setRadius(16);
        assert.strictEqual(watch.warningRadius, 8);
        const off = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0 }, 50);
        assert.strictEqual(off.warningRadius, null);
    });

    it('no pre-warning of its own with the alarm or during it', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0, warningDistance: 10 }, 50);
        watch.activate(LAT, LON, 0);
        watch.handleFix(at(70, 1000), 1000);
        watch.handleFix(at(70, 2000), 2000);
        assert.deepStrictEqual(watch.handleFix(at(70, 3000), 3000), ['alarm']);
        assert.strictEqual(watch.state.warning, true);
        assert.deepStrictEqual(watch.handleFix(at(45, 4000), 4000), []);
    });

    it('warns when the boat moves for 30 s, not while the anchor is dug in', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0, driftSpeed: 0.6 }, 50);
        watch.activate(LAT, LON, 0);
        const fast = (ts, speed = 1) => ({ ...at(10, ts), speed });
        for (let ts = 1000; ts < 110000; ts += 10000) {
            assert.strictEqual(watch.onFix(fast(ts), ts), null, 'backing down after the start');
        }
        assert.strictEqual(watch.onFix(fast(125000), 125000), null);
        assert.strictEqual(watch.onFix(fast(140000), 140000), null);
        assert.strictEqual(watch.onFix(fast(150000, 0.3), 150000), null, 'a moment slower: from the start again');
        assert.strictEqual(watch.onFix(fast(160000), 160000), null);
        assert.strictEqual(watch.onFix(fast(185000), 185000), null);
        assert.strictEqual(watch.onFix(fast(191000), 191000), 'drift');
        assert.strictEqual(watch.state.drift, true);
        assert.strictEqual(watch.state.alarm, false, 'inside the circle and no pre-warning: a warning only');
        assert.strictEqual(watch.onFix(fast(200000, 0.2), 200000), null);
        assert.strictEqual(watch.onFix(fast(261000, 0.2), 261000), 'driftEnd');
    });

    it('moving in the pre-warning is an alarm before the edge', () => {
        const watch = new PositionWatch(
            { confirmFixes: 3, signalLostSeconds: 0, warningDistance: 10, driftSpeed: 0.6 },
            50,
        );
        watch.activate(LAT, LON, 0);
        const fix = (meters, ts, speed) => ({ ...at(meters, ts), speed });
        watch.onFix(fix(42, 200000, 0.1), 200000);
        watch.onFix(fix(42, 201000, 0.1), 201000);
        assert.strictEqual(watch.onFix(fix(43, 202000, 0.1), 202000), 'warning');
        watch.onFix(fix(43, 210000, 1), 210000);
        assert.deepStrictEqual(watch.handleFix(fix(45, 241000, 1), 241000), ['alarm'], 'not a drift warning as well');
        assert.strictEqual(watch.state.alarm, true);
        assert.strictEqual(watch.state.distance, 45);
        // acknowledged: the speed counts again
        watch.acknowledge();
        assert.strictEqual(watch.onFix(fix(45, 242000, 1), 242000), null);
        assert.strictEqual(watch.onFix(fix(46, 273000, 1), 273000), 'alarm');
    });

    it('the speed from the positions if the source has none, over at least 20 s', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 0, driftSpeed: 0.6 }, 500);
        watch.activate(LAT, LON, 0);
        watch.onFix(at(0, 200000), 200000);
        watch.onFix(at(2, 201000), 201000);
        assert.strictEqual(watch.state.speed, null, 'jitter of one second is no speed');
        let meters = 2;
        let event = null;
        for (let ts = 205000; ts <= 260000; ts += 5000) {
            meters += 5;
            event = watch.onFix(at(meters, ts), ts) || event;
        }
        assert.ok(Math.abs(watch.state.speed - 1) < 0.05, `speed ${watch.state.speed}`);
        assert.strictEqual(event, 'drift');
    });

    it('positions of a source that reports rarely are late only after some of its intervals', () => {
        const watch = new PositionWatch({ confirmFixes: 3, signalLostSeconds: 60 }, 50);
        watch.activate(LAT, LON, 0);
        for (let i = 1; i <= 6; i++) {
            watch.onFix(at(5, i * 1000), i * 1000);
        }
        assert.deepStrictEqual(watch.signalSeconds, { warning: 30, lost: 60 });
        assert.strictEqual(watch.tick(37000), 'signalWarning');
        assert.strictEqual(watch.tick(67000), 'signalLost');
        assert.strictEqual(watch.onFix(at(5, 70000), 70000), 'signalBack');
        // now every minute, e.g. only the fix quality of a receiver that stands still
        for (let i = 1; i <= 20; i++) {
            watch.onFix(at(5, 70000 + i * 60000), 70000 + i * 60000);
        }
        assert.deepStrictEqual(watch.signalSeconds, { warning: 120, lost: 180 });
        const last = 70000 + 20 * 60000;
        assert.strictEqual(watch.tick(last + 100000), null, 'not late after a minute and a half');
        assert.strictEqual(watch.tick(last + 130000), 'signalWarning');
        assert.strictEqual(watch.tick(last + 190000), 'signalLost');
    });
});

describe('events of the watch in the log', () => {
    const { emptyWatch, watchLogText } = require('../build/lib/watch');

    const log = (event, state = {}, boat = true) =>
        watchLogText(
            event,
            { ...emptyWatch(50), distance: 63, ...state },
            { boat, speed: '1.4 kn', silentSeconds: 65 },
        );

    it('in English, with the values', () => {
        assert.strictEqual(log('alarm'), 'anchor alarm, 63 m from the watch position (radius 50 m)');
        assert.strictEqual(
            log('alarm', { drift: true }, false),
            'position alarm, 63 m from the watch position (radius 50 m), moving at 1.4 kn',
        );
        assert.strictEqual(
            log('alarmEnd', { distance: 20 }),
            'anchor alarm over, back 20 m from the watch position (radius 50 m)',
        );
        assert.strictEqual(
            log('warning', { distance: 42 }),
            'anchor pre-warning, 42 m from the watch position (radius 50 m)',
        );
        assert.strictEqual(
            log('warningEnd', { distance: null }),
            'anchor pre-warning over, back 0 m from the watch position (radius 50 m)',
        );
        assert.strictEqual(log('drift'), 'anchor pre-warning, moving at 1.4 kn for 30 s');
        assert.strictEqual(log('driftEnd'), 'anchor pre-warning over, hardly moving any more');
        assert.strictEqual(log('signalWarning', {}, false), 'position pre-warning, no position for 65 s');
        assert.strictEqual(log('signalLost'), 'no position for 65 s');
        assert.strictEqual(log('signalBack'), 'positions are coming again');
    });
});

describe('anchor from the chain counter', () => {
    const { AnchorTracker, chainReach } = require('../build/lib/anchor');
    const settings = { bowHeight: 1, gpsToBow: 0, margin: 10 };
    const boat = meters => ({ lat: LAT, lon: LON + meters / M_PER_DEG_LON });

    it('reach of the chain from the depth and the bow height', () => {
        // 30 m chain, 7.22 m depth + 1 m bow: sqrt(900 - 8.22²) = 28.85
        assert.ok(Math.abs(chainReach(30, 7.22, 1) - 28.852) < 0.01);
        assert.strictEqual(chainReach(8, 7.22, 1), null, 'the chain does not reach the bottom');
        assert.strictEqual(chainReach(0.5, 3, 1), null, 'anchor up');
        assert.strictEqual(chainReach(20, null, 1), 20, 'without depth the chain lies flat');
    });

    it('anchor position where the chain reached the bottom, radius around it', () => {
        const anchor = new AnchorTracker(settings);
        anchor.onDepth(5);
        assert.strictEqual(anchor.onChain(0, 0, boat(0)), null);
        assert.strictEqual(anchor.onChain(3, 1000, boat(0)), 'dropped');
        assert.strictEqual(anchor.down, true);
        assert.strictEqual(anchor.radius(true), null, 'not on the bottom yet');
        assert.strictEqual(anchor.onChain(7, 2000, boat(2)), 'bottom', 'more than 5 m depth + 1 m bow');
        assert.ok(Math.abs(anchor.state.lon - boat(2).lon) < 1e-9, 'the position at the bottom');
        assert.strictEqual(anchor.onChain(30, 3000, boat(25)), null, 'the boat falls back, the anchor stays');
        assert.ok(Math.abs(anchor.state.lon - boat(2).lon) < 1e-9);
        // sqrt(900 - 36) = 29.39 + 10
        assert.strictEqual(anchor.radius(true), 40);
        assert.strictEqual(anchor.radius(false), 69, 'around the boat: twice the reach');
    });

    it('no heading while its source is off or silent: the boat is then drawn towards the anchor', () => {
        const { HEADING_STALE } = require('../build/lib/anchor');
        const anchor = new AnchorTracker({ ...settings, gpsToBow: 10 });
        anchor.onHeading(179, 1000);
        assert.strictEqual(anchor.headingAt(2000), 179);
        assert.strictEqual(anchor.headingAt(1000 + HEADING_STALE + 1), null, 'nothing came for a while');
        anchor.headingOnline = false;
        assert.strictEqual(anchor.headingAt(2000), null, 'the gateway is disconnected, its last value stays');
        // nor does it move the anchor to the bow
        anchor.onDepth(5);
        anchor.onChain(0, 0, boat(0));
        anchor.onChain(3, 2000, boat(0));
        assert.strictEqual(anchor.state.exact, false, 'the position of the antenna');
        assert.ok(Math.abs(anchor.state.lon - boat(0).lon) < 1e-9);
        anchor.headingOnline = true;
        assert.strictEqual(anchor.headingAt(2000), 179, 'connected again');
    });

    it('a depth of "not available" (NMEA 2000: 0xFFFFFFFF × 0.01 m) is unknown, also a saved one', () => {
        const anchor = new AnchorTracker(settings);
        anchor.onDepth(6);
        anchor.onDepth(42949672.95 + 0.25);
        assert.strictEqual(anchor.state.depth, null);
        anchor.onDepth(5.5);
        assert.strictEqual(anchor.state.depth, 5.5);
        const saved = new AnchorTracker(settings, { depth: 42949673.2, minDepth: 42949673.2, chain: 0.5 });
        assert.strictEqual(saved.state.depth, null);
        assert.strictEqual(saved.state.minDepth, null);
    });

    it('a falling tide enlarges the circle, a rising one does not shrink it', () => {
        const anchor = new AnchorTracker(settings);
        anchor.onDepth(10);
        anchor.onChain(0, 0, boat(0));
        anchor.onChain(40, 1000, boat(0));
        const before = anchor.radius(true);
        anchor.onDepth(6);
        const low = anchor.radius(true);
        assert.ok(low > before, `${low} > ${before}`);
        anchor.onDepth(12);
        assert.strictEqual(anchor.radius(true), low);
    });

    it('chain that was out before the start gives no anchor position', () => {
        const anchor = new AnchorTracker(settings);
        anchor.onDepth(7);
        assert.strictEqual(anchor.onChain(30, 0, null), null);
        assert.strictEqual(anchor.onChain(32, 1000, boat(30)), null, 'paying out more is no drop');
        assert.strictEqual(anchor.down, false);
        assert.ok(anchor.radius(false) > 0);
        anchor.setPosition(LAT, LON, 2000);
        assert.strictEqual(anchor.down, true, 'set by hand');
        assert.strictEqual(anchor.onChain(35, 3000, boat(30)), null);
        assert.strictEqual(anchor.state.lon, LON, 'the position set by hand stays');
    });

    it('anchor up clears the position', () => {
        const anchor = new AnchorTracker(settings, { chain: 0 });
        anchor.onDepth(4);
        assert.strictEqual(anchor.onChain(20, 1000, boat(0)), 'bottom', 'chain out at once');
        assert.strictEqual(anchor.onChain(0.4, 2000, boat(15)), 'up');
        assert.strictEqual(anchor.down, false);
        assert.strictEqual(anchor.state.lat, null);
        assert.strictEqual(anchor.radius(true), null);
    });

    it('the anchor falls at the bow: moved forward from the antenna with the heading', () => {
        const ship = { bowHeight: 1.5, gpsToBow: 7.5, margin: 5 };
        const anchor = new AnchorTracker(ship, { chain: 0 });
        anchor.onDepth(5);
        // heading east: the bow is 7.5 m east of the antenna
        anchor.onHeading(90, 1000);
        assert.strictEqual(anchor.onChain(20, 2000, boat(0)), 'bottom');
        assert.strictEqual(anchor.state.exact, true);
        assert.ok(Math.abs((anchor.state.lon - LON) * M_PER_DEG_LON - 7.5) < 0.05, 'at the bow');
        assert.ok(Math.abs(anchor.state.lat - LAT) < 1e-7);
        // reach sqrt(400 - 6.5²) = 18.91; + 7.5 bow to antenna + 5 = 31.4
        assert.strictEqual(anchor.radius(true), 32);
        // around the boat: 2 * (18.91 + 7.5) + 5 = 57.8
        assert.strictEqual(anchor.radius(false), 58);
    });

    it('without a fresh heading the anchor is the antenna, the radius covers the bow', () => {
        const ship = { bowHeight: 1.5, gpsToBow: 7.5, margin: 5 };
        const anchor = new AnchorTracker(ship, { chain: 0 });
        anchor.onDepth(5);
        anchor.onHeading(90, 0);
        // the heading is 2 minutes old
        assert.strictEqual(anchor.onChain(20, 120000, boat(0)), 'bottom');
        assert.strictEqual(anchor.state.exact, false);
        assert.strictEqual(anchor.state.lon, LON);
        // 18.91 + 2 * 7.5 + 5 = 38.9
        assert.strictEqual(anchor.radius(true), 39);
        anchor.setPosition(LAT, LON, 130000);
        assert.strictEqual(anchor.state.exact, true, 'set by hand: the anchor itself');
        assert.strictEqual(anchor.radius(true), 32);
    });

    it('did not hold: taken in until it hangs free, set again at a new place', () => {
        const anchor = new AnchorTracker(settings, { chain: 0 });
        anchor.onDepth(7);
        assert.strictEqual(anchor.onChain(10, 1000, boat(0)), 'bottom');
        assert.strictEqual(anchor.onChain(25, 2000, boat(15)), null);
        // taken in: 7 m depth + 1 m bow - 1 m = 7 m, above that the anchor may still lie on the bottom
        assert.strictEqual(anchor.onChain(8, 3000, boat(5)), null);
        assert.strictEqual(anchor.onChain(3, 4000, boat(3)), 'lifted');
        assert.strictEqual(anchor.down, true, 'it hangs under the bow');
        assert.strictEqual(anchor.state.bottom, false);
        assert.strictEqual(anchor.radius(true), null);
        assert.strictEqual(anchor.onChain(2, 5000, boat(40)), null, 'lifted once');
        assert.ok(Math.abs(anchor.state.lon - boat(3).lon) < 1e-9);
        // 40 m further: set again
        assert.strictEqual(anchor.onChain(12, 6000, boat(40)), 'bottom');
        assert.ok(Math.abs(anchor.state.lon - boat(40).lon) < 1e-9, 'the new place');
        assert.strictEqual(anchor.state.minDepth, 7);
    });

    it('a dragging anchor in deeper water is not lifted', () => {
        const anchor = new AnchorTracker(settings, { chain: 0 });
        anchor.onDepth(5);
        assert.strictEqual(anchor.onChain(12, 1000, boat(0)), 'bottom');
        anchor.onDepth(15);
        assert.strictEqual(anchor.onChain(12, 2000, boat(80)), null, 'the same chain, deeper water');
        assert.strictEqual(anchor.state.bottom, true);
        assert.strictEqual(anchor.state.lon, boat(0).lon);
    });
});

describe('track of the watch', () => {
    const { WatchTrackRecorder, MAX_WATCH_POINTS, WATCH_TRACK_HOLD } = require('../build/lib/watchTrack');
    const at = meters => [LAT, LON + meters / M_PER_DEG_LON];

    it('records a position every 2 m, and standing still every 5 minutes', () => {
        const rec = new WatchTrackRecorder();
        rec.start(1000);
        assert.strictEqual(rec.add(...at(0), 1000), true);
        assert.strictEqual(rec.add(...at(1), 2000), false, 'only 1 m');
        assert.strictEqual(rec.add(...at(2.5), 3000), true);
        assert.strictEqual(rec.add(...at(2.5), 2500), false, 'older than the last one');
        assert.strictEqual(rec.add(...at(2.6), 3000 + WATCH_TRACK_HOLD), true, 'standing: after the hold time');
        assert.strictEqual(rec.track.points.length, 3);
        assert.strictEqual(rec.track.since, 1000);
        assert.strictEqual(rec.dirty, true);
    });

    it('a new watch starts a new track, a full one keeps its start', () => {
        const rec = new WatchTrackRecorder({ since: 5, points: [[LAT, LON, 1], 'broken', [LAT, null, 2]] });
        assert.strictEqual(rec.track.points.length, 1, 'broken points are dropped');
        rec.start(10);
        assert.strictEqual(rec.track.points.length, 0);
        for (let i = 0; i <= MAX_WATCH_POINTS; i++) {
            rec.add(...at((i % 2) * 5), 10 + i * 1000);
        }
        const points = rec.track.points;
        assert.ok(points.length <= MAX_WATCH_POINTS, `${points.length}`);
        assert.strictEqual(points[0][2], 10, 'the start stays');
        assert.strictEqual(points[points.length - 1][2], 10 + MAX_WATCH_POINTS * 1000, 'the newest stays');
    });
});

describe('logbook', () => {
    const { applyChanges, logbookCsv, changesCsv } = require('../build/lib/logbook');
    const { text } = require('../build/lib/texts');
    const at = (h, m) => new Date(2026, 10, 23, h, m).getTime();
    const trip = () => ({
        id: '20261123-080000',
        start: at(8, 0),
        end: at(8, 45),
        distance: 42100,
        from: 'Home',
        to: 'Office; Kiel',
        stops: [{ start: at(8, 10), end: at(8, 20), lat: null, lon: null, place: 'Bakery' }],
        odometerStart: 12000,
        odometerEnd: 12042.1,
    });

    it('records every change', () => {
        const summary = trip();
        const changes = applyChanges(
            summary,
            { category: 'Business', purpose: ' Customer visit ', partner: '' },
            5,
            'admin.0',
        );
        assert.strictEqual(summary.category, 'business');
        assert.strictEqual(summary.purpose, 'Customer visit');
        assert.strictEqual(changes.length, 2, 'the empty partner was empty before');
        assert.deepStrictEqual(changes[0], {
            ts: 5,
            id: summary.id,
            field: 'category',
            old: null,
            new: 'business',
            source: 'admin.0',
        });
        assert.strictEqual(summary.changes, 2);
        assert.strictEqual(applyChanges(summary, { category: 'business' }, 6, 'x').length, 0, 'no change');
        const cleared = applyChanges(summary, { purpose: null }, 7, 'x');
        assert.strictEqual(cleared[0].old, 'Customer visit');
        assert.strictEqual(summary.purpose, undefined);
        assert.throws(() => applyChanges(summary, { category: 'holiday' }, 8, 'x'), /Invalid category/);
    });

    it('exports the logbook as CSV', () => {
        const summary = trip();
        applyChanges(summary, { category: 'business', partner: 'ACME "North"' }, 5, 'x');
        const csv = logbookCsv([summary], {
            lang: 'de',
            meters: 1000,
            unit: 'km',
            formatNumber: (v, d) => v.toFixed(d).replace('.', ','),
        });
        assert.strictEqual(csv.charCodeAt(0), 0xfeff, 'BOM for Excel');
        const lines = csv.substring(1).trim().split('\r\n');
        assert.strictEqual(lines.length, 2);
        assert.ok(lines[0].startsWith('Datum;Abfahrt;Ankunft;Km-Stand Beginn (km)'), lines[0]);
        const fields = lines[1].split(';');
        assert.strictEqual(fields[3], '12000');
        assert.strictEqual(fields[5], '42,1');
        assert.ok(lines[1].includes('"Office; Kiel"'), 'quoted');
        assert.ok(lines[1].includes('Bakery (08:10-08:20)'), lines[1]);
        assert.ok(lines[1].includes(';geschäftlich;'), lines[1]);
        assert.ok(lines[1].includes('"ACME ""North"""'), lines[1]);
        const changes = changesCsv(
            [{ ts: 5, id: summary.id, field: 'category', old: null, new: 'business', source: 'x' }],
            'en',
        );
        assert.ok(changes.includes(';Category;;business;x'), changes);
    });

    it('texts with placeholders and fallback to English', () => {
        assert.strictEqual(
            text('de', 'alarmText', { distance: 63, radius: 50 }),
            '63 m von der Wachposition entfernt (Radius 50 m)',
        );
        assert.strictEqual(text('xx', 'anchorAlarm'), 'Anchor alarm');
        assert.strictEqual(text('en', 'unknownKey'), 'unknownKey');
    });

    it('every text of the watch in every language, with its placeholders', () => {
        const keys = {
            alarmOver: ['distance', 'radius'],
            anchorWatchOn: ['radius'],
            positionWatchOn: ['radius'],
            anchorWatchEnded: [],
            positionWatchEnded: [],
            watchEndedIgnition: [],
            watchRadius: ['radius'],
            anchorRadius: ['radius', 'chain'],
            anchorRadiusDepth: ['radius', 'chain', 'depth'],
            alarmAcknowledged: [],
            chainJump: ['before', 'after'],
        };
        for (const lang of ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn']) {
            for (const [key, names] of Object.entries(keys)) {
                const values = Object.fromEntries(names.map(name => [name, `<${name}>`]));
                const result = text(lang, key, values);
                assert.notStrictEqual(result, key, `${lang}.${key} missing`);
                assert.ok(!/\{\w+}/.test(result), `${lang}.${key}: ${result}`);
                for (const name of names) {
                    assert.ok(result.includes(`<${name}>`), `${lang}.${key} without {${name}}`);
                }
                if (lang !== 'en') {
                    assert.notStrictEqual(result, text('en', key, values), `${lang}.${key} not translated`);
                }
            }
        }
    });
});

describe('journal', () => {
    const {
        Journal,
        applyComment,
        journalCsv,
        journalText,
        journalValue,
        durationHours,
        journalValuesOf,
        presetValues,
    } = require('../build/lib/journal');
    const at = (y, mo, d, h, m, s = 0) => new Date(y, mo, d, h, m, s).getTime();

    /** The file storage of the instance in memory */
    function memoryStore() {
        const files = {};
        return {
            files,
            readJson: async path => (files[path] ? JSON.parse(files[path]) : null),
            writeJson: async (path, data) => {
                files[path] = JSON.stringify(data);
            },
        };
    }

    const options = {
        lang: 'en',
        distanceUnit: 'nm',
        speedUnit: 'kn',
        formatNumber: (value, digits) => value.toFixed(digits),
    };

    it('stores the entries per year with IDs of their time', async () => {
        const store = memoryStore();
        const journal = new Journal(store, 'Boat');
        const a = await journal.add({ ts: at(2026, 11, 31, 23, 30), event: 'hourly', values: [] });
        const b = await journal.add({
            ts: at(2027, 0, 1, 0, 30),
            event: 'manual',
            values: [],
            comment: 'Happy new year',
        });
        const c = await journal.add({ ts: at(2027, 0, 1, 0, 30), event: 'engineOn', values: [] });
        assert.strictEqual(a.id, '20261231-233000');
        assert.strictEqual(b.id, '20270101-003000');
        assert.strictEqual(c.id, '20270101-003000-2', 'two in one second');
        assert.ok(store.files['Boat/journal-2026.json'] && store.files['Boat/journal-2027.json']);

        // read again from the files
        const again = new Journal(store, 'Boat');
        const list = await again.list(at(2026, 0, 1, 0, 0), at(2028, 0, 1, 0, 0));
        assert.deepStrictEqual(
            list.map(e => e.id),
            [c.id, b.id, a.id],
            'newest first, across the years',
        );
        assert.strictEqual((await again.last(at(2027, 5, 1, 0, 0))).id, c.id);
        assert.strictEqual((await again.find(b.id)).comment, 'Happy new year');
        assert.strictEqual(await again.find('20250101-000000'), null);
    });

    it('keeps every comment that was replaced', async () => {
        const entry = { id: 'x', ts: 1, event: 'anchor', values: [] };
        assert.strictEqual(applyComment(entry, '  Sand, holds well ', 10, 'state'), true);
        assert.strictEqual(entry.comment, 'Sand, holds well');
        assert.strictEqual(entry.edits, undefined, 'the first comment is no change');
        assert.strictEqual(applyComment(entry, 'Sand, holds well', 11, 'state'), false);
        applyComment(entry, 'Weed, set twice', 12, 'admin.0');
        applyComment(entry, '', 13, 'admin.0');
        assert.strictEqual(entry.comment, undefined);
        assert.deepStrictEqual(entry.edits, [
            { ts: 12, comment: 'Sand, holds well', source: 'admin.0' },
            { ts: 13, comment: 'Weed, set twice', source: 'admin.0' },
        ]);

        const store = memoryStore();
        const journal = new Journal(store, 'Boat');
        const added = await journal.add({ ts: at(2026, 5, 1, 12, 0), event: 'anchor', values: [], chain: 35 });
        await journal.comment(added.id, 'Good holding', 20, 'message');
        const read = await new Journal(store, 'Boat').find(added.id);
        assert.strictEqual(read.comment, 'Good holding', 'stored');
        assert.strictEqual(await journal.comment('20260601-130000', 'x', 21, 'message'), null);
    });

    it('drops the automatic entries of a trip that was too short, and forgets old positions', async () => {
        const store = memoryStore();
        const journal = new Journal(store, 'Boat');
        const start = at(2026, 5, 1, 10, 0);
        await journal.add({ ts: start, event: 'start', tripStart: start, values: [], lat: 54.4, lon: 10.2 });
        await journal.add({ ts: start + 60000, event: 'engineOff', tripStart: start, values: [] });
        await journal.add({ ts: start + 90000, event: 'manual', tripStart: start, values: [] });
        await journal.add({ ts: start + 120000, event: 'hourly', tripStart: start, values: [], comment: 'Keep' });
        await journal.add({ ts: start + 180000, event: 'engineOn', values: [], lat: 54.4, lon: 10.2 });
        assert.strictEqual(await journal.dropTrip(start), 2);
        const left = await journal.list(0, Infinity);
        assert.deepStrictEqual(
            left.map(e => e.event),
            ['engineOn', 'hourly', 'manual'],
        );
        assert.strictEqual(await journal.forgetPositions(start + 200000, [2026]), 1);
        assert.strictEqual((await journal.list(0, Infinity))[0].lat, undefined);
    });

    it('takes the values as they are, rounded, and leaves out old ones', () => {
        const now = 1_000_000_000;
        const state = (val, age = 0) => ({ val, ts: now - age, ack: true });
        assert.strictEqual(journalValue(state(1013.26), { digits: 0, maxAge: '' }, now), 1013);
        assert.strictEqual(journalValue(state(4.678), { digits: '', maxAge: '' }, now), 4.68, 'default 2 decimals');
        assert.strictEqual(journalValue(state(72, 11 * 60000), { digits: 0, maxAge: 10 }, now), null, 'too old');
        assert.strictEqual(journalValue(state(72, 9 * 60000), { digits: 0, maxAge: '10' }, now), 72);
        assert.strictEqual(journalValue(state('3908:18:00', 1e9), { digits: 1, maxAge: 0 }, now), '3908:18:00');
        assert.strictEqual(
            journalValue(state('3908:18:00', 1e9), { digits: 1, maxAge: 0, unit: 'h' }, now),
            3908.3,
            'engine hours of nmea in hours',
        );
        assert.strictEqual(journalValue(state('12:45', 1e9), { digits: 2, maxAge: 0, unit: ' h ' }, now), 12.75);
        assert.strictEqual(journalValue(state('06:45'), { digits: 1, unit: '' }, now), '06:45', 'a time stays a text');
        assert.strictEqual(journalValue(state('n/a'), { digits: 1, unit: 'h' }, now), 'n/a');
        assert.strictEqual(durationHours('1:30:36'), 1.51);
        assert.strictEqual(durationHours('3908:61'), null);
        assert.strictEqual(journalValue(state(' Clear sky '), { digits: 0 }, now), 'Clear sky');
        assert.strictEqual(journalValue(state(true), {}, now), true);
        assert.strictEqual(journalValue(state(null), {}, now), null);
        assert.strictEqual(journalValue(null, {}, now), null);
        assert.strictEqual(journalValue(state(''), {}, now), null);

        const values = [
            { object: 'Boat', name: 'Wind', stateId: 'nmea.0.windData.windSpeedTrue', enabled: true },
            { object: 'Boat', name: 'Off', stateId: 'x.0.a', enabled: false },
            { object: 'Car', name: 'Weather', stateId: 'x.0.b' },
            { object: 'Boat', name: '', stateId: 'x.0.c' },
            { object: ' Boat ', name: 'Depth', stateId: 'nmea.0.waterDepth.depth' },
        ];
        assert.deepStrictEqual(
            journalValuesOf(values, 'Boat').map(v => v.name),
            ['Wind', 'Depth'],
        );
    });

    it('writes an entry in one line and the journal as CSV', () => {
        const anchored = {
            id: '20260601-142000',
            ts: at(2026, 5, 1, 14, 20),
            event: 'anchor',
            place: 'Laboe bay',
            lat: 54.41,
            lon: 10.22,
            speed: 0.2,
            chain: 35,
            values: [
                { name: 'Air pressure', value: 1013, unit: 'hPa' },
                { name: 'Weather', value: 'Clear sky' },
            ],
            comment: 'Sand; holds',
        };
        assert.strictEqual(
            journalText(anchored, options),
            'Anchored 02:20 PM, Laboe bay, 35 m chain, Air pressure 1013 hPa, Weather Clear sky, "Sand; holds"'.replace(
                '02:20 PM',
                new Date(anchored.ts).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }),
            ),
        );
        const underway = {
            id: '20260601-110000',
            ts: at(2026, 5, 1, 11, 0),
            event: 'hourly',
            speed: 5.2,
            course: 87,
            distance: 4.3,
            engine: false,
            values: [
                { name: 'Air pressure', value: 1014, unit: 'hPa' },
                { name: 'Wind', value: 12.4, unit: 'kn' },
            ],
        };
        const csv = journalCsv([underway, anchored], options);
        assert.ok(csv.startsWith('\ufeff'), 'with the byte order mark for Excel');
        const lines = csv.slice(1).trim().split('\r\n');
        assert.strictEqual(lines.length, 3);
        const head = lines[0].split(';');
        assert.deepStrictEqual(head.slice(-4), ['Air pressure (hPa)', 'Wind (kn)', 'Weather', 'Comment']);
        const first = lines[1].split(';');
        assert.strictEqual(first[2], 'Underway');
        assert.strictEqual(first[6], '5.2');
        assert.strictEqual(first[7], '87');
        assert.strictEqual(first[9], 'off');
        assert.strictEqual(first[11], '1014', 'without the unit, it is in the head');
        assert.ok(lines[2].endsWith(';Clear sky;"Sand; holds"'), lines[2]);
        assert.ok(lines[2].includes(';54.410000;10.220000;'));
    });

    it('finds the values of the presets: a fresh sensor of the boat first, else the newest', async () => {
        const now = Date.UTC(2026, 11, 26, 12, 0);
        const day = 24 * 3600000;
        const states = {
            'nmea.0.actualPressure.pressure': { unit: 'hPa', ts: now - 4 * day },
            'nmea.0.environmentalParameters.atmosphericPressure': { unit: 'hPa', ts: now - 180 * day },
            'open-meteo-weather.0.weather.current.pressure_msl': { unit: 'hPa', ts: now - 600000 },
            'open-meteo-weather.0.weather.current.weather_text': { ts: now - 600000 },
            'nmea.0.windData.windSpeedTrue': { unit: 'kn', ts: now - 1000 },
            'nmea.1.windData.windSpeedAverage': { unit: 'kn', ts: now - 1000 },
            'nmea.0.engineParametersDynamic.totalEngineHours': { ts: now - 2 * day },
            'witmotion.0.waves.height': { unit: 'm', ts: now - 60000 },
        };
        const asked = [];
        const find = async pattern => {
            asked.push(pattern);
            const regex = new RegExp(`^${pattern.replace(/\./g, '\\.').replace(/\*/g, '[^.]+')}$`);
            return Object.entries(states)
                .filter(([id]) => regex.test(id))
                .map(([id, s]) => ({ id, unit: s.unit, ts: s.ts }));
        };
        const boat = await presetValues('boat', find, 'nmea.0', 'de', now);
        const byName = Object.fromEntries(boat.map(v => [v.name, v]));
        assert.strictEqual(
            byName.Luftdruck.stateId,
            'open-meteo-weather.0.weather.current.pressure_msl',
            'the sensor sent nothing for days',
        );
        assert.strictEqual(byName.Luftdruck.unit, 'hPa');
        assert.strictEqual(byName.Wetter.stateId, 'open-meteo-weather.0.weather.current.weather_text');
        assert.strictEqual(byName.Wind.stateId, 'nmea.0.windData.windSpeedTrue', 'the instance of the source');
        assert.strictEqual(byName.Wellenhöhe.stateId, 'witmotion.0.waves.height');
        assert.strictEqual(
            byName.Motorstunden.stateId,
            'nmea.0.engineParametersDynamic.totalEngineHours',
            'no fresher one: the newest',
        );
        assert.strictEqual(byName.Motorstunden.maxAge, '', 'engine hours never get too old');
        assert.ok(!asked.some(p => p.startsWith('nmea.*')), 'the nmea instance of the object is used');
        assert.strictEqual(byName.Böen, undefined, 'nothing found, nothing added');

        const car = await presetValues('car', find, '', 'en', now);
        assert.deepStrictEqual(
            car.map(v => v.name),
            ['Weather'],
        );
    });
});

describe('speech output', () => {
    const {
        shouldSpeak,
        speechMode,
        speechRepeatMs,
        speechTargets,
        speechValue,
        SPEECH_REPEAT_MAX,
    } = require('../build/lib/speech');

    it('the states to write to', () => {
        assert.deepStrictEqual(speechTargets(''), []);
        assert.deepStrictEqual(speechTargets(undefined), []);
        assert.deepStrictEqual(speechTargets(' sayit.0.tts.text '), ['sayit.0.tts.text']);
        assert.deepStrictEqual(
            speechTargets('sayit.0.tts.text, alexa2.0.Echo-Devices.G0.Commands.speak;sayit.0.tts.text'),
            ['sayit.0.tts.text', 'alexa2.0.Echo-Devices.G0.Commands.speak'],
        );
    });

    it('what is spoken: the alarms also without a setting', () => {
        assert.strictEqual(speechMode(undefined), 'alarms', 'configured before there was a setting');
        assert.strictEqual(speechMode('nonsense'), 'alarms');
        assert.strictEqual(shouldSpeak(undefined, true), true);
        assert.strictEqual(shouldSpeak(undefined, false), false);
        assert.strictEqual(shouldSpeak('alarms', false), false);
        assert.strictEqual(shouldSpeak('all', false), true);
        assert.strictEqual(shouldSpeak('all', true), true);
        assert.strictEqual(shouldSpeak('none', true), false);
    });

    it('the volume in front of the text', () => {
        assert.strictEqual(speechValue('Anchor alarm!', null), 'Anchor alarm!');
        assert.strictEqual(speechValue('Anchor alarm!', NaN), 'Anchor alarm!', 'empty setting');
        assert.strictEqual(speechValue('Anchor alarm!', 0), 'Anchor alarm!');
        assert.strictEqual(speechValue('Anchor alarm!', 85.4), '85;Anchor alarm!');
        assert.strictEqual(speechValue('Anchor alarm!', 150), '100;Anchor alarm!');
    });

    it('the time between the repetitions of the alarm stays in a range a timer can handle', () => {
        assert.strictEqual(speechRepeatMs(0), 0, 'spoken once');
        assert.strictEqual(speechRepeatMs(-5), 0);
        assert.strictEqual(speechRepeatMs(NaN), 0);
        assert.strictEqual(speechRepeatMs(1), 10_000);
        assert.strictEqual(speechRepeatMs(60), 60_000);
        assert.strictEqual(speechRepeatMs(2_147_484), 3_600_000, 'more than a 32 bit timer');
        assert.strictEqual(speechRepeatMs(Infinity), 3_600_000);
        const field = require('../admin/jsonConfig.json').items._general.items.speechRepeatSeconds;
        assert.strictEqual(field.max, SPEECH_REPEAT_MAX, 'the settings have the same limit');
    });
});

describe('foreign values: commands are no values', () => {
    const { ForeignValues } = require('../build/lib/foreignValues');

    const OBJECTS = {
        'alias.0.car.lat': { common: { alias: { id: 'vw.0.car.lat' } } },
        'alias.0.boat.chain': { common: { alias: { id: '0_userdata.0.boat.chain' } } },
        'alias.0.boat.depth': { common: { alias: { id: { read: 'nmea.0.depth', write: '0_userdata.0.depth' } } } },
        'alias.0.boat.heading': { common: { alias: { id: { read: 'javascript.0.heading', write: 'nmea.0.h' } } } },
        'alias.0.broken': { common: {} },
    };
    const create = async () => {
        const asked = [];
        const values = new ForeignValues(async id => {
            asked.push(id);
            return OBJECTS[id] || null;
        });
        await values.resolveAliases([...Object.keys(OBJECTS), 'alias.0.missing', 'nmea.0.depth', '0_userdata.0.x']);
        return { values, asked };
    };

    it('a state of an adapter counts only when it is confirmed', async () => {
        const { values } = await create();
        for (const id of ['nmea.0.depth', 'vw.0.car.lat', 'mqtt.0.owntracks.phone', 'nmea.0.info.connection']) {
            assert.strictEqual(values.isValue(id, { val: 1, ack: true }), true, id);
            assert.strictEqual(values.isValue(id, { val: 1, ack: false }), false, id);
        }
    });

    it('what an adapter writes to its own state is a value, also without ack', async () => {
        const { values } = await create();
        const written = (id, from) => values.isValue(id, { val: 1, ack: false, from });
        assert.strictEqual(written('cloud.0.services.custom_gps', 'system.adapter.cloud.0'), true);
        assert.strictEqual(written('node-red.1.boat.chain', 'system.adapter.node-red.1'), true);
        assert.strictEqual(written('alias.0.car.lat', 'system.adapter.vw.0'), true, 'the owner of the state behind it');
        assert.strictEqual(written('cloud.0.services.custom_gps', 'system.adapter.cloud.1'), false);
        assert.strictEqual(written('nmea.0.chain', 'system.adapter.javascript.0'), false);
        assert.strictEqual(written('nmea.0.chain', 'system.adapter.nmea.01'), false);
    });

    it('nobody confirms the states of the user and of the scripts: every value counts', async () => {
        const { values } = await create();
        for (const id of ['0_userdata.0.boat.chain', 'javascript.0.position', 'javascript.12.boat.chain']) {
            assert.strictEqual(values.isValue(id, { val: 1, ack: true }), true, id);
            assert.strictEqual(values.isValue(id, { val: 1, ack: false }), true, id);
        }
        assert.strictEqual(values.isValue('my.0.0_userdata.0.x', { val: 1, ack: false }), false);
        assert.strictEqual(values.isValue('javascriptx.0.x', { val: 1, ack: false }), false);
    });

    it('an alias follows the state it reads from', async () => {
        const { values, asked } = await create();
        const command = { val: 1, ack: false };
        assert.strictEqual(values.isValue('alias.0.car.lat', command), false);
        assert.strictEqual(values.isValue('alias.0.boat.chain', command), true);
        assert.strictEqual(values.isValue('alias.0.boat.depth', command), false, 'read, not write');
        assert.strictEqual(values.isValue('alias.0.boat.heading', command), true, 'read, not write');
        assert.strictEqual(values.isValue('alias.0.broken', command), false);
        assert.strictEqual(values.isValue('alias.0.missing', command), false);
        assert.strictEqual(values.isValue('alias.0.car.lat', { val: 1, ack: true }), true);
        assert.ok(!asked.includes('nmea.0.depth') && !asked.includes('0_userdata.0.x'), 'only aliases are looked up');
    });
});

describe('place names', () => {
    const { transliterateGreek, acceptLanguage, Geocoder, hasGreek } = require('../build/lib/places');

    it('Greek in Latin letters', () => {
        assert.strictEqual(transliterateGreek('Νυδρίου - Βασιλικής'), 'Nydriou - Vasilikis');
        assert.strictEqual(transliterateGreek('Λευκάδα'), 'Lefkada');
        assert.strictEqual(transliterateGreek('Ευρώπη'), 'Evropi');
        assert.strictEqual(transliterateGreek('Μπαλί'), 'Bali', 'μπ at the start of a word');
        assert.strictEqual(transliterateGreek('Άγιος Νικόλαος'), 'Agios Nikolaos');
        assert.strictEqual(transliterateGreek('ΘΕΣΣΑΛΟΝΙΚΗ'), 'THESSALONIKI');
        assert.strictEqual(
            transliterateGreek('Hafenstraße 1, Müllheim'),
            'Hafenstraße 1, Müllheim',
            'no Greek: as it is',
        );
        assert.strictEqual(hasGreek('Νυδρί'), true);
        assert.strictEqual(hasGreek('Nydri'), false);
    });

    it('asks for the language of the system, then English', () => {
        assert.strictEqual(acceptLanguage('de'), 'de,en');
        assert.strictEqual(acceptLanguage('en'), 'en');
        assert.strictEqual(acceptLanguage('zh-cn'), 'zh,en');
    });

    it('names without the administrative words, a cache of other languages is dropped', () => {
        const log = { debug() {}, info() {}, warn() {}, error() {} };
        const geocoder = new Geocoder('test', 'de', log, TIMERS.delay);
        assert.strictEqual(
            geocoder.readable('Νυδρίου - Βασιλικής, Δημοτική Ενότητα Ελλομένου'),
            'Nydriou - Vasilikis, Ellomenou',
        );
        geocoder.load({ '38.7,20.7': 'Νυδρί' });
        const cache = geocoder.takeChanges();
        assert.deepStrictEqual(cache, { '#version': 'de,en|2' }, 'the old cache is gone');
        geocoder.load(cache);
        assert.strictEqual(geocoder.takeChanges(), null, 'the own cache stays');
    });
});

describe('state usages (getStateUsages)', () => {
    const { analyzeConfig, toStateUsages, filterStateUsages, StateUsages } = require('../build/lib/stateUsages');

    const OBJECTS = {
        'system.adapter.nmea.0': { native: { chainLength: '0_userdata.0.boat.chain' } },
        'nmea.0.gnssPositionData.position': {},
        'nmea.0.waterDepth.waterDepthTrue': {},
        'nmea.0.vesselHeading.headingTrue': {},
        'nmea.0.info.connection': {},
    };
    const deps = (objects = OBJECTS) => ({
        exists: async id => !!objects[id],
        getObject: async id => objects[id] || null,
        objectId: name => name.trim().replace(/[\s.]+/g, '_'),
    });
    const boat = (extra = {}) => ({
        enabled: true,
        name: 'Vita Nova',
        type: 'boat',
        consumptionMode: 'none',
        watchSpeech: 'alarms',
        ...extra,
    });
    const car = (extra = {}) => ({
        enabled: true,
        name: 'Car',
        type: 'car',
        consumptionMode: 'level',
        consumptionStateId: 'vw.0.car.fuelLevel',
        priceStateId: 'tankerkoenig.0.stations.0.diesel',
        odometerId: 'vw.0.car.odometer',
        watchSpeech: 'none',
        ...extra,
    });
    const nmeaSource = (extra = {}) => ({
        enabled: true,
        object: 'Vita_Nova',
        type: 'nmea',
        baseId: 'nmea.0',
        ...extra,
    });
    const genericSource = (extra = {}) => ({
        enabled: true,
        object: 'Car',
        type: 'generic',
        positionFormat: 'separate',
        latitudeId: 'vw.0.car.lat',
        longitudeId: 'vw.0.car.lon',
        speedId: '',
        ...extra,
    });
    const table = usages =>
        usages.map(u => [u.id, u.access.join(','), u.where.join(' / '), u.active === false ? 'off' : 'on']);

    it('lists the states of the sources after the preset, the anchor watch from the nmea source and the speech output', async () => {
        const raw = await analyzeConfig(
            { objects: [boat()], sources: [nmeaSource()], speechIds: 'sayit.0.tts.text, alexa2.0.Echo.speak' },
            deps(),
        );
        assert.deepStrictEqual(table(toStateUsages(raw, 'trips.0')), [
            ['nmea.0.gnssPositionData.position', 'read,trigger', 'Vita Nova / Source 1 (nmea.0) / Position', 'on'],
            ['nmea.0.cogSogRapidUpdate.sog', 'read,trigger', 'Vita Nova / Source 1 (nmea.0) / Speed', 'on'],
            [
                'nmea.0.engineParametersRapidUpdate.speed',
                'read,trigger',
                'Vita Nova / Source 1 (nmea.0) / Ignition / engine',
                'on',
            ],
            ['nmea.0.gnssPositionData.hdop', 'read,trigger', 'Vita Nova / Source 1 (nmea.0) / Accuracy', 'on'],
            ['nmea.0.gnssPositionData.altitude', 'read,trigger', 'Vita Nova / Source 1 (nmea.0) / Altitude', 'on'],
            [
                '0_userdata.0.boat.chain',
                'read,trigger',
                'Vita Nova / Anchor watch / position watch / Chain counter (m)',
                'on',
            ],
            [
                'nmea.0.waterDepth.waterDepthTrue',
                'read,trigger',
                'Vita Nova / Anchor watch / position watch / Depth (m)',
                'on',
            ],
            [
                'nmea.0.vesselHeading.headingTrue',
                'read,trigger',
                'Vita Nova / Anchor watch / position watch / Heading (°)',
                'on',
            ],
            [
                'nmea.0.info.connection',
                'read,trigger',
                'Vita Nova / Anchor watch / position watch / Connection of the heading source',
                'on',
            ],
            ['sayit.0.tts.text', 'write', 'Anchor watch / position watch / State for the speech output', 'on'],
            ['alexa2.0.Echo.speak', 'write', 'Anchor watch / position watch / State for the speech output', 'on'],
        ]);
        const usage = toStateUsages(raw, 'trips.0')[0];
        assert.strictEqual(usage.objectId, 'system.adapter.trips.0');
        assert.strictEqual(usage.link, '#tab-instances/config/system.adapter.trips.0');
    });

    it('takes the own states of the anchor watch before those of the nmea source', async () => {
        const raw = await analyzeConfig(
            { objects: [boat({ anchorChainId: ' my.0.chain ', anchorDepthId: 'my.0.depth' })], sources: [] },
            deps(),
        );
        assert.deepStrictEqual(
            raw.map(u => u.id),
            ['my.0.chain', 'my.0.depth'],
        );
    });

    it('lists the consumption, the price and the odometer; the price only with a consumption', async () => {
        const raw = await analyzeConfig({ objects: [car()], sources: [genericSource()] }, deps());
        assert.deepStrictEqual(table(toStateUsages(raw, 'trips.0')), [
            ['vw.0.car.lat', 'read,trigger', 'Car / Source 1 (vw.0.car) / Latitude', 'on'],
            ['vw.0.car.lon', 'read,trigger', 'Car / Source 1 (vw.0.car) / Longitude', 'on'],
            ['vw.0.car.fuelLevel', 'read,trigger', 'Car / State of the consumption', 'on'],
            ['tankerkoenig.0.stations.0.diesel', 'read', 'Car / Price state', 'on'],
            ['vw.0.car.odometer', 'read', 'Car / Odometer state', 'on'],
        ]);
        const none = await analyzeConfig({ objects: [car({ consumptionMode: 'none' })], sources: [] }, deps());
        assert.deepStrictEqual(table(toStateUsages(none, 'trips.0')), [
            ['tankerkoenig.0.stations.0.diesel', 'read', 'Car / Price state', 'off'],
            ['vw.0.car.odometer', 'read', 'Car / Odometer state', 'on'],
        ]);
    });

    it('a switched off source or object is not active; nobody speaks: the speech output is not active', async () => {
        const raw = await analyzeConfig(
            {
                objects: [car({ enabled: false, consumptionMode: 'none', priceStateId: '', odometerId: '' })],
                sources: [
                    genericSource(),
                    genericSource({ enabled: true, latitudeId: 'b.0.lat', longitudeId: 'b.0.lon' }),
                ],
                speechIds: 'sayit.0.tts.text',
            },
            deps(),
        );
        assert.deepStrictEqual(
            toStateUsages(raw, 'trips.0').map(u => [u.id, u.active]),
            [
                ['vw.0.car.lat', false],
                ['vw.0.car.lon', false],
                ['b.0.lat', false],
                ['b.0.lon', false],
                ['sayit.0.tts.text', false],
            ],
        );
        const offSource = await analyzeConfig(
            {
                objects: [car({ consumptionMode: 'none', priceStateId: '', odometerId: '' })],
                sources: [genericSource({ enabled: false })],
            },
            deps(),
        );
        assert.deepStrictEqual(
            offSource.map(u => [u.id, u.active]),
            [
                ['vw.0.car.lat', false],
                ['vw.0.car.lon', false],
            ],
        );
    });

    it('a boat without a running nmea source has no anchor watch from it, unless the boat is switched off', async () => {
        const running = await analyzeConfig({ objects: [boat()], sources: [nmeaSource({ enabled: false })] }, deps());
        assert.ok(!running.some(u => u.id === '0_userdata.0.boat.chain'));
        const off = await analyzeConfig(
            { objects: [boat({ enabled: false })], sources: [nmeaSource({ enabled: false })] },
            deps(),
        );
        assert.deepStrictEqual(
            off.filter(u => u.id === '0_userdata.0.boat.chain').map(u => u.active),
            [false],
        );
    });

    it('a source names its object by its name or its ID; an object configured twice is listed once', async () => {
        const raw = await analyzeConfig(
            {
                objects: [boat(), boat({ type: 'car' })],
                sources: [nmeaSource({ object: 'Vita Nova' }), nmeaSource({ object: 'Other', baseId: 'nmea.1' })],
            },
            deps(),
        );
        assert.ok(raw.every(u => !u.id.startsWith('nmea.1.')));
        assert.strictEqual(raw.filter(u => u.id === '0_userdata.0.boat.chain').length, 1);
    });

    it('translates the places, falls back to English and copes with broken settings', async () => {
        const raw = await analyzeConfig({ objects: [car()], sources: [genericSource()] }, deps());
        assert.deepStrictEqual(toStateUsages(raw, 'trips.0', 'de')[0].where, [
            'Car',
            'Quelle 1 (vw.0.car)',
            'Breitengrad',
        ]);
        assert.deepStrictEqual(toStateUsages(raw, 'trips.0', 'xx')[0].where, [
            'Car',
            'Source 1 (vw.0.car)',
            'Latitude',
        ]);
        assert.deepStrictEqual(await analyzeConfig({}, deps()), []);
        assert.deepStrictEqual(
            await analyzeConfig({ objects: [null, { name: '' }, 'x'], sources: [null, {}], speechIds: 5 }, deps()),
            [],
        );
    });

    it('answers admin, filters by ID and analyzes the settings once', async () => {
        let reads = 0;
        const counting = { ...deps(), exists: async id => (reads++, !!OBJECTS[id]) };
        const usages = new StateUsages({ objects: [boat()], sources: [nmeaSource()] }, 'trips.0', counting);
        const all = await usages.answer(undefined);
        assert.strictEqual(all.version, 1);
        assert.strictEqual(all.usages.length, 9);
        const readsAfterFirst = reads;
        const some = await usages.answer({ ids: ['nmea.0.info.connection', 7], lang: 'ru' });
        assert.deepStrictEqual(
            some.usages.map(u => u.where[2]),
            ['Соединение источника курса'],
        );
        assert.strictEqual(reads, readsAfterFirst);
        assert.strictEqual(filterStateUsages(all.usages, []).length, 9);

        let fail = true;
        const failing = new StateUsages({ objects: [boat()], sources: [nmeaSource()] }, 'trips.0', {
            ...deps(),
            exists: async id => {
                if (fail) {
                    throw new Error('no connection');
                }
                return !!OBJECTS[id];
            },
        });
        assert.deepStrictEqual(await failing.answer({}), { version: 1, usages: [], error: 'no connection' });
        fail = false;
        assert.strictEqual((await failing.answer({})).usages.length, 9);
    });
});
