'use strict';

const assert = require('node:assert');
const path = require('node:path');
const { tests } = require('@iobroker/testing');

const LAT = 54.32;
const LON = 10.13;
const M_PER_DEG_LON = 111320 * Math.cos((LAT * Math.PI) / 180);

const CONFIG = {
    objects: [
        {
            enabled: true,
            name: 'Car',
            type: 'car',
            useIgnition: true,
            consumptionMode: 'distance',
            consumption: 6,
            consumptionUnit: 'l',
            price: 1.8,
            notify: false,
        },
    ],
    sources: [
        {
            enabled: true,
            object: 'Car',
            type: 'generic',
            priority: 1,
            positionFormat: 'latlon',
            positionId: '0_userdata.0.car.position',
            speedId: '0_userdata.0.car.speed',
            speedUnit: 'km/h',
            maxAge: 60,
        },
    ],
    places: [{ name: 'Home', latitude: LAT, longitude: LON, radius: 100, privacy: false }],
    homePlace: 'Home',
    liveInterval: 1,
};

async function waitFor(check, timeout = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        const result = await check();
        if (result) {
            return result;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error('Timeout');
}

// The start of the adapter, and a trip with the states of a car
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('trips: a car', getHarness => {
            let harness;

            const getState = id =>
                new Promise((resolve, reject) =>
                    harness.states.getState(id, (err, state) => (err ? reject(err) : resolve(state))),
                );
            const setState = (id, state) =>
                new Promise((resolve, reject) =>
                    harness.states.setState(id, state, err => (err ? reject(err) : resolve())),
                );
            const readFile = (adapter, name) =>
                new Promise(resolve =>
                    harness.objects.readFile(adapter, name, (err, data) => resolve(err ? null : data)),
                );

            before(async function () {
                this.timeout(60000);
                harness = getHarness();
                await harness.changeAdapterConfig(harness.adapterName, { native: CONFIG });
                await harness.startAdapterAndWait();
            });

            it('creates the states of the object', async () => {
                await waitFor(async () => (await getState('trips.0.Car.live.active'))?.val === false);
            }).timeout(30000);

            it('names the states of its settings (getStateUsages)', async () => {
                const ask = message =>
                    new Promise(resolve => harness.sendTo('trips.0', 'getStateUsages', message, resolve));
                const answer = await ask({ lang: 'de' });
                assert.strictEqual(answer.version, 1);
                assert.strictEqual(answer.error, undefined);
                assert.deepStrictEqual(
                    answer.usages.map(usage => [usage.id, usage.access, usage.where]),
                    [
                        [
                            '0_userdata.0.car.position',
                            ['read', 'trigger'],
                            ['Car', 'Quelle 1 (0_userdata.0.car.position)', 'Position'],
                        ],
                        [
                            '0_userdata.0.car.speed',
                            ['read', 'trigger'],
                            ['Car', 'Quelle 1 (0_userdata.0.car.position)', 'Geschwindigkeit'],
                        ],
                    ],
                );
                assert.strictEqual(answer.usages[0].link, '#tab-instances/config/system.adapter.trips.0');
                const only = await ask({ ids: ['0_userdata.0.car.speed'] });
                assert.deepStrictEqual(
                    only.usages.map(usage => usage.where[2]),
                    ['Speed'],
                );
            }).timeout(10000);

            it('records a trip of 10 km and its consumption', async () => {
                // 60 km/h eastwards, one position per second, with time stamps of the last 15 minutes
                const start = Date.now() - 15 * 60000;
                const speed = 60 / 3.6;
                for (let i = 0; i < 600; i++) {
                    const ts = start + i * 1000;
                    const lon = LON + (i * speed) / M_PER_DEG_LON;
                    await setState('0_userdata.0.car.speed', { val: i ? 60 : 0, ack: true, ts });
                    await setState('0_userdata.0.car.position', { val: `${LAT};${lon.toFixed(7)}`, ack: true, ts });
                }
                await waitFor(async () => (await getState('trips.0.Car.live.active'))?.val === true);
                // the live states are written once per second of the wall clock, the positions came faster: the next
                // tick writes the rest
                let live = null;
                try {
                    await waitFor(async () => {
                        live = await getState('trips.0.Car.live.distance');
                        return live?.val > 9;
                    });
                } catch {
                    assert.fail(`live distance ${live?.val}`);
                }

                const previousId = (await getState('trips.0.Car.lastTrip.id'))?.val;
                // the file storage of the test directory may keep the trips of an earlier run
                const previousTrips = (await getState('trips.0.Car.stats.total.trips'))?.val || 0;
                await setState('trips.0.Car.control.endTrip', { val: true, ack: false });
                await waitFor(async () => {
                    const state = await getState('trips.0.Car.lastTrip.id');
                    return state?.val && state.val !== previousId;
                });
                const distance = await getState('trips.0.Car.lastTrip.distance');
                assert.ok(Math.abs(distance.val - 10) < 0.3, `distance ${distance.val} km`);
                assert.strictEqual((await getState('trips.0.Car.lastTrip.from')).val, 'Home');
                const consumption = (await getState('trips.0.Car.lastTrip.consumption')).val;
                assert.ok(Math.abs(consumption - 0.6) < 0.02, `consumption ${consumption}`);
                const cost = (await getState('trips.0.Car.lastTrip.cost')).val;
                assert.ok(Math.abs(cost - 1.08) < 0.05, `cost ${cost}`);
                assert.strictEqual((await getState('trips.0.Car.stats.total.trips')).val, previousTrips + 1);
                assert.strictEqual((await getState('trips.0.Car.live.active')).val, false);

                const gpx = (await getState('trips.0.Car.lastTrip.gpx')).val;
                assert.ok(gpx.startsWith('/trips.0/Car/tracks/'), gpx);
                const file = await readFile('trips.0', gpx.replace('/trips.0/', ''));
                assert.ok(file && file.toString().includes('<trkpt'), 'GPX file stored');
            }).timeout(120000);
        });
    },
});
