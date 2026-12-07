/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * The few Windows calls behind {@link Win32Lookup}, through koffi (an FFI with prebuilt binaries,
 * MIT). Loaded on Windows only: nothing here runs, or is packaged, elsewhere. Every handle is
 * closed in the call that opened it; nothing is kept between calls.
 */

import { type Win32Lookup, type ProcessEntry } from "./intercom-share-apps.js";

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TH32CS_SNAPPROCESS = 0x2;
const INVALID_HANDLE_VALUE = -1;
const MAX_LONG_PATH = 32_768;
const CORE_WINDOW_CLASS = "Windows.UI.Core.CoreWindow";

let loaded: Promise<Win32Lookup> | undefined;

/** Loads koffi and binds the calls, once. Rejects where koffi cannot be loaded. */
export async function loadWin32Lookup(): Promise<Win32Lookup> {
    loaded ??= bind();
    return loaded;
}

async function bind(): Promise<Win32Lookup> {
    const { default: koffi } = await import("koffi");
    const user32 = koffi.load("user32.dll");
    const kernel32 = koffi.load("kernel32.dll");

    // Named for the declarations below, which refer to it by its name
    koffi.struct("LATTICE_FILETIME", {
        dwLowDateTime: "uint32_t",
        dwHighDateTime: "uint32_t",
    });
    const PROCESSENTRY32W = koffi.struct("LATTICE_PROCESSENTRY32W", {
        dwSize: "uint32_t",
        cntUsage: "uint32_t",
        th32ProcessID: "uint32_t",
        th32DefaultHeapID: "uintptr_t",
        th32ModuleID: "uint32_t",
        cntThreads: "uint32_t",
        th32ParentProcessID: "uint32_t",
        pcPriClassBase: "int32_t",
        dwFlags: "uint32_t",
        szExeFile: koffi.array("char16_t", 260, "String"),
    });

    // Handles and window handles are pointer-sized integers: no pointer objects to keep track of
    const getWindowThreadProcessId = user32.func(
        "uint32_t __stdcall GetWindowThreadProcessId(intptr_t hWnd, _Out_ uint32_t *lpdwProcessId)",
    );
    const findWindowExW = user32.func(
        "intptr_t __stdcall FindWindowExW(intptr_t hWndParent, intptr_t hWndChildAfter, const char16_t *lpszClass, const char16_t *lpszWindow)",
    );
    const openProcess = kernel32.func(
        "intptr_t __stdcall OpenProcess(uint32_t dwDesiredAccess, bool bInheritHandle, uint32_t dwProcessId)",
    );
    const closeHandle = kernel32.func("bool __stdcall CloseHandle(intptr_t hObject)");
    const queryFullProcessImageNameW = kernel32.func(
        "bool __stdcall QueryFullProcessImageNameW(intptr_t hProcess, uint32_t dwFlags, void *lpExeName, _Inout_ uint32_t *lpdwSize)",
    );
    const getProcessTimes = kernel32.func(
        "bool __stdcall GetProcessTimes(intptr_t hProcess, _Out_ LATTICE_FILETIME *lpCreationTime, _Out_ LATTICE_FILETIME *lpExitTime, _Out_ LATTICE_FILETIME *lpKernelTime, _Out_ LATTICE_FILETIME *lpUserTime)",
    );
    const createToolhelp32Snapshot = kernel32.func(
        "intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t dwFlags, uint32_t th32ProcessID)",
    );
    const process32FirstW = kernel32.func(
        "bool __stdcall Process32FirstW(intptr_t hSnapshot, _Inout_ LATTICE_PROCESSENTRY32W *lppe)",
    );
    const process32NextW = kernel32.func(
        "bool __stdcall Process32NextW(intptr_t hSnapshot, _Inout_ LATTICE_PROCESSENTRY32W *lppe)",
    );

    const withProcess = <T>(pid: number, query: (handle: number) => T | undefined): T | undefined => {
        const handle = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) as number;
        if (!handle) return undefined;
        try {
            return query(handle);
        } finally {
            closeHandle(handle);
        }
    };
    const windowProcessId = (hwnd: number): number | undefined => {
        const pid = [0];
        const thread = getWindowThreadProcessId(hwnd, pid) as number;
        return thread && pid[0] ? pid[0] : undefined;
    };

    return {
        windowProcessId,
        coreWindowProcessId: (hwnd) => {
            // The CoreWindow is a child of the frame; Chromium looks through all descendants, but a
            // Store app's frame holds it directly
            const core = findWindowExW(hwnd, 0, CORE_WINDOW_CLASS, null) as number;
            return core ? windowProcessId(core) : undefined;
        },
        processes: () => {
            const snapshot = createToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) as number;
            if (!snapshot || snapshot === INVALID_HANDLE_VALUE) return [];
            const list: ProcessEntry[] = [];
            try {
                const entry: Record<string, unknown> = { dwSize: koffi.sizeof(PROCESSENTRY32W) };
                let more = process32FirstW(snapshot, entry) as boolean;
                while (more && list.length < 65_536) {
                    list.push({
                        pid: entry.th32ProcessID as number,
                        parentPid: entry.th32ParentProcessID as number,
                        exe: typeof entry.szExeFile === "string" ? entry.szExeFile : "",
                    });
                    more = process32NextW(snapshot, entry) as boolean;
                }
            } finally {
                closeHandle(snapshot);
            }
            return list;
        },
        imagePath: (pid) =>
            withProcess(pid, (handle) => {
                // Written to by the call while it runs, and read after it
                const buffer = Buffer.alloc(MAX_LONG_PATH * 2);
                const size = [MAX_LONG_PATH];
                if (!queryFullProcessImageNameW(handle, 0, buffer, size)) return undefined;
                return buffer.toString("utf16le", 0, size[0] * 2) || undefined;
            }),
        creationTime: (pid) =>
            withProcess(pid, (handle) => {
                const created: Record<string, number> = {};
                if (!getProcessTimes(handle, created, {}, {}, {})) return undefined;
                return (BigInt(created.dwHighDateTime >>> 0) << 32n) | BigInt(created.dwLowDateTime >>> 0);
            }),
    };
}
