/*
Copyright 2024 New Vector Ltd.
Copyright 2019, 2020 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React from "react";
import ReactDOM from "react-dom";
import classNames from "classnames";
import { IconButton, Text } from "@vector-im/compound-web";
import { type EmptyObject } from "matrix-js-sdk/src/matrix";
import { CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import ToastStore, { type IToast } from "../../stores/ToastStore";
import { _t } from "../../languageHandler";
import PersistedElement, { getOrCreateMasterContainer } from "../views/elements/PersistedElement";

/** Lattice: the id of the container the toasts are drawn in. */
export const TOAST_HOST_ID = "mx_ToastContainer_host";

/**
 * Lattice: the container of the toasts, a child of the body next to the container of the
 * persisted elements (calls and other widgets): straight after it, and straight before it while
 * one of them has the whole window for a dialog or menu of its own.
 *
 * The app (`#matrixchat`) and the persisted elements' container are stacking contexts of their
 * own, the second after the first: whatever is drawn inside the app is under a call wherever the
 * two meet, whatever z-index it has. A toast is wider than a narrow room list and reaches into the
 * room, so half of it, with its buttons, was under the call. Here it comes after the persisted
 * elements and is over them. A dialog or menu of the call (its share dialog, its settings) is
 * drawn by the call, which then covers the whole window (`PersistedElement.setOverlay`): it is to
 * be over the toasts, as the app's own dialogs are, so the toasts go under the persisted elements
 * for as long. Only the toasts' container moves: moving the persisted elements' would load the
 * call's frame again. The containers of dialogs and menus are made later or raised by their own
 * rules, and stay over the toasts as before.
 */
export function getOrCreateToastHost(): HTMLDivElement {
    let host = document.getElementById(TOAST_HOST_ID) as HTMLDivElement | null;
    const master = getOrCreateMasterContainer();
    if (!host) {
        host = document.createElement("div");
        host.id = TOAST_HOST_ID;
    }
    // Next to the persisted elements, wherever either of the two was put since
    if (PersistedElement.hasOverlay()) {
        if (master.previousSibling !== host) master.before(host);
    } else if (master.nextSibling !== host) {
        master.after(host);
    }
    return host;
}

interface IState {
    toasts: IToast<any>[];
}

export default class ToastContainer extends React.Component<EmptyObject, IState> {
    public constructor(props: EmptyObject) {
        super(props);
        this.state = {
            toasts: ToastStore.sharedInstance().getToasts(),
        };
    }

    // Lattice: moves the toasts under a call that has the whole window, and back over it
    private stopFollowingOverlay?: () => void;

    public componentDidMount(): void {
        ToastStore.sharedInstance().on("update", this.onToastStoreUpdate);
        this.onToastStoreUpdate();
        this.stopFollowingOverlay = PersistedElement.onOverlayChange(() => {
            if (document.getElementById(TOAST_HOST_ID)) getOrCreateToastHost();
        });
    }

    public componentWillUnmount(): void {
        ToastStore.sharedInstance().removeListener("update", this.onToastStoreUpdate);
        this.stopFollowingOverlay?.();
    }

    private onToastStoreUpdate = (): void => {
        this.setState({
            toasts: ToastStore.sharedInstance().getToasts(),
        });
    };

    public render(): React.ReactNode {
        const totalCount = this.state.toasts.length;
        const isStacked = totalCount > 1;
        let toast;
        let containerClasses;
        if (totalCount !== 0) {
            const topToast = this.state.toasts[0];
            const { title, icon, key, component, className, bodyClassName, onCloseButtonClicked, props } = topToast;
            const bodyClasses = classNames("mx_Toast_body", bodyClassName);
            const toastClasses = classNames("mx_Toast_toast", className, {
                mx_Toast_hasIcon: !!icon,
            });
            const toastProps = Object.assign({}, props, {
                key,
                toastKey: key,
            });
            const content = React.createElement(component, toastProps);

            let titleElement;
            if (title) {
                titleElement = (
                    <>
                        <div className="mx_Toast_title">
                            <Text size="lg" weight="semibold" as="h2">
                                {title}
                            </Text>
                        </div>
                        {onCloseButtonClicked && (
                            <IconButton
                                className="mx_Toast_closebutton"
                                size="28px"
                                onClick={onCloseButtonClicked}
                                tooltip={_t("action|close")}
                                kind="secondary"
                            >
                                <CloseIcon />
                            </IconButton>
                        )}
                    </>
                );
            }

            toast = (
                <div className={toastClasses}>
                    {icon}
                    {titleElement}
                    <div className={bodyClasses}>{content}</div>
                </div>
            );

            containerClasses = classNames("mx_ToastContainer", {
                mx_ToastContainer_stacked: isStacked,
            });
        }
        if (!toast) return null;
        // Lattice: drawn in a container of its own, straight after the one of the persisted elements
        // (see getOrCreateToastHost), so that a toast is never under a call or another widget
        return ReactDOM.createPortal(
            <div className={containerClasses} role="alert">
                {toast}
            </div>,
            getOrCreateToastHost(),
        );
    }
}
