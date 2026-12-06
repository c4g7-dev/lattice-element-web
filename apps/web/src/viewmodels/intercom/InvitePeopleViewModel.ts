/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    EventType,
    JoinRule,
    type MatrixClient,
    type MatrixEvent,
    MatrixError,
    type Room,
    RoomStateEvent,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { copyPlainTextToClipboard } from "@element-hq/element-web-shared-utils";
import {
    BaseViewModel,
    type InvitePeopleViewActions,
    type InvitePeopleViewSnapshot,
} from "@element-hq/web-shared-components";

import { showRoomInviteDialog } from "../../RoomInvite";
import { shouldShowComponent } from "../../customisations/helpers/UIComponents";
import { UIComponent } from "../../settings/UIFeature";
import { findInviteService, type InviteServiceHandle } from "../../intercom/invites/InviteDiscovery";
import { withAccessToken } from "../../intercom/invites/AccessTokenAuth";
import {
    type AccessTokenAuth,
    type InviteLinkObject,
    type InvitesApi,
    InviteServiceError,
} from "../../intercom/invites/InviteService";
import {
    addressLinkOf,
    type InviteLinkSettings,
    loadLinkSettings,
    localpartFromName,
    pickReusableLink,
    remainingTime,
    saveLinkSettings,
    settingsOfLink,
} from "../../intercom/invites/InviteLinks";
import { canTurnOnInviteLinks, isHelperReady, turnOnInviteLinks } from "../../intercom/invites/HelperAccount";
import { type InviteAction, inviteErrorKind } from "../../intercom/invites/InviteErrors";

/** How long Copy says "Copied". */
const COPIED_MS = 2_000;

/** What the view model needs from the app; tests give stand-ins. */
export interface InvitePeopleDeps {
    /** The invite service of the user's homeserver, or null where it has none */
    findService: (client: MatrixClient) => Promise<InviteServiceHandle | null>;
    /** Calls the user's own homeserver's service with the session's access token */
    withAuth: <T>(client: MatrixClient, api: InvitesApi, call: (auth: AccessTokenAuth) => Promise<T>) => Promise<T>;
    copy: (text: string) => Promise<boolean>;
    /** Element's invite dialog, with what was typed */
    inviteByName: (roomId: string, text: string) => void;
    now: () => number;
    loadSettings: () => InviteLinkSettings;
    saveSettings: (settings: InviteLinkSettings) => void;
    turnOn: (client: MatrixClient, space: Room, helperId: string) => Promise<void>;
    /** Whether the app shows inviting people at all (a customisation can hide it) */
    showsInviting: () => boolean;
}

const DEFAULT_DEPS: InvitePeopleDeps = {
    findService: (client) => findInviteService(client),
    withAuth: (client, api, call) => withAccessToken(client, api, call),
    copy: copyPlainTextToClipboard,
    inviteByName: (roomId, text) => showRoomInviteDialog(roomId, text),
    now: () => Date.now(),
    loadSettings: () => loadLinkSettings(),
    saveSettings: (settings) => saveLinkSettings(settings),
    turnOn: (client, space, helperId) => turnOnInviteLinks(client, space, helperId),
    showsInviting: () => shouldShowComponent(UIComponent.InviteUsers),
};

interface Props {
    client: MatrixClient;
    space: Room;
    /** Closes the dialog */
    onFinished: () => void;
    deps?: Partial<InvitePeopleDeps>;
}

/**
 * "Invite people" of a space: finds the invite service of the user's homeserver, and with it the
 * newest fitting link of the user (or makes one); or, where there is no service, the space's
 * address; or says why there is no link. See the spec of Lattice's invite links, round 21.
 */
export class InvitePeopleViewModel
    extends BaseViewModel<InvitePeopleViewSnapshot, Props>
    implements InvitePeopleViewActions
{
    private readonly deps: InvitePeopleDeps;
    private api?: InvitesApi;
    private helperId?: string;
    private link?: InviteLinkObject;
    private copiedTimer?: ReturnType<typeof setTimeout>;
    private addressCopiedTimer?: ReturnType<typeof setTimeout>;

    public constructor(props: Props) {
        const deps = { ...DEFAULT_DEPS, ...props.deps };
        const { client, space } = props;
        const settings = deps.loadSettings();
        super(props, {
            spaceName: space.name,
            canInviteByName: space.canInvite(client.getSafeUserId()) && deps.showsInviting(),
            mode: "loading",
            linkBusy: false,
            copied: false,
            editing: false,
            expiresInS: settings.expiresInS ?? 0,
            maxUses: settings.maxUses ?? 0,
            addressCopied: false,
            addressLocalpart: localpartFromName(space.name),
            serverName: client.getDomain() ?? "",
            canCreateAddress: false,
            working: false,
        });
        this.deps = deps;
        this.disposables.trackListener(client, RoomStateEvent.Members, this.onMembers as (...args: unknown[]) => void);
        this.disposables.track(() => {
            clearTimeout(this.copiedTimer);
            clearTimeout(this.addressCopiedTimer);
        });
        void this.load();
    }

    /** Someone else turned invite links on while the dialog was open: show the link. */
    private onMembers = (event: MatrixEvent): void => {
        const { mode, working } = this.snapshot.current;
        if (working || (mode !== "turn_on" && mode !== "ask_admin")) return;
        if (event.getRoomId() !== this.props.space.roomId || event.getStateKey() !== this.helperId) return;
        if (this.helperId && isHelperReady(this.props.space, this.helperId)) void this.load();
    };

    private get me(): string {
        return this.props.client.getSafeUserId();
    }

    private async load(): Promise<void> {
        const { client, space } = this.props;
        this.snapshot.merge({ mode: "loading", error: undefined });
        let service: InviteServiceHandle | null;
        try {
            service = await this.deps.findService(client);
        } catch (e) {
            logger.warn("Lattice invites: looking for the invite service failed", e);
            service = null;
        }
        if (this.isDisposed) return;
        const isPublic = space.getJoinRule() === JoinRule.Public;
        const addressLink = isPublic ? addressLinkOf(space) : undefined;
        this.snapshot.merge({ addressLink });

        if (!service) {
            this.showWithoutService(isPublic, addressLink);
            return;
        }
        if (!service.info) {
            this.snapshot.merge({ mode: "failed", error: "unreachable" });
            return;
        }
        this.api = service.api;
        this.helperId = service.info.bot_user_id;
        if (!space.canInvite(this.me)) {
            // Only people who may invite can make links; others can share a public space's address
            if (isPublic) this.showWithoutService(isPublic, addressLink);
            else this.snapshot.merge({ mode: "ask_admin" });
            return;
        }
        if (!isHelperReady(space, this.helperId)) {
            this.showHelperMissing();
            return;
        }
        await this.ensureLink();
    }

    private showWithoutService(isPublic: boolean, addressLink: string | undefined): void {
        const { space } = this.props;
        if (!isPublic) {
            this.snapshot.merge({ mode: "private" });
        } else if (addressLink) {
            this.snapshot.merge({ mode: "address" });
        } else {
            this.snapshot.merge({
                mode: "create_address",
                canCreateAddress: space.currentState.maySendStateEvent(EventType.RoomCanonicalAlias, this.me),
            });
        }
    }

    private showHelperMissing(): void {
        const { space } = this.props;
        const canTurnOn = !!this.helperId && canTurnOnInviteLinks(space, this.me, this.helperId);
        this.snapshot.merge({ mode: canTurnOn ? "turn_on" : "ask_admin" });
    }

    /** Shows the newest fitting link of the user, or makes one. */
    private async ensureLink(): Promise<void> {
        const { client, space } = this.props;
        const api = this.api!;
        const settings = this.deps.loadSettings();
        try {
            const links = await this.deps.withAuth(client, api, (auth) => api.listLinks(space.roomId, auth));
            let link = pickReusableLink(links, this.me, settings, this.deps.now());
            if (!link)
                link = await this.deps.withAuth(client, api, (auth) => api.createLink(space.roomId, auth, settings));
            if (this.isDisposed) return;
            this.showLink(link);
        } catch (e) {
            this.onServiceError(e, "create");
        }
    }

    private showLink(link: InviteLinkObject): void {
        this.link = link;
        const settings = settingsOfLink(link);
        this.snapshot.merge({
            mode: "link",
            link: { url: link.url, remaining: remainingTime(link.expires_at, this.deps.now()), maxUses: link.max_uses },
            linkBusy: false,
            editing: false,
            copied: false,
            expiresInS: settings.expiresInS ?? 0,
            maxUses: settings.maxUses ?? 0,
            error: undefined,
        });
    }

    private onServiceError(error: unknown, action: InviteAction): void {
        if (this.isDisposed) return;
        logger.warn(`Lattice invites: ${action} failed`, error);
        if (error instanceof InviteServiceError && error.errcode === "LATTICE_BOT_NOT_IN_SPACE") {
            // The helper account left, or may no longer invite
            this.snapshot.merge({ linkBusy: false, editing: false, error: undefined });
            this.showHelperMissing();
            return;
        }
        const kind = inviteErrorKind(error, action);
        if (this.snapshot.current.mode === "loading") {
            this.snapshot.merge({ mode: "failed", error: kind });
        } else {
            this.snapshot.merge({ linkBusy: false, error: kind });
        }
    }

    public onSearch = (text: string): void => {
        this.props.onFinished();
        this.deps.inviteByName(this.props.space.roomId, text);
    };

    public onCopy = (): void => {
        const { mode, addressLink } = this.snapshot.current;
        const text = mode === "address" ? addressLink : this.link?.url;
        if (!text) return;
        void this.deps.copy(text).then((copied) => {
            if (!copied || this.isDisposed) return;
            this.snapshot.merge({ copied: true });
            clearTimeout(this.copiedTimer);
            this.copiedTimer = setTimeout(() => this.snapshot.merge({ copied: false }), COPIED_MS);
        });
    };

    public onCopyAddress = (): void => {
        const { addressLink } = this.snapshot.current;
        if (!addressLink) return;
        void this.deps.copy(addressLink).then((copied) => {
            if (!copied || this.isDisposed) return;
            this.snapshot.merge({ addressCopied: true });
            clearTimeout(this.addressCopiedTimer);
            this.addressCopiedTimer = setTimeout(() => this.snapshot.merge({ addressCopied: false }), COPIED_MS);
        });
    };

    public onEdit = (): void => {
        this.snapshot.merge({ editing: true, error: undefined });
    };

    public onCancelEdit = (): void => {
        const settings = this.link ? settingsOfLink(this.link) : this.deps.loadSettings();
        this.snapshot.merge({
            editing: false,
            expiresInS: settings.expiresInS ?? 0,
            maxUses: settings.maxUses ?? 0,
        });
    };

    public onExpiryChange = (seconds: number): void => {
        this.snapshot.merge({ expiresInS: seconds });
    };

    public onMaxUsesChange = (uses: number): void => {
        this.snapshot.merge({ maxUses: uses });
    };

    public onGenerate = (): void => {
        const { client, space } = this.props;
        const api = this.api;
        if (!api || this.snapshot.current.linkBusy) return;
        const { expiresInS, maxUses } = this.snapshot.current;
        const settings: InviteLinkSettings = { expiresInS: expiresInS || null, maxUses: maxUses || null };
        this.snapshot.merge({ linkBusy: true, error: undefined });
        void this.deps
            .withAuth(client, api, (auth) => api.createLink(space.roomId, auth, settings))
            .then((link) => {
                if (this.isDisposed) return;
                this.deps.saveSettings(settings);
                this.showLink(link);
            })
            .catch((e) => this.onServiceError(e, "create"));
    };

    public onTurnOn = (): void => {
        const { client, space } = this.props;
        const helperId = this.helperId;
        if (!helperId || this.snapshot.current.working) return;
        this.snapshot.merge({ working: true, error: undefined });
        void this.deps
            .turnOn(client, space, helperId)
            .then(async () => {
                if (this.isDisposed) return;
                this.snapshot.merge({ working: false, mode: "loading" });
                await this.ensureLink();
            })
            .catch((e) => {
                if (this.isDisposed) return;
                logger.warn("Lattice invites: turning invite links on failed", e);
                this.snapshot.merge({ working: false, error: inviteErrorKind(e, "create") });
            });
    };

    public onAddressLocalpartChange = (localpart: string): void => {
        this.snapshot.merge({ addressLocalpart: localpart.replace(/[\s:#]+/g, "-") });
    };

    public onCreateAddress = (): void => {
        const { client, space } = this.props;
        const { addressLocalpart, working } = this.snapshot.current;
        if (working || !addressLocalpart) return;
        const alias = `#${addressLocalpart}:${client.getDomain()}`;
        this.snapshot.merge({ working: true, error: undefined });
        void (async (): Promise<void> => {
            try {
                await client.createAlias(alias, space.roomId);
                const current = space.currentState.getStateEvents(EventType.RoomCanonicalAlias, "")?.getContent() ?? {};
                await client.sendStateEvent(space.roomId, EventType.RoomCanonicalAlias, { ...current, alias }, "");
                if (this.isDisposed) return;
                this.snapshot.merge({ working: false, mode: "address", addressLink: `https://matrix.to/#/${alias}` });
            } catch (e) {
                if (this.isDisposed) return;
                logger.warn("Lattice invites: creating the space's address failed", e);
                const taken = e instanceof MatrixError && (e.httpStatus === 409 || e.errcode === "M_ROOM_IN_USE");
                this.snapshot.merge({ working: false, error: taken ? "address_taken" : inviteErrorKind(e, "create") });
            }
        })();
    };

    public onRetry = (): void => {
        void this.load();
    };
}
