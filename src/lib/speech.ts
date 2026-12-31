/**
 * Speech output of the watch: the texts are written to states of a text-to-speech adapter, e.g. `sayit.0.tts.text`
 * or `alexa2.0.Echo-Devices.<serial>.Commands.speak`.
 */

/** none: silent; alarms: the alarms and the lost positions; all: also every change of the watch */
export type SpeechMode = 'none' | 'alarms' | 'all';

/** Seconds between the repetitions of the alarm, if not configured */
export const SPEECH_REPEAT_DEFAULT = 60;
/** Faster repetitions would talk over each other */
export const SPEECH_REPEAT_MIN = 10;
/** Slower ones are no alarm any more; a timer of more than 24.8 days would even throw when the alarm comes */
export const SPEECH_REPEAT_MAX = 3600;

/**
 * The time between the repetitions of the alarm
 *
 * @param seconds the setting, 0 = the alarm is spoken once
 * @returns ms, 0 = no repetition
 */
export function speechRepeatMs(seconds: number): number {
    return seconds > 0 ? Math.min(SPEECH_REPEAT_MAX, Math.max(SPEECH_REPEAT_MIN, seconds)) * 1000 : 0;
}

/**
 * The states to write the text to
 *
 * @param ids state IDs separated by commas, semicolons or blanks
 */
export function speechTargets(ids: string | undefined | null): string[] {
    return [
        ...new Set(
            (ids || '')
                .split(/[,;\s]+/)
                .map(id => id.trim())
                .filter(Boolean),
        ),
    ];
}

/**
 * The mode of an object; without a setting (configured before there was one) the alarms are spoken
 *
 * @param mode the setting of the object
 */
export function speechMode(mode: string | undefined | null): SpeechMode {
    return mode === 'none' || mode === 'all' ? mode : 'alarms';
}

/**
 * Whether a text is spoken
 *
 * @param mode the setting of the object
 * @param alarm the text is an alarm, not a change
 */
export function shouldSpeak(mode: string | undefined | null, alarm: boolean): boolean {
    const m = speechMode(mode);
    return m === 'all' || (m === 'alarms' && alarm);
}

/**
 * The value for the state: sayit and alexa2 take a volume in front, `70;text`
 *
 * @param message the text
 * @param volume 1 - 100, else the volume of the device stays
 */
export function speechValue(message: string, volume: number | null): string {
    if (volume === null || !Number.isFinite(volume) || volume <= 0) {
        return message;
    }
    return `${Math.min(100, Math.round(volume))};${message}`;
}
