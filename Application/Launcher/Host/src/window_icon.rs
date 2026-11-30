//! Crisp window icons on Windows.
//!
//! Tauri gives each window one icon bitmap at the system's large-icon size and uses it for both the
//! title bar and the taskbar, so Windows resamples it to each place's smaller size and the pixel-art logo
//! blurs (at 150% scaling, a 48 px bitmap is drawn at 24 px in the title bar and 36 px in the taskbar).
//! This module instead loads the executable's icon resource at exactly those sizes; Windows then takes
//! the matching frame of the multi-size `icons/icon.ico`, which `Tool/Icon.mts` renders for every size.

use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};

use tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID;
use tauri::{Runtime, WebviewWindow};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, ICON_BIG, ICON_SMALL, IMAGE_ICON, LoadImageW, SM_CXSMICON, SendMessageW, WM_SETICON,
};

/// The Windows 11 taskbar's icon size at 100% scaling, in pixels.
const TASKBAR_ICON_SIZE: u32 = 24;

/// The DPI at which Windows scaling is 100%.
const BASE_DPI: u32 = 96;

/// The icons this module created, as addresses, so that it destroys only its own icons when replacing
/// them and never the ones Tauri owns.
static CREATED_ICONS: LazyLock<Mutex<HashSet<usize>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

/// Sets the window's title-bar and taskbar icons from the executable's icon resource at the exact sizes
/// for the window's current DPI. Failures leave Tauri's icon in place.
pub fn apply<R: Runtime>(window: &WebviewWindow<R>) {
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let hwnd: HWND = handle.0;
    // SAFETY: `hwnd` is the live window that Tauri just returned.
    let dpi = unsafe { GetDpiForWindow(hwnd) };
    if dpi == 0 {
        return;
    }
    // SAFETY: `GetSystemMetricsForDpi` only reads system metrics.
    let small = unsafe { GetSystemMetricsForDpi(SM_CXSMICON, dpi) };
    let large = (TASKBAR_ICON_SIZE * dpi + BASE_DPI / 2) / BASE_DPI;
    set(hwnd, ICON_SMALL, small);
    if let Ok(large) = i32::try_from(large) {
        set(hwnd, ICON_BIG, large);
    }
}

/// Loads the icon resource at `size` pixels and sets it as the window's `kind` icon, destroying the icon
/// that it replaces when this module created that one.
fn set(hwnd: HWND, kind: u32, size: i32) {
    if size <= 0 {
        return;
    }
    // SAFETY: a null module name returns the executable's own module, which outlives the process's windows.
    let module = unsafe { GetModuleHandleW(std::ptr::null()) };
    // SAFETY: the resource name is an integer resource identifier (MAKEINTRESOURCE), which `LoadImageW`
    // accepts in place of a string; without LR_SHARED the returned icon belongs to this module.
    let icon = unsafe {
        LoadImageW(
            module,
            usize::from(WINDOWS_APP_ICON_RESOURCE_ID) as *const u16,
            IMAGE_ICON,
            size,
            size,
            0,
        )
    };
    if icon.is_null() {
        return;
    }
    let mut created = CREATED_ICONS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    created.insert(icon as usize);
    // SAFETY: `hwnd` is a live window; WM_SETICON takes the icon kind and handle and returns the previous
    // icon, which the window no longer uses.
    let previous = unsafe { SendMessageW(hwnd, WM_SETICON, kind as usize, icon as isize) };
    if previous != 0 && created.remove(&(previous as usize)) {
        // SAFETY: this module created `previous` with `LoadImageW`, and the window has just released it.
        unsafe { DestroyIcon(previous as _) };
    }
}
