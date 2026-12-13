import type { TrackedObjectConfig } from '../types';

/** The states the anchor watch of a boat reads */
export interface AnchorStateIds {
    /** Meters of chain out */
    chainId: string;
    /** Depth in meters, empty = without depth */
    depthId: string;
    /** True heading in degrees, empty = without heading */
    headingId: string;
    /** `info.connection` of the instance of the heading: off, its last heading stays; empty = none */
    onlineId: string;
}

/** Reads an object; null or undefined if it does not exist */
export type GetObject = (id: string) => Promise<ioBroker.Object | null | undefined>;

/**
 * The states of the anchor watch of a boat: its own states, otherwise those of its nmea source - the chain counter set
 * in the nmea instance, its depth and its heading.
 *
 * @param config the settings of the object
 * @param nmea the instance of its nmea source, e.g. `nmea.0`; empty without one
 * @param getObject reads an object
 * @returns the states, null without a chain counter (then there is no anchor watch from the chain)
 */
export async function resolveAnchorStates(
    config: Partial<TrackedObjectConfig>,
    nmea: string,
    getObject: GetObject,
): Promise<AnchorStateIds | null> {
    let chainId = (config.anchorChainId || '').trim();
    let depthId = (config.anchorDepthId || '').trim();
    let headingId = (config.anchorHeadingId || '').trim();
    if (!chainId && nmea) {
        const instance = await getObject(`system.adapter.${nmea}`);
        const id: unknown = instance?.native?.chainLength;
        chainId = typeof id === 'string' ? id.trim() : '';
    }
    if (!chainId) {
        return null;
    }
    if (!depthId && nmea) {
        for (const id of [`${nmea}.waterDepth.waterDepthTrue`, `${nmea}.waterDepth.depth`]) {
            if (await getObject(id)) {
                depthId = id;
                break;
            }
        }
    }
    if (!headingId && nmea) {
        // true heading (with the magnetic variation) before the raw one
        for (const id of [`${nmea}.vesselHeading.headingTrue`, `${nmea}.vesselHeading.heading`]) {
            if (await getObject(id)) {
                headingId = id;
                break;
            }
        }
    }
    let onlineId = '';
    if (headingId) {
        // `nmea.0.vesselHeading.headingTrue` → `nmea.0.info.connection`: off, its last heading stays
        const instance = headingId.match(/^([^.]+\.\d+)\./)?.[1];
        const id = instance ? `${instance}.info.connection` : '';
        if (id && (await getObject(id))) {
            onlineId = id;
        }
    }
    return { chainId, depthId, headingId, onlineId };
}
