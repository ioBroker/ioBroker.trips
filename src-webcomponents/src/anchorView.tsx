/**
 * The map of the anchor watch - in `<iob-trips-anchor>`.
 *
 * The alarm circle around the watched position (the anchor, when the chain counter tells where it is), the farthest
 * position so far as a dashed circle, the anchor, the boat as an arrow in its heading, the line from the anchor to
 * the boat and the positions of the boat since the element was opened. Like the trip map, Leaflet draws into a
 * container React does not touch, and the colors come from the theme through CSS classes.
 *
 * The map fits itself to the circle and the boat when the center or the radius changes, as long as the user has not
 * moved or zoomed it; the button below the zoom fits it on demand.
 */
import { useEffect, useRef, type JSX } from 'react';
import {
    circle,
    Control,
    divIcon,
    DomEvent,
    DomUtil,
    latLngBounds,
    map as createMap,
    marker,
    polyline,
    tileLayer,
    type Circle,
    type Map as LeafletMap,
    type Marker,
    type Polyline,
    type TileLayer,
} from 'leaflet';

import type { LatLon } from './trips';

/** What the anchor map shows */
export interface AnchorMapContent {
    /** A click on the map, not on its buttons, and not the end of a drag */
    onClick?: () => void;
    /** The watched position: the anchor, or where the boat was when the watch started */
    center: LatLon | null;
    /** The center is the anchor (the chain counter knows where it lies) */
    centerIsAnchor: boolean;
    /** Alarm radius in m */
    radius: number | null;
    /** The farthest position so far in m */
    maxDistance: number | null;
    /** The position of the GPS antenna */
    boat: LatLon | null;
    /** Degrees; null: unknown */
    heading: number | null;
    /** The heading is not measured but the direction to the anchor */
    headingEstimated: boolean;
    /** Positions since the element was opened */
    trail: LatLon[];
    active: boolean;
    alarm: boolean;
    tileUrl: string;
    attribution: string;
    /** A new value fits the map again, even if the user moved it */
    fitKey: string;
    fitLabel: string;
    /** Room the box above the map and the buttons below need, in px */
    padTop: number;
    padBottom: number;
    anchorLabel: string;
    boatLabel: string;
}

const FIT_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V5a2 2 0 0 1 2-2h4v2H5v4zm16-6a2 2 0 0 1 2 2v4h-2V5h-4V3zM3 15h2v4h4v2H5a2 2 0 0 1-2-2zm16 4v-4h2v4a2 2 0 0 1-2 2h-4v-2zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6"/></svg>';

/** An anchor */
const ANCHOR_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a3 3 0 0 0-1 5.83V10H8v2h3v7.93A7 7 0 0 1 5.07 14H7l-3-4-3 4h2.05A9 9 0 0 0 12 22a9 9 0 0 0 8.95-8H23l-3-4-3 4h1.93A7 7 0 0 1 13 19.93V12h3v-2h-3V7.83A3 3 0 0 0 12 2m0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2"/></svg>';

/** The boat seen from above, bow up */
const BOAT_SVG =
    '<svg viewBox="0 0 24 36" aria-hidden="true"><path d="M12 1C7 7 5 13 5 20v12c0 1.7 1.3 3 3 3h8c1.7 0 3-1.3 3-3V20c0-7-2-13-7-19"/></svg>';

const RAD = Math.PI / 180;
const EARTH_RADIUS = 6371008.8;

/** Initial course from a to b in degrees */
export function bearing(a: LatLon, b: LatLon): number {
    const φ1 = a[0] * RAD;
    const φ2 = b[0] * RAD;
    const Δλ = (b[1] - a[1]) * RAD;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Distance in m (haversine) */
export function distance(a: LatLon, b: LatLon): number {
    const dLat = (b[0] - a[0]) * RAD;
    const dLon = (b[1] - a[1]) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A new class of a path Leaflet has drawn: `setStyle` does not change `className` */
function setClass(layer: Circle, cls: string): void {
    const path = (layer as unknown as { _path?: SVGElement })._path;
    if (path) {
        path.setAttribute('class', cls);
    }
    layer.options.className = cls;
}

/** The map and what it draws; React only gives it the container */
class AnchorMap {
    readonly #map: LeafletMap;

    readonly #container: HTMLElement;

    readonly #observer: ResizeObserver;

    readonly #fitButton: HTMLAnchorElement;

    #tiles: TileLayer | null = null;

    #tilesKey = '';

    #circle: Circle | null = null;

    #maxCircle: Circle | null = null;

    #anchor: Marker | null = null;

    #boat: Marker | null = null;

    #boatKey = '';

    #line: Polyline | null = null;

    #trail: Polyline | null = null;

    #content: AnchorMapContent | null = null;

    #fitKey: string | null = null;

    #userMoved = false;

    #pendingFit = false;

    #programmatic = false;

    constructor(container: HTMLElement) {
        this.#container = container;
        this.#map = createMap(container, { zoomControl: true, attributionControl: true });
        // no "Leaflet" link and flag before the attribution of the tiles, which stays (the license of OpenStreetMap)
        this.#map.attributionControl.setPrefix(false);
        this.#programmatic = true;
        this.#map.setView([48, 10], 4, { animate: false });
        this.#programmatic = false;

        const fit = new Control({ position: 'topleft' });
        const bar = DomUtil.create('div', 'leaflet-bar leaflet-control');
        this.#fitButton = DomUtil.create('a', 'trip-fit', bar);
        this.#fitButton.href = '#';
        this.#fitButton.setAttribute('role', 'button');
        this.#fitButton.innerHTML = FIT_ICON;
        DomEvent.disableClickPropagation(bar);
        DomEvent.on(this.#fitButton, 'click', e => {
            DomEvent.preventDefault(e);
            this.#userMoved = false;
            this.#fit();
        });
        fit.onAdd = (): HTMLElement => bar;
        fit.addTo(this.#map);

        this.#map.on('click', () => this.#content?.onClick?.());

        this.#map.on('movestart zoomstart', () => {
            if (!this.#programmatic) {
                this.#userMoved = true;
            }
        });

        this.#observer = new ResizeObserver(() => {
            if (!this.#container.isConnected) {
                return;
            }
            this.#programmatic = true;
            try {
                this.#map.invalidateSize({ pan: false });
            } finally {
                this.#programmatic = false;
            }
            if (this.#pendingFit || !this.#userMoved) {
                this.#fit();
            }
        });
        this.#observer.observe(container);
    }

    destroy(): void {
        this.#observer.disconnect();
        this.#map.remove();
    }

    update(content: AnchorMapContent): void {
        this.#content = content;
        this.#fitButton.title = content.fitLabel;
        this.#fitButton.setAttribute('aria-label', content.fitLabel);

        const tilesKey = `${content.tileUrl}\n${content.attribution}`;
        if (tilesKey !== this.#tilesKey) {
            this.#tilesKey = tilesKey;
            this.#tiles?.remove();
            this.#tiles = tileLayer(content.tileUrl, {
                attribution: content.attribution,
                maxZoom: 21,
                maxNativeZoom: 19,
                subdomains: 'abc',
            }).addTo(this.#map);
        }

        this.#drawCircles(content);
        this.#drawAnchor(content);
        this.#drawBoat(content);

        if (content.fitKey !== this.#fitKey) {
            this.#fitKey = content.fitKey;
            this.#userMoved = false;
            this.#fit();
        } else if (!this.#userMoved && content.boat && !this.#inView(content.boat)) {
            // the boat left the view the map was fitted to
            this.#fit();
        }
    }

    #drawCircles(content: AnchorMapContent): void {
        const { center, radius, maxDistance } = content;
        if (center && radius) {
            const cls = `anchor-circle${content.alarm ? ' alarm' : ''}${content.active ? '' : ' inactive'}`;
            if (!this.#circle) {
                this.#circle = circle(center, { radius, className: cls, weight: 2, interactive: false }).addTo(
                    this.#map,
                );
            } else {
                this.#circle.setLatLng(center);
                this.#circle.setRadius(radius);
                setClass(this.#circle, cls);
            }
        } else {
            this.#circle?.remove();
            this.#circle = null;
        }
        if (center && maxDistance && content.active) {
            if (!this.#maxCircle) {
                this.#maxCircle = circle(center, {
                    radius: maxDistance,
                    className: 'anchor-swing',
                    weight: 1.5,
                    dashArray: '4 6',
                    fill: false,
                    interactive: false,
                }).addTo(this.#map);
            } else {
                this.#maxCircle.setLatLng(center);
                this.#maxCircle.setRadius(maxDistance);
            }
        } else {
            this.#maxCircle?.remove();
            this.#maxCircle = null;
        }
    }

    #drawAnchor(content: AnchorMapContent): void {
        const { center } = content;
        if (!center) {
            this.#anchor?.remove();
            this.#anchor = null;
            return;
        }
        const icon = divIcon({
            className: `anchor-mark${content.centerIsAnchor ? '' : ' center'}`,
            html: content.centerIsAnchor ? ANCHOR_SVG : '<span class="center-dot"></span>',
            iconSize: [26, 26],
            iconAnchor: [13, 13],
        });
        if (!this.#anchor) {
            this.#anchor = marker(center, { icon, keyboard: false, zIndexOffset: 500 }).addTo(this.#map);
        } else {
            this.#anchor.setLatLng(center);
            this.#anchor.setIcon(icon);
        }
        this.#anchor.unbindTooltip().bindTooltip(content.anchorLabel, { direction: 'top', offset: [0, -12] });
    }

    #drawBoat(content: AnchorMapContent): void {
        const { boat, center, trail } = content;
        if (trail.length > 1) {
            if (!this.#trail) {
                this.#trail = polyline(trail, { className: 'anchor-trail', weight: 1.5, interactive: false }).addTo(
                    this.#map,
                );
            } else {
                this.#trail.setLatLngs(trail);
            }
        } else {
            this.#trail?.remove();
            this.#trail = null;
        }
        if (boat && center) {
            if (!this.#line) {
                this.#line = polyline([center, boat], {
                    className: 'anchor-line',
                    weight: 1.5,
                    dashArray: '2 5',
                    interactive: false,
                }).addTo(this.#map);
            } else {
                this.#line.setLatLngs([center, boat]);
            }
        } else {
            this.#line?.remove();
            this.#line = null;
        }
        if (!boat) {
            this.#boat?.remove();
            this.#boat = null;
            this.#boatKey = '';
            return;
        }
        const heading = content.heading;
        const key = `${heading === null ? '' : Math.round(heading)}|${content.headingEstimated}|${content.alarm}`;
        if (key !== this.#boatKey) {
            this.#boatKey = key;
            const html =
                heading === null
                    ? '<span class="boat-dot"></span>'
                    : `<span class="boat-arrow" style="transform: rotate(${Math.round(heading)}deg)">${BOAT_SVG}</span>`;
            const icon = divIcon({
                className: `anchor-boat${content.headingEstimated ? ' estimated' : ''}${content.alarm ? ' alarm' : ''}`,
                html,
                iconSize: [36, 36],
                iconAnchor: [18, 18],
            });
            if (this.#boat) {
                this.#boat.setIcon(icon);
            } else {
                this.#boat = marker(boat, { icon, keyboard: false, zIndexOffset: 1000 }).addTo(this.#map);
            }
        }
        this.#boat?.setLatLng(boat);
        this.#boat?.unbindTooltip().bindTooltip(content.boatLabel, { direction: 'top', offset: [0, -14] });
    }

    /** Room for the box and the buttons, at most a part of the height of a small map */
    #padding(): { top: number; bottom: number } {
        const height = this.#map.getSize().y;
        const content = this.#content;
        return {
            top: Math.min(content?.padTop ?? 0, height * 0.35) + 16,
            bottom: Math.min(content?.padBottom ?? 0, height * 0.2) + 16,
        };
    }

    /** The position is in the part of the map that neither the box nor the buttons cover */
    #inView(position: LatLon): boolean {
        const size = this.#map.getSize();
        const point = this.#map.latLngToContainerPoint(position);
        const { top, bottom } = this.#padding();
        return point.x >= 16 && point.x <= size.x - 16 && point.y >= top && point.y <= size.y - bottom;
    }

    #fit(): void {
        const content = this.#content;
        if (!content) {
            return;
        }
        const size = this.#map.getSize();
        if (!size.x || !size.y) {
            this.#pendingFit = true;
            return;
        }
        this.#pendingFit = false;
        let bounds = null;
        if (content.center && content.radius) {
            bounds = this.#circle?.getBounds() ?? null;
        }
        if (content.boat) {
            bounds = bounds ? bounds.extend(content.boat) : latLngBounds([content.boat, content.boat]);
        }
        if (content.center) {
            bounds = bounds ? bounds.extend(content.center) : latLngBounds([content.center, content.center]);
        }
        if (!bounds) {
            return;
        }
        this.#programmatic = true;
        try {
            if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
                this.#map.setView(bounds.getCenter(), 18, { animate: false });
            } else {
                const { top, bottom } = this.#padding();
                this.#map.fitBounds(bounds, {
                    paddingTopLeft: [24, top],
                    paddingBottomRight: [24, bottom],
                    maxZoom: 20,
                    animate: false,
                });
            }
        } finally {
            this.#programmatic = false;
        }
    }
}

/**
 * The map: a container for Leaflet, which React never touches again after it is made
 *
 * @param props what the map shows
 * @param props.content circle, anchor, boat and tiles
 * @param props.dark the theme of the host is dark: the tiles are darkened
 */
export function AnchorMapView({ content, dark }: { content: AnchorMapContent; dark: boolean }): JSX.Element {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<AnchorMap | null>(null);

    useEffect(() => {
        const map = new AnchorMap(host.current as HTMLDivElement);
        view.current = map;
        return () => {
            map.destroy();
            view.current = null;
        };
    }, []);

    useEffect(() => {
        view.current?.update(content);
    });

    return (
        <div className={`map-view${dark ? ' dark' : ''}`}>
            <div
                ref={host}
                className="leaflet-host"
            />
        </div>
    );
}
