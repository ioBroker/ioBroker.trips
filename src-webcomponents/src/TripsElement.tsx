/**
 * What the elements share: the shadow root with React, the instance and the object of the settings, and the
 * objects of the instance (`getObjects`), read once per instance and socket.
 */
import type { JSX } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { WebComponentSocket } from '@iobroker/web-components';
import { IobWebComponent } from '@iobroker/web-components/element';

import { Hint, type HintIcon } from './Hint';
import { toTarget } from './instance';
import type { LiveValue } from './live';
import { findObject, loadObjects, NoAnswerError, type TripObject } from './trips';
import { getWord, type Word } from './words';

/** A request that failed is made again after this time, in ms: the instance may have been stopped */
export const RETRY_DELAY = 30_000;

/** The settings both elements have */
export type TargetSettings = { instance?: string; object?: string; openLarge?: boolean };

/** The size of the dialog a small map opens in, in px; the host makes it smaller on a small screen */
export const LARGE_WIDTH = 1000;
export const LARGE_HEIGHT = 720;

/** An element at least this share of the dialog in both directions opens none: it would hardly be larger */
const LARGE_ENOUGH = 0.8;

/** The instance and the object the settings name - or what to say instead */
export type Target =
    | { status: 'ok'; instance: string; object: TripObject }
    | { status: 'loading'; instance: string }
    | { status: 'hint'; text: string };

/** The instance the settings name and its objects - or what to say instead */
export type ObjectsTarget =
    | {
          status: 'ok';
          instance: string;
          objects: TripObject[];
          /** The object of the settings: name, ID or empty */
          object: string;
      }
    | { status: 'loading'; instance: string }
    | { status: 'hint'; text: string };

/** The objects of one instance, as read with one socket */
interface ObjectsLoad {
    instance: string;
    socket: WebComponentSocket;
    objects: TripObject[] | null;
    error: string | null;
    failedAt: number;
}

export abstract class TripsElement<S extends TargetSettings> extends IobWebComponent<S> {
    protected readonly root: Root;

    /** The element is the content of the dialog of {@link openLarge}: it opens no other */
    inDialog = false;

    /** The dialog of {@link openLarge} is open */
    #large = false;

    #objects: ObjectsLoad | null = null;

    readonly #timers = new Set<ReturnType<typeof setTimeout>>();

    protected constructor(styles: string) {
        super();
        const shadow = this.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles;
        const mount = document.createElement('div');
        mount.className = 'mount';
        shadow.append(style, mount);
        this.root = createRoot(mount);
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        for (const timer of this.#timers) {
            clearTimeout(timer);
        }
        this.#timers.clear();
    }

    protected get word(): Word {
        return getWord(this.systemLang);
    }

    /** Ask the base class for the states again: setting the same settings is what makes it ask */
    protected refresh(): void {
        // eslint-disable-next-line no-self-assign
        this.settings = this.settings;
    }

    /**
     * Draw again after a while, while the element is in the document
     *
     * @param delay in ms
     */
    protected later(delay: number): void {
        const timer = setTimeout(() => {
            this.#timers.delete(timer);
            this.refresh();
        }, delay);
        this.#timers.add(timer);
    }

    /** The text of an error of a request */
    protected errorText(e: unknown): string {
        if (e instanceof NoAnswerError) {
            return this.word('no_answer', e.instance);
        }
        return e instanceof Error ? e.message : String(e);
    }

    /**
     * The instance of the settings and its objects
     *
     * @param settings the settings of the element
     */
    protected getObjectsTarget(settings: S): ObjectsTarget {
        const word = this.word;
        const { instance, object } = toTarget(settings);
        if (!instance) {
            return { status: 'hint', text: word('choose_instance') };
        }
        const load = this.#objects;
        if (!this.socket || load?.instance !== instance || load.socket !== this.socket) {
            return { status: 'loading', instance };
        }
        if (load.error) {
            return { status: 'hint', text: load.error };
        }
        if (!load.objects) {
            return { status: 'loading', instance };
        }
        if (!load.objects.length) {
            return { status: 'hint', text: word('no_objects', instance) };
        }
        return { status: 'ok', instance, objects: load.objects, object };
    }

    /**
     * The instance and the object of the settings; the first object if the settings name none
     *
     * @param settings the settings of the element
     */
    protected getTarget(settings: S): Target {
        const target = this.getObjectsTarget(settings);
        if (target.status !== 'ok') {
            return target;
        }
        const found = findObject(target.objects, target.object);
        return found
            ? { status: 'ok', instance: target.instance, object: found }
            : { status: 'hint', text: this.word('object_not_found', target.instance, target.object) };
    }

    /**
     * The live states of an object, as read for `getStateIds`
     *
     * @param base `<instance>.<object>`
     */
    protected liveValue(base: string): LiveValue {
        return state => this.states[`${base}.live.${state}`]?.val;
    }

    /** Read the objects of the instance once - again only for another instance or socket, or a while after an error */
    protected loadObjects(): void {
        const socket = this.socket;
        const { instance } = toTarget(this.settings);
        if (!socket || !instance) {
            return;
        }
        const previous = this.#objects;
        if (
            previous?.instance === instance &&
            previous.socket === socket &&
            (!previous.error || Date.now() - previous.failedAt < RETRY_DELAY)
        ) {
            return;
        }
        const load: ObjectsLoad = { instance, socket, objects: null, error: null, failedAt: 0 };
        this.#objects = load;
        loadObjects(socket, instance)
            .then(objects => {
                if (this.#objects === load) {
                    load.objects = objects;
                    // the states depend on the object
                    this.refresh();
                }
            })
            .catch((e: unknown) => {
                if (this.#objects === load) {
                    load.error = this.errorText(e);
                    load.failedAt = Date.now();
                    this.refresh();
                    this.later(RETRY_DELAY);
                }
            });
    }

    /**
     * What a click on the map does: open the map large, or nothing - in the editor, in the dialog itself, when the
     * setting is off. Whether the element is too small for that is asked at the click: the host may resize it
     *
     * @param title the title of the dialog
     */
    protected largeOnClick(title: string): (() => void) | undefined {
        if (this.editMode || this.inDialog || this.settings.openLarge === false) {
            return undefined;
        }
        return () => {
            const { width, height } = this.getBoundingClientRect();
            const maxWidth = Math.min(LARGE_WIDTH, window.innerWidth - 32);
            const maxHeight = Math.min(LARGE_HEIGHT, window.innerHeight - 160);
            if (width < maxWidth * LARGE_ENOUGH || height < maxHeight * LARGE_ENOUGH) {
                void this.openLarge(title);
            }
        };
    }

    /**
     * The same element with the same settings, large in a dialog of the host - or of the browser
     *
     * @param title the title of the dialog
     */
    protected async openLarge(title: string): Promise<void> {
        if (this.#large || !this.socket) {
            return;
        }
        this.#large = true;
        const element = document.createElement(this.localName) as TripsElement<S>;
        element.inDialog = true;
        element.socket = this.socket;
        element.theme = this.theme;
        element.settings = { ...this.settings };
        // the height of the dialog, and enough for a map where a host gives its content none
        element.style.cssText =
            'display: block; width: 100%; height: 100%; min-height: min(560px, calc(100vh - 220px));';
        try {
            await this.openDialog({ title, element, width: LARGE_WIDTH, height: LARGE_HEIGHT });
        } catch (e) {
            console.warn(`[trips] cannot open the dialog: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            this.#large = false;
        }
    }

    /**
     * A hint instead of the content
     *
     * @param text what to say
     * @param icon the picture above it
     */
    protected renderHint(text: string, icon: HintIcon): JSX.Element {
        return (
            <Hint
                text={text}
                icon={icon}
                editMode={this.editMode}
            />
        );
    }
}
