/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { KnownMembership } from "matrix-js-sdk/src/types";
import { logger } from "matrix-js-sdk/src/logger";
import {
    BaseViewModel,
    type JoinInviteViewActions,
    type JoinInviteViewSnapshot,
} from "@element-hq/web-shared-components";

import dis from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import { parsePermalink } from "../../utils/permalinks/Permalinks";
import { parseInviteLink, type ParsedInviteLink } from "../../intercom/invites/InviteLinks";
import { InvitesApi, type OpenIdAuth } from "../../intercom/invites/InviteService";
import { withOpenId } from "../../intercom/invites/OpenIdTokens";
import { inviteErrorKind } from "../../intercom/invites/InviteErrors";
import { isOwnInviteHost } from "../../intercom/invites/InviteDiscovery";

/** How long typing has to pause before the preview is fetched. */
const PREVIEW_DELAY_MS = 300;

/** What the view model needs from the app; tests give stand-ins. */
export interface JoinInviteDeps {
    /** The invite service a link belongs to */
    apiFor: (baseUrl: string) => InvitesApi;
    /** Calls the service at `baseUrl` with an OpenID token of its own, never one given to another service */
    withAuth: <T>(client: MatrixClient, baseUrl: string, call: (auth: OpenIdAuth) => Promise<T>) => Promise<T>;
    /** Opens a room or space (and joins it, with `auto_join`) */
    viewRoom: (payload: ViewRoomPayload) => void;
    /** Reads a matrix.to address: the room's alias or ID and the servers to join through */
    parseAddress: (text: string) => { roomIdOrAlias: string; viaServers: string[] } | undefined;
    previewDelayMs: number;
}

const DEFAULT_DEPS: JoinInviteDeps = {
    apiFor: (baseUrl) => new InvitesApi(baseUrl),
    withAuth: (client, baseUrl, call) => withOpenId(client, baseUrl, call),
    viewRoom: (payload) => dis.dispatch<ViewRoomPayload>(payload),
    parseAddress: (text) => {
        const value = text.trim();
        if (!/^https:\/\/matrix\.to\/#\//i.test(value)) return undefined;
        const permalink = parsePermalink(value);
        if (!permalink?.roomIdOrAlias) return undefined;
        return { roomIdOrAlias: permalink.roomIdOrAlias, viaServers: permalink.viaServers ?? [] };
    },
    previewDelayMs: PREVIEW_DELAY_MS,
};

interface Props {
    client: MatrixClient;
    /** A link to start with (from `lattice://invite?url=…` or a link in a message) */
    initialValue?: string;
    /** Closes the dialog */
    onFinished: () => void;
    deps?: Partial<JoinInviteDeps>;
}

/**
 * "Join with an invite link": reads what is typed or pasted. An invite link
 * (`https://<host>/invite/<code>`) is previewed by the service it belongs to, then Join redeems
 * it there (the service's helper account invites the user) and joins the space through the
 * servers it names, and the space opens. A matrix.to address goes the way Element joins one by
 * its alias.
 *
 * The preview is asked for without any token. Only Join asks the homeserver for an OpenID token,
 * one for that service alone, so a link's host learns nothing of the user until they join; a
 * host other than the user's own server is named under the preview.
 */
export class JoinInviteViewModel extends BaseViewModel<JoinInviteViewSnapshot, Props> implements JoinInviteViewActions {
    private readonly deps: JoinInviteDeps;
    private link?: ParsedInviteLink;
    private spaceId?: string;
    private address?: { roomIdOrAlias: string; viaServers: string[] };
    /** Counts the values typed, so that a late preview of an earlier one is dropped */
    private generation = 0;
    private timer?: ReturnType<typeof setTimeout>;

    public constructor(props: Props) {
        super(props, { value: "", status: "empty" });
        this.deps = { ...DEFAULT_DEPS, ...props.deps };
        this.disposables.track(() => clearTimeout(this.timer));
        if (props.initialValue) this.read(props.initialValue, 0);
    }

    public onValueChange = (value: string): void => {
        this.read(value, this.deps.previewDelayMs);
    };

    private read(value: string, delayMs: number): void {
        const generation = ++this.generation;
        clearTimeout(this.timer);
        this.link = undefined;
        this.spaceId = undefined;
        this.address = undefined;
        const base = { value, preview: undefined, address: undefined, error: undefined, fromHost: undefined };
        if (!value.trim()) {
            this.snapshot.merge({ ...base, status: "empty" });
            return;
        }
        const link = parseInviteLink(value);
        if (link) {
            this.link = link;
            const fromHost = isOwnInviteHost(this.props.client, link.url) ? undefined : new URL(link.url).host;
            this.snapshot.merge({ ...base, status: "loading", fromHost });
            const load = (): void => void this.loadPreview(link, generation);
            if (delayMs > 0) this.timer = setTimeout(load, delayMs);
            else load();
            return;
        }
        const address = this.deps.parseAddress(value);
        if (address) {
            this.address = address;
            this.snapshot.merge({ ...base, status: "ready", address: address.roomIdOrAlias });
            return;
        }
        this.snapshot.merge({ ...base, status: "not_a_link" });
    }

    private async loadPreview(link: ParsedInviteLink, generation: number): Promise<void> {
        try {
            const preview = await this.deps.apiFor(link.baseUrl).preview(link.code);
            if (this.isDisposed || generation !== this.generation) return;
            this.spaceId = preview.space_id;
            this.snapshot.merge({
                status: "ready",
                preview: { name: preview.name, topic: preview.topic, memberCount: preview.member_count },
            });
        } catch (e) {
            if (this.isDisposed || generation !== this.generation) return;
            logger.warn("Lattice invites: the preview of an invite failed", e);
            this.snapshot.merge({ status: "failed", error: inviteErrorKind(e, "preview") });
        }
    }

    public onJoin = (): void => {
        const { status } = this.snapshot.current;
        if (status === "joining" || status === "loading") return;
        if (this.address) {
            this.deps.viewRoom({
                action: Action.ViewRoom,
                ...(this.address.roomIdOrAlias.startsWith("#")
                    ? { room_alias: this.address.roomIdOrAlias }
                    : { room_id: this.address.roomIdOrAlias }),
                via_servers: this.address.viaServers,
                auto_join: true,
                metricsTrigger: undefined,
            });
            this.props.onFinished();
            return;
        }
        if (this.link && this.snapshot.current.preview) void this.join(this.link, this.generation);
    };

    private async join(link: ParsedInviteLink, generation: number): Promise<void> {
        const { client } = this.props;
        this.snapshot.merge({ status: "joining", error: undefined });
        try {
            const api = this.deps.apiFor(link.baseUrl);
            const { space_id: spaceId, via } = await this.deps.withAuth(client, link.baseUrl, (auth) =>
                api.redeem(link.code, auth),
            );
            await client.joinRoom(spaceId, { viaServers: via });
            if (this.isDisposed) return;
            this.props.onFinished();
            // Opening the space makes it the active space, and shows its welcome screen if it has one
            this.deps.viewRoom({ action: Action.ViewRoom, room_id: spaceId, metricsTrigger: undefined });
        } catch (e) {
            if (this.isDisposed || generation !== this.generation) return;
            logger.warn("Lattice invites: joining with an invite failed", e);
            const spaceId = this.spaceId;
            const kind = inviteErrorKind(e, "redeem", {
                isBanned: () => !!spaceId && client.getRoom(spaceId)?.getMyMembership() === KnownMembership.Ban,
            });
            this.snapshot.merge({ status: "failed", error: kind });
        }
    }
}
