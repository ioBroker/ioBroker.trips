# Older changes
## 0.0.5 (2026-12-02)
* (@GermanBluefox) first version on npm; the integration tests run again (js-controller 8)

## 0.0.4 (2026-12-02)
* (@GermanBluefox) watch: the alarm is over by itself when the positions stay inside the circle for a minute (message, spoken); the spoken alarm repeats until it is acknowledged, the watch ends or it is over

## 0.0.3 (2026-12-02)
* (@GermanBluefox) watch: every change to the messenger - on and off also by hand, at the end of a trip and by the ignition, a new radius, the acknowledged alarm, a chain counter that fell at once
* (@GermanBluefox) watch: speech output (e.g. sayit, alexa2) - alarms only or also the changes, per object; the alarm repeats until it is acknowledged, with its own volume

## 0.0.2 (2026-12-02)
* (@GermanBluefox) initial release
* (@GermanBluefox) measured consumption (counter, level/SoC, flow), share under sail for boats, anchor/position watch, logbook with change log and CSV export
* (@GermanBluefox) widgets: trip map and trip list
* (@GermanBluefox) admin tab with the trips on a map and a diagnosis of the sources; serial-gps: the fix quality confirms the position of a standing receiver
* (@GermanBluefox) anchor watch: radius from the chain counter and the depth, the center at the anchor; height of the bow roller and distance from the bow to the GPS antenna, the anchor moved to the bow with the heading
* (@GermanBluefox) widget "Anchor watch" (`iob-trips-anchor`): circle, anchor, boat in its heading, distance, chain, depth and bearing, buttons to arm the watch and to acknowledge the alarm
* (@GermanBluefox) track of the anchor watch: recorded by the adapter, shown in the anchor widget
* (@GermanBluefox) anchor watch with a chain counter: starts only with more chain out than depth + bow height, also at the end of a trip, and ends when the chain is taken in again (1 m hysteresis), also a watch around the boat
* (@GermanBluefox) maps without the "Leaflet" prefix in the attribution
* (@GermanBluefox) logbook: place names in the language of the system or in English, Greek in Latin letters
* (@GermanBluefox) trip map and anchor watch: a click on a small map opens it large in a dialog
* (@GermanBluefox) anchor watch: no heading while nmea is disconnected or silent - the boat then points to the anchor
* (@GermanBluefox) dark theme: the map is dimmed with its own colors instead of inverted
* (@GermanBluefox) admin tab "Overview" and widget `iob-trips-overview`: the running or last trip of each object, and beside it the watch while it is armed
* (@GermanBluefox) anchor watch starts when the anchor lies on the bottom and ends the trip there, ends with anchor up, pauses while an anchor that did not hold is set again
