/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { EventType, type MatrixClient, type MatrixEvent, type Room, RoomStateEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type InviteLinksSettingsRow,
    type InviteLinksSettingsViewActions,
    type InviteLinksSettingsViewSnapshot,
} from "@element-hq/web-shared-components";

import { findInviteService, type InviteServiceHandle } from "../../intercom/invites/InviteDiscovery";
import { withAccessToken } from "../../intercom/invites/AccessTokenAuth";
import {
    type AccessTokenAuth,
    type InviteLinkObject,
    type InvitesApi,
    InviteServiceError,
} from "../../intercom/invites/InviteService";
import { remainingTime } from "../../intercom/invites/InviteLinks";
import {
    canTurnOffInviteLinks,
    canTurnOnInviteLinks,
    isHelperReady,
    turnOffInviteLinks,
    turnOnInviteLinks,
} from "../../intercom/invites/HelperAccount";
import { type InviteAction, inviteErrorKind } from "../../intercom/invites/InviteErrors";

/** What the view model needs from the app; tests give stand-ins. */
export interface InviteLinksSettingsDeps {
    findService: (client: MatrixClient) => Promise<InviteServiceHandle | null>;
    /** Calls the user's own homeserver's service with the session's access token */
    withAuth: <T>(client: MatrixClient, api: InvitesApi, call: (auth: AccessTokenAuth) => Promise<T>) => Promise<T>;
    now: () => number;
    /** Asks whether to turn invite links off; resolves true to go on */
    confirmTurnOff: (space: Room) => Promise<boolean>;
    turnOn: (client: MatrixClient, space: Room, helperId: string) => Promise<void>;
    turnOff: (client: MatrixClient, space: Room, helperId: string) => Promise<void>;
}

interface Props {
    client: MatrixClient;
    space: Room;
    deps: Partial<InviteLinksSettingsDeps> & Pick<InviteLinksSettingsDeps, "confirmTurnOff">;
}

/**
 * Space settings → Invites: the space's active links from the invite service, each with Revoke
 * where the user may (their own links, or anyone's for those who may change the space's
 * settings), and turning invite links on or off (bringing in or removing the helper account).
 */
export class InviteLinksSettingsViewModel
    extends BaseViewModel<InviteLinksSettingsViewSnapshot, Props>
    implements InviteLinksSettingsViewActions
{
    private readonly deps: InviteLinksSettingsDeps;
    private api?: InvitesApi;
    private helperId?: string;
    private links: InviteLinkObject[] = [];
    private readonly revoking = new Set<string>();

    public constructor(props: Props) {
        super(props, { status: "loading", links: [], canTurnOn: false, canTurnOff: false, working: false });
        this.deps = {
            findService: (client) => findInviteService(client),
            withAuth: (client, api, call) => withAccessToken(client, api, call),
            now: () => Date.now(),
            turnOn: (client, space, helperId) => turnOnInviteLinks(client, space, helperId),
            turnOff: (client, space, helperId) => turnOffInviteLinks(client, space, helperId),
            ...props.deps,
        };
        this.disposables.trackListener(
            props.client,
            RoomStateEvent.Members,
            this.onMembers as (...args: unknown[]) => void,
        );
        void this.load();
    }

    private get me(): string {
        return this.props.client.getSafeUserId();
    }

    /** The helper account joined or left (here or elsewhere): look again. */
    private onMembers = (event: MatrixEvent): void => {
        if (this.snapshot.current.working) return;
        if (event.getRoomId() !== this.props.space.roomId || event.getStateKey() !== this.helperId) return;
        const ready = !!this.helperId && isHelperReady(this.props.space, this.helperId);
        if (ready !== (this.snapshot.current.status !== "off")) void this.load();
        else this.updatePermissions();
    };

    private updatePermissions(): void {
        const { space } = this.props;
        const helperId = this.helperId;
        this.snapshot.merge({
            canTurnOn: !!helperId && canTurnOnInviteLinks(space, this.me, helperId),
            canTurnOff: !!helperId && canTurnOffInviteLinks(space, this.me, helperId),
        });
    }

    private async load(): Promise<void> {
        const { client, space } = this.props;
        this.snapshot.merge({ status: "loading", error: undefined });
        let service: InviteServiceHandle | null = null;
        try {
            service = await this.deps.findService(client);
        } catch (e) {
            logger.warn("Lattice invites: looking for the invite service failed", e);
        }
        if (this.isDisposed) return;
        if (!service?.info) {
            this.snapshot.merge({ status: "failed", error: "unreachable" });
            return;
        }
        this.api = service.api;
        this.helperId = service.info.bot_user_id;
        this.updatePermissions();
        if (!isHelperReady(space, this.helperId)) {
            this.snapshot.merge({ status: "off", links: [] });
            return;
        }
        try {
            const api = this.api;
            this.links = await this.deps.withAuth(client, api, (auth) => api.listLinks(space.roomId, auth));
            if (this.isDisposed) return;
            this.snapshot.merge({ status: "ready", links: this.rows() });
        } catch (e) {
            this.onServiceError(e, "list");
        }
    }

    private rows(): InviteLinksSettingsRow[] {
        const { space } = this.props;
        const now = this.deps.now();
        // Anyone's link may be revoked by those whose level reaches the space's state_default
        const mayRevokeAll = this.reachesStateDefault();
        return this.links.map((link) => ({
            code: link.code,
            url: link.url,
            creator: space.getMember(link.created_by)?.rawDisplayName || link.created_by,
            uses: link.uses,
            maxUses: link.max_uses,
            remaining: remainingTime(link.expires_at, now),
            canRevoke: mayRevokeAll || link.created_by === this.me,
            revoking: this.revoking.has(link.code),
        }));
    }

    private reachesStateDefault(): boolean {
        const { space } = this.props;
        const content = space.currentState.getStateEvents(EventType.RoomPowerLevels, "")?.getContent() ?? {};
        const stateDefault = Number.isFinite(Number(content.state_default)) ? Number(content.state_default) : 50;
        return (space.getMember(this.me)?.powerLevel ?? 0) >= stateDefault;
    }

    private onServiceError(error: unknown, action: InviteAction): void {
        if (this.isDisposed) return;
        logger.warn(`Lattice invites: ${action} failed`, error);
        if (error instanceof InviteServiceError && error.errcode === "LATTICE_BOT_NOT_IN_SPACE") {
            this.snapshot.merge({ status: "off", links: [], error: undefined });
            this.updatePermissions();
            return;
        }
        const kind = inviteErrorKind(error, action);
        if (this.snapshot.current.status === "loading") this.snapshot.merge({ status: "failed", error: kind });
        else this.snapshot.merge({ error: kind });
    }

    public onRevoke = (code: string): void => {
        const { client } = this.props;
        const api = this.api;
        if (!api || this.revoking.has(code)) return;
        this.revoking.add(code);
        this.snapshot.merge({ links: this.rows(), error: undefined });
        void this.deps
            .withAuth(client, api, (auth) => api.revokeLink(code, auth))
            .catch((e) => {
                // A link the service no longer knows is as good as revoked
                if (e instanceof InviteServiceError && e.status === 404) return;
                throw e;
            })
            .then(() => {
                this.links = this.links.filter((link) => link.code !== code);
            })
            .catch((e) => this.onServiceError(e, "revoke"))
            .finally(() => {
                this.revoking.delete(code);
                if (!this.isDisposed) this.snapshot.merge({ links: this.rows() });
            });
    };

    public onTurnOn = (): void => {
        const { client, space } = this.props;
        const helperId = this.helperId;
        if (!helperId || this.snapshot.current.working) return;
        this.snapshot.merge({ working: true, error: undefined });
        void this.deps
            .turnOn(client, space, helperId)
            .then(() => {
                if (this.isDisposed) return;
                this.snapshot.merge({ working: false });
                return this.load();
            })
            .catch((e) => {
                if (this.isDisposed) return;
                logger.warn("Lattice invites: turning invite links on failed", e);
                this.snapshot.merge({ working: false, error: inviteErrorKind(e, "create") });
            });
    };

    public onTurnOff = (): void => {
        const { client, space } = this.props;
        const helperId = this.helperId;
        if (!helperId || this.snapshot.current.working) return;
        void this.deps.confirmTurnOff(space).then(async (confirmed) => {
            if (!confirmed || this.isDisposed) return;
            this.snapshot.merge({ working: true, error: undefined });
            try {
                await this.deps.turnOff(client, space, helperId);
                if (this.isDisposed) return;
                this.links = [];
                this.snapshot.merge({ working: false, status: "off", links: [] });
                this.updatePermissions();
            } catch (e) {
                if (this.isDisposed) return;
                logger.warn("Lattice invites: turning invite links off failed", e);
                this.snapshot.merge({ working: false, error: inviteErrorKind(e, "revoke") });
            }
        });
    };

    public onRetry = (): void => {
        void this.load();
    };
}
