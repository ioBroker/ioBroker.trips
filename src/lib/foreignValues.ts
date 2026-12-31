import type { GetObject } from './anchorStates';

/** The states of the user and of the scripts: no adapter confirms what is written to them */
const WITHOUT_OWNER = /^(0_userdata|javascript)\.\d+\./;

/**
 * Tells the values of foreign states from the commands written to them.
 *
 * A state of an adapter instance has a value when its adapter confirmed it (`ack` = true) or wrote it itself: some
 * adapters (e.g. cloud, node-red) write their own states without `ack`. Written with `ack` = false by anybody else it is
 * a command, e.g. of a script: what was asked for, not what was measured. In `0_userdata.*` and `javascript.*` nobody
 * confirms anything, so every value counts. An alias passes on the `ack` of the state it reads from: that state decides.
 */
export class ForeignValues {
    /** Alias → the state it reads from */
    private readonly aliases = new Map<string, string>();

    constructor(private readonly getObject: GetObject) {}

    /**
     * Looks up where the aliases read from; to be called before their values are checked
     *
     * @param ids state IDs, aliases or not
     */
    async resolveAliases(ids: string[]): Promise<void> {
        for (const id of ids) {
            if (!id.startsWith('alias.') || this.aliases.has(id)) {
                continue;
            }
            const common = (await this.getObject(id))?.common as Partial<ioBroker.StateCommon> | undefined;
            const source = common?.alias?.id;
            const readId = typeof source === 'object' ? source?.read : source;
            if (readId) {
                this.aliases.set(id, readId);
            }
        }
    }

    /**
     * Whether the state holds a value and not a command
     *
     * @param id state ID
     * @param state the state
     */
    isValue(id: string, state: ioBroker.State): boolean {
        const readId = this.aliases.get(id) ?? id;
        const owner = `system.adapter.${readId.split('.', 2).join('.')}`;
        return state.ack || state.from === owner || WITHOUT_OWNER.test(readId);
    }
}
