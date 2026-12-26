/**
 * The journal of one object: `<iob-trips-journal>`.
 *
 * Made for the tab of the adapter in admin (a jsonConfig `custom` item with `webComponent`), usable in vis as well.
 * It fills the box of the host and scrolls inside.
 *
 * - Without an object in the settings, a selector of the objects of the instance that keep a journal - hidden if
 *   there is only one; the choice is kept per instance in the local storage of the browser.
 * - The year, a new entry with a comment and the export of the year as CSV.
 * - The entries of the year, newest first, grouped by day (`getJournal`), read again when `journal.last` changes.
 *   Each one with its time, what made it, the place and the position, the speed, the trip so far, the chain, the
 *   values and its comment, which can be written and changed in place (`updateJournalEntry`); the adapter keeps the
 *   comments before, the entry says that it was changed.
 *
 * React is not in the module: it comes from `lib/esm/react-19.js` beside `adapter/`, see `vite.config.ts`.
 */
import type { JSX, KeyboardEvent } from 'react';

import type { WebComponentSocket } from '@iobroker/web-components';
import { defineWebComponent } from '@iobroker/web-components/element';

import { JOURNAL_TAG, type JournalSettings } from './constants';
import { JOURNAL_STYLES } from './styles';
import {
    addJournalEntry,
    dayOf,
    exportJournal,
    findObject,
    formatDay,
    formatDistance,
    formatDuration,
    formatNumber,
    formatSpeed,
    formatTime,
    loadJournal,
    updateJournalEntry,
    type JournalEntry,
    type JournalEvent,
    type TripObject,
} from './trips';
import { RETRY_DELAY, TripsElement } from './TripsElement';
import type { ElementWordKey } from './wordKeys';

/** The chosen object of each instance in the local storage: `<prefix><instance>` */
const STORAGE_PREFIX = 'iob-trips-journal.';

/** The years the selector offers, this one and the ones before */
const YEARS = 6;

/** The word of each event */
const EVENT_WORDS: Record<JournalEvent, ElementWordKey> = {
    start: 'jr_start',
    end: 'jr_end',
    hourly: 'jr_hourly',
    engineOn: 'jr_engine_on',
    engineOff: 'jr_engine_off',
    anchor: 'jr_anchor',
    anchorUp: 'jr_anchor_up',
    manual: 'jr_manual',
};

/** A sign for each event, drawn in the color of its kind */
const EVENT_SIGNS: Record<JournalEvent, string> = {
    start: '⇥',
    end: '⇤',
    hourly: '◷',
    // with the variation selector: as text in the color of the kind, not as an emoji
    engineOn: '⚙\uFE0E',
    engineOff: '⚙\uFE0E',
    anchor: '⚓\uFE0E',
    anchorUp: '⚓\uFE0E',
    manual: '✎',
};

/** The entries of one object and year as far as they are read */
interface JournalLoad {
    /** `<instance>.<object>|<year>` */
    key: string;
    instance: string;
    object: string;
    year: number;
    socket: WebComponentSocket;
    /** `journal.last` the entries were read for */
    last: string;
    /** Newest first */
    entries: JournalEntry[];
    reading: boolean;
    loaded: boolean;
    error: string | null;
    failedAt: number;
}

/** The object the journal shows and where it comes from */
type Resolved =
    | { status: 'ok'; instance: string; objects: TripObject[]; object: TripObject; choose: boolean }
    | { status: 'loading'; instance: string }
    | { status: 'hint'; text: string };

/** A day of the list */
interface DayGroup {
    day: number;
    entries: JournalEntry[];
}

function readStorage(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key: string, value: string): void {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // private mode or blocked: the choice lasts as long as the element
    }
}

function groupByDay(entries: JournalEntry[]): DayGroup[] {
    const groups: DayGroup[] = [];
    for (const entry of entries) {
        const day = dayOf(entry.ts);
        let group = groups[groups.length - 1];
        if (group?.day !== day) {
            group = { day, entries: [] };
            groups.push(group);
        }
        group.entries.push(entry);
    }
    return groups;
}

/**
 * `54°24.60' N  10°13.20' E` for boats (as on a chart), else `54.41000, 10.22000`
 *
 * @param lat latitude
 * @param lon longitude
 * @param nautical degrees and minutes
 * @param lang the language of the numbers
 */
export function formatPosition(lat: number, lon: number, nautical: boolean, lang: string): string {
    if (!nautical) {
        return `${formatNumber(lat, 5, lang)}, ${formatNumber(lon, 5, lang)}`;
    }
    const part = (value: number, positive: string, negative: string, width: number): string => {
        const abs = Math.abs(value);
        let degrees = Math.floor(abs);
        let minutes = Math.round((abs - degrees) * 60 * 100) / 100;
        if (minutes >= 60) {
            degrees += 1;
            minutes = 0;
        }
        const min = formatNumber(minutes, 2, lang).padStart(5, '0');
        return `${String(degrees).padStart(width, '0')}°${min}' ${value < 0 ? negative : positive}`;
    };
    return `${part(lat, 'N', 'S', 2)}  ${part(lon, 'E', 'W', 3)}`;
}

/**
 * A value of an entry as it is shown: numbers in the language of the system, true/false as on/off
 *
 * @param value the value
 * @param lang the language
 * @param on the word for true
 * @param off the word for false
 */
function valueText(value: JournalEntry['values'][number], lang: string, on: string, off: string): string {
    const v = value.value;
    let text: string;
    if (typeof v === 'number') {
        text = formatNumber(v, Math.min(6, (String(v).split('.')[1] || '').length), lang);
    } else if (typeof v === 'boolean') {
        text = v ? on : off;
    } else {
        text = v;
    }
    if (!value.unit) {
        return text;
    }
    // 250°, but 12 kn
    return value.unit === '°' ? `${text}°` : `${text} ${value.unit}`;
}

class TripsJournalElement extends TripsElement<JournalSettings> {
    /** The object chosen in the selector, per instance */
    #chosen: { instance: string; id: string | null } | null = null;

    #year = new Date().getFullYear();

    #load: JournalLoad | null = null;

    /** The entry whose comment is edited, and the text so far */
    #editing: { id: string; text: string; saving: boolean; error: string | null } | null = null;

    /** The new entry */
    #draft: { open: boolean; text: string; saving: boolean; error: string | null } = {
        open: false,
        text: '',
        saving: false,
        error: null,
    };

    #exporting = false;

    #exportError: string | null = null;

    constructor() {
        super(JOURNAL_STYLES);
    }

    protected override getStateIds(settings: JournalSettings): string[] {
        const target = this.#resolve(settings);
        return target.status === 'ok' ? [`${target.instance}.${target.object.id}.journal.last`] : [];
    }

    // ---------------------------------------------------------------- the object

    /** The object of the settings, or the one chosen in the selector among those with a journal */
    #resolve(settings: JournalSettings): Resolved {
        const target = this.getObjectsTarget(settings);
        if (target.status !== 'ok') {
            return target;
        }
        const { instance } = target;
        const objects = target.objects.filter(obj => obj.journal);
        if (target.object) {
            const found = findObject(target.objects, target.object);
            if (!found) {
                return { status: 'hint', text: this.word('object_not_found', instance, target.object) };
            }
            return found.journal
                ? { status: 'ok', instance, objects, object: found, choose: false }
                : { status: 'hint', text: this.word('jr_none') };
        }
        if (!objects.length) {
            return { status: 'hint', text: this.word('jr_none') };
        }
        if (this.#chosen?.instance !== instance) {
            this.#chosen = { instance, id: readStorage(`${STORAGE_PREFIX}${instance}`) };
        }
        const chosen = this.#chosen.id;
        const object = (chosen && objects.find(obj => obj.id === chosen)) || objects[0];
        return { status: 'ok', instance, objects, object, choose: objects.length > 1 };
    }

    #choose(instance: string, id: string): void {
        this.#chosen = { instance, id };
        this.#editing = null;
        writeStorage(`${STORAGE_PREFIX}${instance}`, id);
        // another state
        this.refresh();
    }

    #chooseYear(year: number): void {
        this.#year = year;
        this.#editing = null;
        this.refresh();
    }

    // ---------------------------------------------------------------- reading

    /**
     * The entries: again when the object, the year or `journal.last` changes, and a while after an error
     *
     * @param instance e.g. `trips.0`
     * @param object the object
     */
    #read(instance: string, object: TripObject): JournalLoad | null {
        const socket = this.socket;
        if (!socket) {
            return null;
        }
        const year = this.#year;
        const key = `${instance}.${object.id}|${year}`;
        const lastState = this.states[`${instance}.${object.id}.journal.last`];
        const last = String(lastState?.val ?? '');
        let load = this.#load;
        if (load?.key !== key || load.socket !== socket) {
            load = {
                key,
                instance,
                object: object.id,
                year,
                socket,
                last,
                entries: [],
                reading: false,
                loaded: false,
                error: null,
                failedAt: 0,
            };
            this.#load = load;
            this.#fetch(load);
            return load;
        }
        if (load.reading) {
            return load;
        }
        if (lastState !== undefined && last !== load.last) {
            // a new entry, or a comment of the newest one
            load.last = last;
            this.#fetch(load);
        } else if (load.error && Date.now() - load.failedAt >= RETRY_DELAY) {
            this.#fetch(load);
        }
        return load;
    }

    #fetch(load: JournalLoad): void {
        load.reading = true;
        load.error = null;
        loadJournal(load.socket, load.instance, load.object, load.year).then(
            entries => {
                if (this.#load !== load) {
                    return;
                }
                load.reading = false;
                load.loaded = true;
                load.entries = entries;
                this.refresh();
            },
            (e: unknown) => {
                if (this.#load !== load) {
                    return;
                }
                load.reading = false;
                load.error = this.errorText(e);
                load.failedAt = Date.now();
                this.refresh();
                this.later(RETRY_DELAY);
            },
        );
    }

    // ---------------------------------------------------------------- writing

    #addEntry(load: JournalLoad): void {
        const draft = this.#draft;
        if (draft.saving) {
            return;
        }
        draft.saving = true;
        draft.error = null;
        this.refresh();
        addJournalEntry(load.socket, load.instance, load.object, draft.text.trim()).then(
            () => {
                this.#draft = { open: false, text: '', saving: false, error: null };
                // the entry is of this year; `journal.last` changes and the entries are read again
                this.#year = new Date().getFullYear();
                this.refresh();
            },
            (e: unknown) => {
                draft.saving = false;
                draft.error = this.errorText(e);
                this.refresh();
            },
        );
    }

    #saveComment(load: JournalLoad): void {
        const editing = this.#editing;
        if (!editing || editing.saving) {
            return;
        }
        editing.saving = true;
        editing.error = null;
        this.refresh();
        updateJournalEntry(load.socket, load.instance, load.object, editing.id, editing.text).then(
            entry => {
                if (this.#editing === editing) {
                    this.#editing = null;
                }
                if (this.#load === load && entry) {
                    load.entries = load.entries.map(e => (e.id === entry.id ? entry : e));
                }
                this.refresh();
            },
            (e: unknown) => {
                editing.saving = false;
                editing.error = this.errorText(e);
                this.refresh();
            },
        );
    }

    #export(load: JournalLoad, object: TripObject): void {
        if (this.#exporting) {
            return;
        }
        this.#exporting = true;
        this.#exportError = null;
        this.refresh();
        exportJournal(load.socket, load.instance, load.object, load.year).then(
            csv => {
                this.#exporting = false;
                const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
                const link = document.createElement('a');
                link.href = url;
                link.download = `${object.name.replace(/[\\/:*?"<>|]+/g, '_')}-${load.year}.csv`;
                document.body.append(link);
                link.click();
                link.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                this.refresh();
            },
            (e: unknown) => {
                this.#exporting = false;
                this.#exportError = this.errorText(e);
                this.refresh();
            },
        );
    }

    // ---------------------------------------------------------------- drawing

    protected override render(): void {
        this.loadObjects();
        const resolved = this.#resolve(this.settings);
        if (resolved.status === 'hint') {
            this.root.render(this.renderHint(resolved.text, 'route'));
            return;
        }
        if (resolved.status === 'loading') {
            this.root.render(<div className="root" />);
            return;
        }
        const { instance, object } = resolved;
        const load = this.#read(instance, object);
        this.root.render(
            <div className={`root journal${this.editMode ? ' edit' : ''}`}>
                {this.#renderBar(resolved, load)}
                {this.#draft.open && load ? this.#renderDraft(load) : null}
                <div className="journal-list">{this.#renderList(object, load)}</div>
            </div>,
        );
    }

    #renderBar(resolved: Resolved & { status: 'ok' }, load: JournalLoad | null): JSX.Element {
        const word = this.word;
        const { instance, objects, object } = resolved;
        const year = new Date().getFullYear();
        const years = Array.from({ length: YEARS }, (_, i) => year - i);
        if (!years.includes(this.#year)) {
            years.push(this.#year);
        }
        return (
            <div className="journal-bar">
                {resolved.choose ? (
                    <select
                        className="object-select"
                        aria-label={word('object')}
                        title={word('object')}
                        value={object.id}
                        onChange={e => this.#choose(instance, e.target.value)}
                    >
                        {objects.map(obj => (
                            <option
                                key={obj.id}
                                value={obj.id}
                            >
                                {obj.name}
                            </option>
                        ))}
                    </select>
                ) : null}
                <select
                    className="object-select year-select"
                    aria-label={word('jr_year')}
                    title={word('jr_year')}
                    value={this.#year}
                    onChange={e => this.#chooseYear(parseInt(e.target.value, 10))}
                >
                    {years.map(y => (
                        <option
                            key={y}
                            value={y}
                        >
                            {y}
                        </option>
                    ))}
                </select>
                <span className="bar-space" />
                {this.#exportError ? <span className="bar-error ellipsis">{this.#exportError}</span> : null}
                <button
                    type="button"
                    className="bar-button"
                    disabled={!load || this.#exporting}
                    onClick={() => load && this.#export(load, object)}
                >
                    {word('jr_export')}
                </button>
                <button
                    type="button"
                    className="bar-button primary"
                    disabled={!load || this.#draft.open}
                    onClick={() => {
                        this.#draft.open = true;
                        this.refresh();
                    }}
                >
                    {word('jr_new')}
                </button>
            </div>
        );
    }

    #renderDraft(load: JournalLoad): JSX.Element {
        const word = this.word;
        const draft = this.#draft;
        const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.#addEntry(load);
            } else if (e.key === 'Escape') {
                this.#draft = { open: false, text: '', saving: false, error: null };
                this.refresh();
            }
        };
        return (
            <div className="draft">
                <textarea
                    rows={2}
                    autoFocus
                    // not controlled: a render comes later than the next key
                    defaultValue={draft.text}
                    placeholder={word('jr_comment_placeholder')}
                    aria-label={word('jr_comment_placeholder')}
                    disabled={draft.saving}
                    onChange={e => {
                        draft.text = e.target.value;
                    }}
                    onKeyDown={onKey}
                />
                <div className="draft-buttons">
                    {draft.error ? <span className="bar-error ellipsis">{draft.error}</span> : null}
                    <button
                        type="button"
                        className="bar-button"
                        disabled={draft.saving}
                        onClick={() => {
                            this.#draft = { open: false, text: '', saving: false, error: null };
                            this.refresh();
                        }}
                    >
                        {word('jr_cancel')}
                    </button>
                    <button
                        type="button"
                        className="bar-button primary"
                        disabled={draft.saving}
                        onClick={() => this.#addEntry(load)}
                    >
                        {word('jr_add')}
                    </button>
                </div>
            </div>
        );
    }

    #renderList(object: TripObject, load: JournalLoad | null): JSX.Element | JSX.Element[] {
        const word = this.word;
        const lang = this.systemLang;
        if (!load || (!load.loaded && load.reading)) {
            return <div className="list-note">{word('loading')}</div>;
        }
        if (load.error && !load.loaded) {
            return <div className="list-note error">{load.error}</div>;
        }
        if (!load.entries.length) {
            return <div className="list-note">{word('jr_no_entries', load.year)}</div>;
        }
        return groupByDay(load.entries).map(group => (
            <div
                key={group.day}
                className="day"
                role="group"
                aria-label={formatDay(group.day, lang)}
            >
                <div className="day-header">
                    <span>{formatDay(group.day, lang)}</span>
                    <span className="day-sum">{group.entries.length}</span>
                </div>
                {group.entries.map(entry => this.#renderEntry(object, load, entry))}
            </div>
        ));
    }

    #renderEntry(object: TripObject, load: JournalLoad, entry: JournalEntry): JSX.Element {
        const word = this.word;
        const lang = this.systemLang;
        const facts: string[] = [];
        if (typeof entry.speed === 'number' && entry.event !== 'anchor') {
            facts.push(formatSpeed(entry.speed, object.speedUnit, lang));
        }
        if (typeof entry.course === 'number') {
            facts.push(word('jr_course', Math.round(entry.course)));
        }
        if (typeof entry.distance === 'number' && entry.event !== 'start' && entry.distance > 0) {
            facts.push(formatDistance(entry.distance, object.distanceUnit, lang));
        }
        if (typeof entry.duration === 'number' && (entry.event === 'end' || entry.event === 'hourly')) {
            facts.push(formatDuration(entry.duration / 1000, lang));
        }
        if (typeof entry.engine === 'boolean' && entry.event !== 'engineOn' && entry.event !== 'engineOff') {
            facts.push(word(entry.engine ? 'jr_engine_on' : 'jr_engine_off'));
        }
        if (typeof entry.chain === 'number' && (entry.chain > 0 || entry.event === 'anchor')) {
            facts.push(word('jr_chain', formatNumber(entry.chain, 0, lang)));
        }
        if (typeof entry.odometer === 'number') {
            facts.push(formatDistance(entry.odometer, object.distanceUnit, lang));
        }
        const position =
            typeof entry.lat === 'number' && typeof entry.lon === 'number'
                ? formatPosition(entry.lat, entry.lon, object.type === 'boat', lang)
                : '';
        const editing = this.#editing?.id === entry.id ? this.#editing : null;
        const on = word('jr_on');
        const off = word('jr_off');
        const earlier = (entry.edits || [])
            .map(edit => word('jr_earlier', formatTime(edit.ts, lang), edit.comment ?? '—'))
            .join('\n');

        return (
            <div
                key={entry.id}
                className={`entry event-${entry.event}`}
            >
                <div className="entry-time">
                    <span className="entry-clock">{formatTime(entry.ts, lang)}</span>
                    <span
                        className="entry-sign"
                        aria-hidden="true"
                    >
                        {EVENT_SIGNS[entry.event]}
                    </span>
                </div>
                <div className="entry-main">
                    <div className="entry-head">
                        <span className="entry-event">{word(EVENT_WORDS[entry.event])}</span>
                        {entry.place ? <span className="entry-place ellipsis">{entry.place}</span> : null}
                    </div>
                    {position ? <div className="entry-position">{position}</div> : null}
                    {facts.length ? <div className="entry-facts">{facts.join(' · ')}</div> : null}
                    {entry.values.length ? (
                        <div className="entry-values">
                            {entry.values.map(value => (
                                <span
                                    key={value.name}
                                    className="value"
                                >
                                    <span className="value-name">{value.name}</span>
                                    <span className="value-value">{valueText(value, lang, on, off)}</span>
                                </span>
                            ))}
                        </div>
                    ) : null}
                    {editing ? this.#renderEditor(load, editing) : this.#renderComment(entry, earlier)}
                </div>
            </div>
        );
    }

    #renderComment(entry: JournalEntry, earlier: string): JSX.Element {
        const word = this.word;
        const start = (): void => {
            this.#editing = { id: entry.id, text: entry.comment ?? '', saving: false, error: null };
            this.refresh();
        };
        return entry.comment ? (
            <div className="entry-comment">
                <button
                    type="button"
                    className="comment-text"
                    title={word('jr_edit')}
                    onClick={start}
                >
                    {entry.comment}
                </button>
                {earlier ? (
                    <span
                        className="comment-edited"
                        title={earlier}
                    >
                        {word('jr_edited')}
                    </span>
                ) : null}
            </div>
        ) : (
            <div className="entry-comment">
                <button
                    type="button"
                    className="comment-add"
                    onClick={start}
                >
                    {word('jr_add_comment')}
                </button>
                {earlier ? (
                    <span
                        className="comment-edited"
                        title={earlier}
                    >
                        {word('jr_edited')}
                    </span>
                ) : null}
            </div>
        );
    }

    #renderEditor(
        load: JournalLoad,
        editing: { id: string; text: string; saving: boolean; error: string | null },
    ): JSX.Element {
        const word = this.word;
        const cancel = (): void => {
            this.#editing = null;
            this.refresh();
        };
        return (
            <div className="editor">
                <textarea
                    rows={2}
                    key={editing.id}
                    autoFocus
                    // not controlled: a render comes later than the next key
                    defaultValue={editing.text}
                    aria-label={word('jr_edit')}
                    disabled={editing.saving}
                    onChange={e => {
                        editing.text = e.target.value;
                    }}
                    onKeyDown={e => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            this.#saveComment(load);
                        } else if (e.key === 'Escape') {
                            cancel();
                        }
                    }}
                />
                <div className="draft-buttons">
                    {editing.error ? <span className="bar-error ellipsis">{editing.error}</span> : null}
                    <button
                        type="button"
                        className="bar-button"
                        disabled={editing.saving}
                        onClick={cancel}
                    >
                        {word('jr_cancel')}
                    </button>
                    <button
                        type="button"
                        className="bar-button primary"
                        disabled={editing.saving}
                        onClick={() => this.#saveComment(load)}
                    >
                        {word('jr_save')}
                    </button>
                </div>
            </div>
        );
    }
}

defineWebComponent(JOURNAL_TAG, TripsJournalElement);
