<img src="admin/trips.svg" style="width: 100px;"/>

# ioBroker.trips

![Number of Installations](http://iobroker.live/badges/trips-installed.svg)
![Number of Installations](http://iobroker.live/badges/trips-stable.svg)
[![NPM version](http://img.shields.io/npm/v/iobroker.trips.svg)](https://www.npmjs.com/package/iobroker.trips)

![Test and Release](https://github.com/ioBroker/ioBroker.trips/workflows/Test%20and%20Release/badge.svg)
[![Translation status](https://weblate.iobroker.net/widgets/adapters/-/trips/svg-badge.svg)](https://weblate.iobroker.net/engage/adapters/?utm_source=widget)
[![Downloads](https://img.shields.io/npm/dm/iobroker.trips.svg)](https://www.npmjs.com/package/iobroker.trips)

Turns GPS positions into trips: for a car, a boat or a person. The adapter takes the positions from one or more
sources, filters the GPS jitter and outliers, detects the start and the end of each trip and calculates distance,
duration, speeds, stops, consumption and costs. Every trip is stored as GeoJSON and GPX, and a summary can be sent
to a messenger after each trip. On top: a logbook with category, purpose and change log, the share under sail for
boats, and an anchor watch that also works as a theft watch for cars.

## How it works

1. **Sources**: each object gets one or more sources. Supported:
    - `ioBroker.nmea` - position, SOG, HDOP, altitude and the engine RPM (as engine on/off)
    - `ioBroker.serial-gps` - position, speed, HDOP, altitude, time of the fix. With `minDistance` it writes the
      position only after a movement: the fix quality confirms the position of a standing receiver, so the anchor
      watch does not take it for a lost signal
    - Teltonika routers (RUT/RUTX) via `ioBroker.teltonika` with the GPS enabled
    - Generic: two states latitude/longitude, or one state `lat;lon`, `lon;lat` or JSON
      (`{"lat":..,"lon":..}`, `{"latitude":..,"longitude":..}`, GeoJSON point). This way any tracker works,
      e.g. Traccar, OwnTracks or a phone app, plus optional states for the speed, ignition, accuracy, altitude and
      the time of the fix.
2. **Fusion**: with several sources the one with the best priority wins as long as its positions are fresh
   (`Max. age`) and accurate enough. Otherwise the next one takes over (e.g. NMEA before Teltonika before the phone).
3. **Filter**: positions with a bad accuracy are ignored, single jumps with an impossible speed too. If three positions
   in a row agree with each other but not with the last one, the object was moved without positions (ferry, trailer):
   the track gets a gap, and the way in between is not counted. Movements smaller than `Min. distance` are jitter.
4. **Trip detection**:
    - A trip starts when the speed stays above the start speed for the start time, or when the object is more than
      the start distance away from its parking position (this also works with rare phone positions).
    - For cars with an ignition state the trip runs from ignition on to ignition off (2 minutes grace, so start-stop or
      refuelling does not split the trip). A traffic jam with the engine on is no end.
    - Standing within the stop radius for at least `Min. stop duration` is a stop. The GPS jitter while standing is
      removed from the distance.
    - Standing or no positions for `Trip end after` ends the trip. The end is the time of the arrival, not the time
      of the decision.
    - `control.manualTrip` starts a trip by hand and holds it until it is switched off. `control.endTrip` ends the
      running trip now.
    - Trips below 100 m (moved the car in the driveway) are discarded, unless started by hand.
5. **Time stamps**: if the source has a time of the fix (serial-gps, Teltonika, generic), it is used instead of the
   time stamp of the state, so buffered data is placed correctly.
6. **Commands are no values**: a value in a state of another adapter counts only when that adapter has confirmed it
   (`ack` = true) or wrote it itself; written by others with `ack` = false it is a command and is ignored. In `0_userdata.*` and `javascript.*`
   nobody confirms, so every value counts there; an alias follows the state it reads from. This applies to the states
   of the sources, of the measured consumption and of the anchor watch.

Defaults per type (empty fields in the settings use them):

| Setting              | Car      | Boat     | Person    |
|----------------------|----------|----------|-----------|
| Distance unit        | km       | nm       | km        |
| Start speed          | 8 km/h   | 1.5 kn   | 3 km/h    |
| Start time           | 20 s     | 60 s     | 60 s      |
| Start distance       | 200 m    | 200 m    | 250 m     |
| Stop radius          | 50 m     | 100 m    | 75 m      |
| Min. stop duration   | 120 s    | 300 s    | 300 s     |
| Trip end after       | 5 min    | 30 min   | 10 min    |
| Min. distance        | 15 m     | 10 m     | 20 m      |
| Max. inaccuracy      | 50 m     | 50 m     | 100 m     |
| Max. plausible speed | 300 km/h | 60 kn    | 1000 km/h |

The stop radius of a boat is larger, so that swinging at anchor does not start a trip.

## Consumption

Estimated from a constant:

- **Per 100 distance units**: e.g. 6.5 l/100 km or 18 kWh/100 km.
- **Per engine hour**: e.g. 2.5 l/h for a boat. The engine time comes from the ignition/engine state (NMEA: RPM > 0),
  without it the moving time is used.

Measured from a state of the vehicle:

- **Counter**: a total that only grows, e.g. the fuel used of the engine or an energy meter. The trip gets the
  difference. A counter that was reset continues from the new value.
- **Level**: the tank level or the battery SoC, in % (with the capacity) or in liters/kWh. Small rises (recuperation,
  sloshing fuel) are subtracted again, a rise of 5 % of the capacity or more is a refuelling or charging and is
  skipped.
- **Flow**: fuel flow in l/h (e.g. `nmea.0.engineParametersDynamic.fuelRate`) or power in kW, integrated over the
  trip. Without values for more than 5 minutes only 5 minutes count.

The state should be updated while driving. Values that come only after the trip has ended (some cloud adapters of
car makers) count for the next trip.

The price is fixed or comes from a state (e.g. `tankerkoenig`, `tibber`). CO₂ is calculated with 2.37 kg/l (petrol),
0.38 kg/kWh or the value from the settings.

## States

For every object `trips.0.<name>`:

| State                             | Description                                                    |
|-----------------------------------|----------------------------------------------------------------|
| `live.active`                     | a trip is running                                              |
| `live.start`, `live.duration`     | start and duration of the running trip                         |
| `live.distance`                   | distance of the running trip                                   |
| `live.speed`, `.avgSpeed`, `.maxSpeed` | current, average (over the moving time) and max. speed    |
| `live.latitude`, `.longitude`, `.position` | last position (`position` is `lat;lon`)               |
| `live.place`                      | name of the place the object is in                             |
| `live.distanceHome`               | distance to the home place                                     |
| `live.source`, `live.ignition`    | used source, ignition/engine                                   |
| `live.consumption`                | consumption of the running trip (estimated or measured)        |
| `lastTrip.*`                      | start, end, from, to, distance, duration, moving time, speeds, stops, elevation gain, consumption, cost, CO₂ |
| `lastTrip.summary`                | text like `Car: Home → Office, 42.1 km, 0:51 h, 3.1 l, 5.80 €` |
| `lastTrip.json`                   | the whole summary as JSON                                      |
| `lastTrip.gpx`                    | path of the GPX file, e.g. `/trips.0/Car/tracks/2026/20261123-081500.gpx` (served by the web adapter) |
| `stats.today/week/month/year/total.*` | distance, trips, duration (h), moving time (h), engine hours, longest trip, max. speed, consumption, cost, CO₂ |
| `control.manualTrip`              | start (`true`) and end (`false`) a trip by hand                |
| `control.endTrip`                 | end the running trip now                                       |
| `lastTrip.sailDistance`, `.sailShare`, `stats.*.sailDistance`, `.sailShare` | boats: distance and share under sail |
| `watch.*`                         | anchor/position watch, see below                               |
| `control.category`, `.purpose`, `.partner`, `.driver` | logbook: for the running or the next trip, see below |
| `lastTrip.category`, `.purpose`, `.partner`, `.driver` | logbook: writable, changes the last trip (recorded) |
| `logbook.csv`, `logbook.changes`  | paths of the logbook of this year and its changes as CSV        |
| `journal.last`, `journal.lastText` | journal: the last entry as JSON and as one line of text, see below |
| `journal.entry`                   | journal: write a text to make an entry by hand with this comment |
| `journal.comment`                 | journal: the comment of the last entry, writable                |

A trip belongs to the period in which it started. Weeks start on Monday.

## Boats: sailing and motoring

With an engine state in the source (NMEA: the engine RPM is used automatically, or any state that is > 0 or `true`
while the engine runs), the distance with the engine on is counted. The rest was sailed:
`lastTrip.sailDistance` and `lastTrip.sailShare` (%), and per period `stats.*.sailDistance` and `stats.*.sailShare`.
Trips without a known engine state are not part of the share.

## Anchor watch and position watch

`watch.active = true` takes the last position as the center of a circle with the radius `watch.radius`
(default: boat 50 m, car 100 m). The alarm `watch.alarm` comes when three positions in a row are outside of the
circle, so one GPS outlier gives no alarm. The button `watch.acknowledge` acknowledges it; if the object stays
outside, the alarm comes again. The alarm is also over by itself when the positions stay inside the circle again for
a minute - a boat swinging around the edge of the circle does not switch it on and off; leaving the circle again
gives a new alarm. `watch.signalLost` is set when no position came for the configured minutes (default: boat 1,
car 30, person 60); after half of that time `watch.signalWarning` warns first. A source that reports more rarely, e.g.
only after a movement and else once a minute, gets more time: the warning after two of its usual intervals, the alarm
after three.

Warnings before the alarm, each sent and spoken once, with its end (as a change):

- **Pre-warning** (`watch.warning`): three positions in a row closer to the edge of the circle than *Pre-warning
  before the edge* (default: boat 10 m, else off). `watch.warningRadius` is the distance from the center where it
  starts; it keeps at least half of the radius, so in a small circle the boat is not in it at every swing. A fixed
  distance, not a share of the radius: with a share a tight circle warns all the time. Over when the positions stay
  inside its line for a minute.
- **Moving** (`watch.drift`): faster than *Warning when moving faster than* for 30 s (default: boat 1.2 kn, else off),
  an anchor that drags. The speed of the source (SOG), else the one from the positions over at least 20 s, as the
  jitter of the GPS is no speed. Below 1.2 kn a boat that lies still on a calm night may warn from the GPS noise, and
  a boat that sheers at anchor is fast only for moments. Not in the first 2 minutes of the watch: the boat backs down
  to dig the anchor in. Moving while in the pre-warning is the alarm already, before the edge. Acknowledging the alarm
  counts the 30 s again.

- `watch.latitude`/`.longitude` can be corrected by hand, e.g. to the real position of the anchor ahead of the boat.
- `watch.distance` is the current distance from the center, `watch.maxDistance` the swing circle: the farthest
  position, without single outliers.
- While the watch is armed its track is recorded: a position every 2 m (standing still: every 5 minutes), up to
  5000 positions - a longer watch thins out its older part, so it stays covered from its start. Stored in
  `<object>/watchTrack.json`, so it survives a restart, and read by the anchor widget with the message
  `getWatchTrack` (`{ object }` → `{ since, points: [[lat, lon, ts], ...], active }`). A new watch starts a new
  track; positions in a privacy zone are not recorded.
- **Boats** without a chain counter never end the watch by themselves, also not when the engine runs (charging at
  anchor). Switch it off by hand.
- **Cars**: the ignition ends the watch. A car that is moved without the ignition (towed away) gives the alarm.
- `Start the watch at the end of each trip` switches it on automatically at the place where the trip ended - boats
  with a chain counter: only when the chain lies on the bottom, see below.
- **Boats with a chain counter**: with a state of the chain out (meters) and the depth, the watch sets its radius
  itself. The chain, stretched from the bow roller to the anchor, reaches `√(chain² − (depth + bow height)²)`. The
  boat lies head to the anchor, so the GPS antenna swings the distance from the bow roller to the antenna further
  out; the margin covers the GPS jitter. The center is the anchor: the position where the chain reached the bottom
  (more chain out than depth + bow height). The depth is the smallest one since then, so a falling tide enlarges the
  circle. Paying out or taking in chain changes the radius of the running watch.
    - Settings of the object: height of the bow roller above the water (default 1.5 m), bow roller to GPS antenna
      (default 7.5 m), margin (default 5 m), and the states of the chain, the depth and the heading.
    - The anchor falls at the bow, not at the antenna: with a heading not older than 1 minute the recorded
      position is moved forward to the bow. Radius = reach + bow to antenna + margin.
      Example: 30 m chain, 7.2 m depth, 1.5 m bow roller, 7.5 m to the antenna: 28.7 + 7.5 + 5 = 42 m.
    - Without a heading the anchor position is the one of the antenna; the anchor may lie up to the bow distance
      away, so the radius gets it once more: reach + 2 × bow to antenna + margin.
    - Empty fields with a nmea source: the chain counter set in the nmea instance (`Chain length`), its depth
      (`waterDepth.waterDepthTrue`) and its heading (`vesselHeading.headingTrue`, else `vesselHeading.heading`).
    - If the chain was out already when the adapter started, the anchor position is not known: the center is the
      boat and the radius twice the reach of the chain plus the bow distance. Write the anchor position to
      `watch.latitude`/`.longitude` and the radius becomes the one around the anchor.
    - A radius written to `watch.radius` by hand stays until the chain or the depth changes.
    - With `Start the watch at the end of each trip` the watch starts only when the anchor lies on the bottom: more
      chain out than depth + bow height (without a depth state: when it leaves the bow roller). The trip ends there -
      not only after 30 minutes standing, which a boat swinging on a long chain may never reach. The end of a trip
      alone starts no watch: a boat in the harbour with the chain in gets none.
    - Taking the chain in until the anchor hangs free (1 m less than depth + bow height) ends the watch, also one
      started by hand; anchor up (chain below 1 m) as well. The 1 m between the two thresholds is the hysteresis: a
      chain just at the depth does not switch the watch on and off. The next time the chain reaches the bottom the
      watch starts again around the new place (the anchor did not hold and is set again) - also without `Start the
      watch at the end of each trip`, if the anchor goes down again within 30 minutes. Each start and end goes to the
      messenger.
    - A chain counter that falls by more than 5 m at once (reset, restarted script) does not end the watch: the log
      warns, switch it off by hand. A dragging anchor that reaches deeper water does not count as lifted.
    - States for widgets: `anchor.chain`, `anchor.depth`, `anchor.heading`, `anchor.latitude`/`.longitude` (where
      the anchor lies, empty if not known), `anchor.reach` and `anchor.gpsToBow`.
    - The diagnostics tab shows the chain, the depth, the anchor position and where the radius comes from.
- The alarms and every change of the watch go to the messenger of the notifications (can be switched off per
  object): on and off (by hand, at the end of a trip, by the anchor, by the ignition), a new radius (once it stayed
  for 30 s - the chain goes out meter by meter), the alarm, its acknowledgement, its end (back inside), positions
  lost and back, a chain counter that fell at once.
- The watch can speak, see [Speech output](#speech-output).

## Logbook

With `Keep a logbook` each trip gets a category (`private`, `business`, `commute`), a purpose, a business partner and
a driver:

- Before or during the trip: `control.category`, `control.purpose`, `control.partner`, `control.driver`. Purpose and
  partner belong to one trip and are cleared after it, the category goes back to the default of the object, the
  driver stays.
- After the trip: write `lastTrip.category`, `.purpose`, `.partner` or `.driver`, or send `updateTrip` for any trip.
- **Every change after the trip is recorded** with time, old and new value and who changed it
  (`changes-<year>.json`); the trip counts its changes. Nothing is deleted.
- The odometer comes from a state (e.g. of the car adapter) at the start and the end of the trip. Without it, the
  odometer of the first trip can be entered and is continued with the GPS distances.
- After each trip and each change, `<name>/logbook-<year>.csv` and `<name>/logbook-<year>-changes.csv` are written
  (`;` separated, UTF-8 with BOM for Excel, texts in the system language).

Whether this logbook is accepted by a tax office depends on the country. In Germany, a logbook must be kept promptly
and changes must be visible: the change log provides that, the prompt entry is up to you.

## Journal

With `Keep a journal` (settings of the object) the adapter writes a journal, for a boat what a skipper writes into
the deck log. Each entry holds the time, the event, the position, the place, the speed and course, the distance and
the time of the trip so far, the engine (on/off), the odometer, the chain out and the values of the states chosen
for the object, e.g. air pressure, weather, wind, gusts, wind direction, waves, air and water temperature, depth,
engine temperature, engine hours, RPM and battery.

Entries are made:

- at the departure and the arrival of each trip (the arrival with the distance and the duration),
- every hour underway (setting `Entry underway every`, counted from the last entry),
- when the engine starts and stops (from the ignition/engine of the source),
- boats: 2 minutes after the anchor holds, with the chain out (a change of the chain starts the 2 minutes again),
  and when it is up,
- by hand: the button "New entry" on the page **Journal**, the state `journal.entry` or the message
  `addJournalEntry`.

Every entry can get a comment (the page, `journal.comment` for the last one, the message `updateJournalEntry`). A
changed or removed comment keeps the earlier one in the entry. The automatic entries of a trip that turns out too
short to count are removed again, those with a comment stay.

The values come from the table **Journal** of the settings: object, name, state, unit, decimals and the max. age in
minutes (an older value is left out, empty: any age). A duration as text of a value with the unit `h`, like the
engine hours of nmea (`3908:18:00`), is written as hours (3908.3). The button **Fill in the values** looks up the states of the
installed adapters for each object with a journal, by its type: for boats nmea first, then witmotion,
open-meteo-weather, openweathermap and daswetter; for cars and persons the weather and the temperature. Values that
are in the table already stay as they are.

The entries are kept for 10 years in `<name>/journal-<year>.json`; the positions of the entries are deleted with the
tracks after the time set for the tracks. The page **Journal** shows them by day and exports a year as CSV
(`;` separated, UTF-8 with BOM for Excel, one column per value).

## Files

The trips are stored in the file storage of the instance, not in states:

- `trips.0/<name>/trips-<year>.json` - the summaries of the trips of a year
- `trips.0/<name>/tracks/<year>/<id>.geojson` and `.gpx` - the track, simplified to 2 m
- `trips.0/<name>/current.json` - the running trip, so it survives a restart of the adapter
- `trips.0/<name>/changes-<year>.json` - the changes of the logbook
- `trips.0/<name>/logbook-<year>.csv` and `logbook-<year>-changes.csv` - the logbook as CSV
- `trips.0/<name>/journal-<year>.json` - the entries of the journal

## Messages

```js
// list of trips, newest first
sendTo('trips.0', 'getTrips', { object: 'Car', from: Date.now() - 7 * 24 * 3600000, limit: 20 }, list => console.log(list));
// the track of one trip as GeoJSON or GPX
sendTo('trips.0', 'getTrack', { object: 'Car', id: '20261123-081500', format: 'gpx' }, res => console.log(res.result));
// the running trip so far, without the privacy zones
sendTo('trips.0', 'getTrack', { object: 'Car', id: 'current', format: 'geojson' }, res => console.log(res.result));
// end the running trip
sendTo('trips.0', 'endTrip', { object: 'Car' });
// the objects with their state prefix and units (for widgets)
sendTo('trips.0', 'getObjects', {}, list => console.log(list));
// what is read from where and what the adapter made of it (all objects or one)
sendTo('trips.0', 'getDiagnostics', { object: 'Car' }, diag => console.log(diag));

// logbook: change a trip (recorded in the change log)
sendTo('trips.0', 'updateTrip', { object: 'Car', id: '20261123-081500', category: 'business', purpose: 'Customer visit', partner: 'ACME' }, res => console.log(res));
// logbook of a year as CSV, or its changes
sendTo('trips.0', 'exportLogbook', { object: 'Car', year: 2026 }, res => console.log(res.result));
sendTo('trips.0', 'exportLogbook', { object: 'Car', year: 2026, changes: true }, res => console.log(res.result));
// the changes as JSON
sendTo('trips.0', 'getChanges', { object: 'Car', year: 2026 }, changes => console.log(changes));

// journal: the entries of a year (or from/to), newest first
sendTo('trips.0', 'getJournal', { object: 'Boat', year: 2026 }, entries => console.log(entries));
// journal: an entry by hand, with a comment
sendTo('trips.0', 'addJournalEntry', { object: 'Boat', comment: 'Reefed, wind 6' }, res => console.log(res.result));
// journal: change the comment of an entry (the earlier one stays in the entry)
sendTo('trips.0', 'updateJournalEntry', { object: 'Boat', id: '20261123-081500', comment: 'Sandy ground' }, res => console.log(res.result));
// journal of a year as CSV
sendTo('trips.0', 'exportJournal', { object: 'Boat', year: 2026 }, res => console.log(res.result));

// the foreign states of the settings (admin asks it for its object browser)
sendTo('trips.0', 'getStateUsages', { lang: 'en', ids: ['nmea.0.waterDepth.waterDepthTrue'] }, res => console.log(res.usages));
```

admin asks every instance with the message `getStateUsages` which states it uses and shows it in the object browser
(tab "Usage") and before an object is deleted. trips names the states of its settings the way it resolves them when it
starts: the states of each source after its preset (e.g. `nmea.0.gnssPositionData.position` for an nmea source), the
states of the consumption, the price and the odometer, the chain counter, the depth and the heading of the anchor
watch (also those taken from the nmea source) and the states of the speech output. The states of an object or a
source that is switched off are marked as not active.

The summaries (`getTrips`, `lastTrip.json`, the files) are always in meters, seconds and m/s, the states (`live.*`,
`lastTrip.*`, `stats.*`) in the units of the object (km, nm or mi; km/h, kn or mph).

## Admin tab

The adapter adds the tab **Trips** to admin (from admin 8.3.11):

- **Trips**: the list of the trips with a map of the selected one, the running trip on top, live.
- **Journal**: the entries of the journal by day, newest first, with their values; a new entry with a comment, the
  comments of the entries and the export of a year as CSV.
- **Diagnostics**: per object which states each source reads, their values and ages, which source is used now and
  what happened to the positions (used, from a source with a worse priority, too inaccurate, outliers, ...), where
  the ignition/engine comes from, the state of the detection and of the running trip, the watch, the consumption and
  the settings in use. The first place to look when a trip is not detected.

## Widgets

The adapter brings web components for hosts that load the widgets of adapters (`common.webComponents`). React
comes from the host, Leaflet is included.

- **Trip map** (`<iob-trips-map>`): the running trip with the current position, live, or the last trip. With
  distance, duration and average speed, the stops and a dark theme.
- **Trip list** (`<iob-trips-list>`): the last trips with distance, duration, consumption and cost. A click opens the
  trip on a map; the host can take over the click with the event `trips-list-click`.
- **Anchor watch** (`<iob-trips-anchor>`): the watch of a boat (or any object) on a map: the alarm circle, the anchor
  (or the watched position), the swing circle so far, the boat as an arrow in its heading and its track since the
  watch started. Above the map the distance, the radius, the max. distance, the chain out, the depth, the heading
  and the bearing from the anchor to the boat; red and blinking on alarm. Buttons to arm and end the watch and to
  acknowledge the alarm (setting `showButtons`). Without a measured heading the boat points to the anchor; a heading
  whose adapter is disconnected (`nmea.0.info.connection` false) or that sent nothing for 5 minutes counts as none
  (`anchor.heading` is empty), its last value stays in the state of that adapter.
- **Overview** (`<iob-trips-overview>`): for each object (or the one of the settings) the trip map with the running or
  the last trip, and beside it the anchor watch while it is armed or its alarm is on; without a watch the map takes
  the whole width, narrow the watch is below the map.
- **Journal** (`<iob-trips-journal>`): the journal of an object, see [Journal](#journal).
- **Overview**, **trip browser**, **journal** and **diagnostics** (`<iob-trips-overview>`, `<iob-trips-browser>`,
  `<iob-trips-journal>`, `<iob-trips-diagnostics>`): the pages of the admin tab, usable in vis as well.

A small trip map or anchor watch - a tile in devices, a widget in vis - opens large in a dialog of the host on a
click on the map (not after dragging it); setting `openLarge`.

All have the settings instance, object and the tile server (default: OpenStreetMap). The sources are in
`src-webcomponents`, built with `npm run build:wc` into `admin/webcomponents`.

## Places and privacy

Places have a name, a position and a radius. A trip that starts or ends in a place gets its name
(`Home → Office`). Positions inside a place marked as **privacy zone** are never stored in a track, their
coordinates are not stored in the summary, and they are never sent to the geocoder. The live states
(`live.position`, `live.latitude`, `live.longitude`) always show the current position, also inside a privacy zone:
do not log them with a history adapter if that matters.

**Reverse geocoding** (off by default) asks OpenStreetMap Nominatim for the address of the start and the destination
outside the places. This sends these positions to openstreetmap.org. The answers are cached.
Names come in the language of the system, else in English (`Accept-Language: de,en`); a name that only exists in
Greek is written in Latin letters (`Νυδρί` → `Nydri`), unless the system language is Greek. Trips named in Greek
before are renamed once at the start.

With `Delete tracks after` the tracks and all coordinates of older trips are deleted; distances, durations and costs
stay for the statistics.

## Notifications

Select an instance of `telegram`, `pushover`, `email`, `whatsapp-cmb` or `signal-cmb` and enable
`Send a summary after each trip` on the object. The text is the one of `lastTrip.summary`. The alarms and the
changes of the watch go to the same messenger.

### Speech output

The texts of the watch can be spoken: enter the state of a text-to-speech adapter in `State for the speech output`,
e.g. `sayit.0.tts.text` or `alexa2.0.Echo-Devices.<serial>.Commands.speak` (several separated by commas). Per object,
`Speech output of the watch` selects what is spoken:

- `Alarms only` (default): the alarm, its end and the lost positions
- `Alarms and changes`: also everything that goes to the messenger
- `Off`

The alarm is spoken again every `Repeat the alarm every` seconds (default 60, 10 to 3600, 0 = once) with the current
distance, as long as it is on: until it is acknowledged (`watch.acknowledge`, e.g. with the button of the anchor
widget), the watch ends or the boat is back inside the circle for a minute - also after a restart of the adapter. With
`Volume of the alarms` the alarm and the lost positions are written as `volume;text`, which sayit and alexa2
understand; the end of the alarm is spoken with the volume of the device.

## Todo

- Widgets: calendar heatmap, statistics tiles; editing the logbook in the trip list
- Boats: polar diagram
- Fuel log: refuellings from the level jumps, real consumption between two refuellings
- Admin tab: merge, split and rename trips

<!--
	Placeholder for the next version (at the beginning of the line):
	### **WORK IN PROGRESS**
-->
## Changelog
### **WORK IN PROGRESS**
* (@GermanBluefox) watch: a pre-warning near the edge of the circle, a warning when the object moves for 30 s (in the pre-warning the alarm), a warning after half of the time without positions; boats warn of no positions after 30 s and give the alarm after 1 min, a source that reports more rarely gets more time
* (@GermanBluefox) journal: entries at the departure, the arrival, every hour underway, when the engine starts and stops and at the anchor, with the position, the place, the chain and the values of chosen states (presets for boats, cars and persons); comments, entries by hand, the page "Journal" in the tab and as widget, export as CSV
* (@GermanBluefox) sources, measured consumption and anchor watch: a value that a script or the user writes to a state of another adapter with `ack` = false is a command and is ignored until that adapter confirms it; in `0_userdata.*` and `javascript.*` every value counts, an alias follows the state it reads from
* (@GermanBluefox) the log is always in English; the messages and the speech output stay in the language of the system
* (@GermanBluefox) speech output: `Repeat the alarm every` is limited to 10 to 3600 s; a number too large for a timer made the alarm fail

### 0.0.9 (2026-12-13)
* (@GermanBluefox) admin shows which states the instance uses (message `getStateUsages`): the states of the sources (after their presets), of the consumption, the price and the odometer, of the anchor watch and of the speech output

### 0.0.8 (2026-12-13)
* (@GermanBluefox) anchor widget: without a watch only an anchor that is down is shown, not the center of the last watch
* (@GermanBluefox) a depth of more than 11 km is "not available" of the sensor (NMEA 2000: 0xFFFFFFFF × 0.01 m), not a depth

### 0.0.7 (2026-12-12)
* (@GermanBluefox) the alarm of the watch is acknowledged with the button `watch.acknowledge`; `watch.alarm` is read-only
* (@GermanBluefox) fixed the object structure: channel `anchor` for boats, role `value.speed` for the max. speeds, role `level` for the writable `watch.latitude`/`.longitude`

### 0.0.6 (2026-12-02)
* (@GermanBluefox) the timers of the adapter are stopped with it; the integration test runs with @iobroker/testing
* (@GermanBluefox) published to npm by GitHub Actions (trusted publishing)

### 0.0.5 (2026-12-02)
* (@GermanBluefox) first version on npm; the integration tests run again (js-controller 8)

Older changes: [CHANGELOG_OLD.md](CHANGELOG_OLD.md)

## License

The MIT License (MIT)

Copyright (c) 2026 bluefox <dogafox@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
