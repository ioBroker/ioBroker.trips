/**
 * What is going on now, for the tab of the adapter in admin: `<iob-trips-overview>`.
 *
 * For each object (or the one of the settings) the running trip, else the last one, on a map (`<iob-trips-map>`),
 * and beside it the watch (`<iob-trips-anchor>`) while it is armed or its alarm is on. Without a watch the map takes
 * the whole width. Narrow (below 720 px) the watch is below the map.
 *
 * Both elements are compiled into this module and defined here, if no other module defined them before; they get the
 * socket, the theme and their settings from this element. Several objects are one below the other, the element
 * scrolls.
 */
import { createElement, type JSX } from 'react';

import { defineWebComponent } from '@iobroker/web-components/element';

import './TripsAnchor';
import './TripsMap';

import {
    ANCHOR_TAG,
    DEFAULT_TILE_URL,
    MAP_TAG,
    OVERVIEW_TAG,
    type AnchorSettings,
    type MapSettings,
    type OverviewSettings,
} from './constants';
import { OVERVIEW_STYLES } from './styles';
import { findObject, toBool, type TripObject } from './trips';
import { TripsElement } from './TripsElement';

/** The states of each object that decide what is shown */
const WATCH_STATES = ['watch.active', 'watch.alarm'] as const;

class TripsOverviewElement extends TripsElement<OverviewSettings> {
    /**
     * The settings given to the inner elements, by their JSON: the same object as long as nothing changed. A new
     * object makes an element read its states again
     */
    #given = new Map<string, MapSettings | AnchorSettings>();

    constructor() {
        super(OVERVIEW_STYLES);
    }

    /** The objects shown: the one of the settings, else all */
    #shown(): { instance: string; objects: TripObject[] } | null {
        const target = this.getObjectsTarget(this.settings);
        if (target.status !== 'ok') {
            return null;
        }
        if (!target.object) {
            return { instance: target.instance, objects: target.objects };
        }
        const found = findObject(target.objects, target.object);
        return found ? { instance: target.instance, objects: [found] } : null;
    }

    protected override getStateIds(): string[] {
        const shown = this.#shown();
        if (!shown) {
            return [];
        }
        return shown.objects.flatMap(object => WATCH_STATES.map(state => `${shown.instance}.${object.id}.${state}`));
    }

    /**
     * The same settings object for the same values
     *
     * @param settings the values
     */
    #give<T extends MapSettings | AnchorSettings>(settings: T): T {
        const key = JSON.stringify(settings);
        const known = this.#given.get(key);
        if (known) {
            return known as T;
        }
        if (this.#given.size > 100) {
            this.#given.clear();
        }
        this.#given.set(key, settings);
        return settings;
    }

    protected override render(): void {
        this.loadObjects();
        const target = this.getObjectsTarget(this.settings);
        if (target.status === 'hint') {
            this.root.render(this.renderHint(target.text, 'map'));
            return;
        }
        const shown = this.#shown();
        if (!shown) {
            if (target.status === 'ok') {
                this.root.render(this.renderHint(this.word('object_not_found', target.instance, target.object), 'map'));
            } else {
                this.root.render(<div className="root" />);
            }
            return;
        }
        const several = shown.objects.length > 1;
        this.root.render(
            <div className={`root overview${several ? ' several' : ''}${this.editMode ? ' edit' : ''}`}>
                {shown.objects.map(object => this.#row(shown.instance, object, several))}
            </div>,
        );
    }

    #row(instance: string, object: TripObject, several: boolean): JSX.Element {
        const base = `${instance}.${object.id}`;
        const watching =
            toBool(this.states[`${base}.watch.active`]?.val) || toBool(this.states[`${base}.watch.alarm`]?.val);
        const tileUrl = (this.settings.tileUrl || '').trim() || DEFAULT_TILE_URL;
        const attribution = this.settings.attribution || '';
        const mapSettings = this.#give<MapSettings>({
            instance,
            object: object.id,
            mode: 'live',
            showInfo: true,
            showStops: true,
            tileUrl,
            attribution,
        });
        const anchorSettings = this.#give<AnchorSettings>({
            instance,
            object: object.id,
            showButtons: true,
            tileUrl,
            attribution,
        });
        // React 19 sets these as properties of the custom elements
        const common = { socket: this.socket, theme: this.theme, editMode: this.editMode };
        return (
            <section
                key={object.id}
                className={`overview-row${watching ? ' watching' : ''}`}
            >
                {several ? <div className="overview-title ellipsis">{object.name}</div> : null}
                <div className="overview-cells">
                    <div className="overview-cell">{createElement(MAP_TAG, { ...common, settings: mapSettings })}</div>
                    {watching ? (
                        <div className="overview-cell">
                            {createElement(ANCHOR_TAG, { ...common, settings: anchorSettings })}
                        </div>
                    ) : null}
                </div>
            </section>
        );
    }
}

defineWebComponent(OVERVIEW_TAG, TripsOverviewElement);
