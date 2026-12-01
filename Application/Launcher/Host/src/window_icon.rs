//! Crisp, theme-aware window icons on Windows.
//!
//! Tauri gives each window one icon bitmap at the system's large-icon size and uses it for both the
//! title bar and the taskbar, so Windows resamples it to each place's smaller size and the pixel-art logo
//! blurs (at 150% scaling, a 48 px bitmap is drawn at 24 px in the title bar and 36 px in the taskbar).
//! This module instead loads the executable's icon resource at exactly those sizes; Windows then takes
//! the matching frame of the multi-size `icons/icon.ico`, which `Tool/Icon.mts` renders for every size.
//!
//! The logo's dark texture vanishes against dark surfaces, so while a surface is dark this module shows
//! the dark variant instead, with a bright texture and a near-black face, which `Tool/Icon.mts` renders
//! into `icons/icon-dark.ico` and which is embedded here, choosing its frames the same way. Windows lets
//! apps and the system have different modes, so the title bar follows the window's theme and the taskbar
//! follows the system mode.

use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};

use tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID;
use tauri::{AppHandle, Manager, Runtime, Theme, WebviewWindow};
use windows_sys::Win32::Foundation::{ERROR_SUCCESS, HWND};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET, RRF_RT_REG_DWORD, RegCloseKey,
    RegGetValueW, RegNotifyChangeKeyValue, RegOpenKeyExW,
};
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateIconFromResourceEx, DestroyIcon, HICON, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTCOLOR,
    LoadImageW, SM_CXSMICON, SendMessageW, WM_SETICON,
};

/// The Windows 11 taskbar's icon size at 100% scaling, in pixels.
const TASKBAR_ICON_SIZE: u32 = 24;

/// The DPI at which Windows scaling is 100%.
const BASE_DPI: u32 = 96;

/// The dark variant of the logo: an ICO file whose frames are PNG images, one for every size that
/// `icons/icon.ico` has.
static DARK_ICON: &[u8] = include_bytes!("../icons/icon-dark.ico");

/// The icon format version that `CreateIconFromResourceEx` expects.
const ICON_FORMAT_VERSION: u32 = 0x0003_0000;

/// The per-user registry key that holds Windows' light and dark mode settings.
const PERSONALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";

/// The value under [`PERSONALIZE_KEY`] that is 0 while the taskbar and the rest of the shell are dark.
const SYSTEM_LIGHT_THEME_VALUE: &str = "SystemUsesLightTheme";

/// The icons this module created, as addresses, so that it destroys only its own icons when replacing
/// them and never the ones Tauri owns.
static CREATED_ICONS: LazyLock<Mutex<HashSet<usize>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

/// Sets the window's title-bar and taskbar icons at the exact sizes for the window's current DPI, each in
/// the variant that suits its surface's theme. Failures leave the previous icon in place.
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
    set(hwnd, ICON_SMALL, small, matches!(window.theme(), Ok(Theme::Dark)));
    if let Ok(large) = i32::try_from(large) {
        set(hwnd, ICON_BIG, large, !system_uses_light_theme());
    }
}

/// Starts a thread that reapplies every window's icons whenever Windows' mode settings change, because
/// Tauri reports changes to the app mode only, not to the system mode that the taskbar follows. Failures
/// leave the icons as they are until the next change that Tauri reports.
pub fn watch_theme<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("bedform-theme-watch".into())
        .spawn(move || {
            let subkey = wide(PERSONALIZE_KEY);
            let mut key: HKEY = std::ptr::null_mut();
            // SAFETY: `subkey` is a NUL-terminated UTF-16 string and `key` receives the opened key.
            let status =
                unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_NOTIFY, &mut key) };
            if status != ERROR_SUCCESS {
                return;
            }
            // SAFETY: `key` is open with KEY_NOTIFY; a synchronous notification needs no event and
            // returns once a value under the key changes.
            while unsafe {
                RegNotifyChangeKeyValue(key, 0, REG_NOTIFY_CHANGE_LAST_SET, std::ptr::null_mut(), 0)
            } == ERROR_SUCCESS
            {
                let handle = app.clone();
                if app
                    .run_on_main_thread(move || handle.webview_windows().values().for_each(apply))
                    .is_err()
                {
                    break;
                }
            }
            // SAFETY: `key` was opened above and is not used afterwards.
            unsafe { RegCloseKey(key) };
        });
    if let Err(error) = spawned {
        eprintln!("bedform-launcher: cannot watch the Windows theme: {error}");
    }
}

/// Returns whether Windows' system mode, which the taskbar follows, is light. It is light when the
/// setting is absent, as on Windows versions without a dark mode.
fn system_uses_light_theme() -> bool {
    let subkey = wide(PERSONALIZE_KEY);
    let value = wide(SYSTEM_LIGHT_THEME_VALUE);
    let mut data: u32 = 1;
    let mut size = u32::try_from(size_of::<u32>()).unwrap_or(4);
    // SAFETY: both names are NUL-terminated UTF-16 strings, and RRF_RT_REG_DWORD limits the data written
    // to `data` to the `size` bytes it has.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            std::ptr::from_mut(&mut data).cast(),
            &mut size,
        )
    };
    status != ERROR_SUCCESS || data != 0
}

/// Encodes `text` as a NUL-terminated UTF-16 string.
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Loads the light or dark icon at `size` pixels and sets it as the window's `kind` icon, destroying the
/// icon that it replaces when this module created that one.
fn set(hwnd: HWND, kind: u32, size: i32, dark: bool) {
    if size <= 0 {
        return;
    }
    let icon = if dark { load_dark(size) } else { load_light(size) };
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
        // SAFETY: this module created `previous`, and the window has just released it.
        unsafe { DestroyIcon(previous as _) };
    }
}

/// Loads the executable's icon resource, the light logo, at `size` pixels, or returns null.
fn load_light(size: i32) -> HICON {
    // SAFETY: a null module name returns the executable's own module, which outlives the process's windows.
    let module = unsafe { GetModuleHandleW(std::ptr::null()) };
    // SAFETY: the resource name is an integer resource identifier (MAKEINTRESOURCE), which `LoadImageW`
    // accepts in place of a string; without LR_SHARED the returned icon belongs to this module.
    unsafe {
        LoadImageW(
            module,
            usize::from(WINDOWS_APP_ICON_RESOURCE_ID) as *const u16,
            IMAGE_ICON,
            size,
            size,
            0,
        )
    }
}

/// Creates the dark logo at `size` pixels from the embedded ICO file's best frame, or returns null.
fn load_dark(size: i32) -> HICON {
    let Some(frame) = frame(DARK_ICON, size) else {
        return std::ptr::null_mut();
    };
    let Ok(length) = u32::try_from(frame.len()) else {
        return std::ptr::null_mut();
    };
    // SAFETY: `frame` is `length` bytes of PNG image data, which `CreateIconFromResourceEx` accepts as an
    // icon image; the returned icon belongs to this module.
    unsafe {
        CreateIconFromResourceEx(
            frame.as_ptr(),
            length,
            1,
            ICON_FORMAT_VERSION,
            size,
            size,
            LR_DEFAULTCOLOR,
        )
    }
}

/// Returns the image data of the ICO file's frame for `size` pixels, choosing as Windows does for icon
/// resources: the frame of exactly that size, otherwise the smallest larger frame, otherwise the largest
/// frame. Returns `None` when the file is malformed or has no frames.
fn frame(ico: &[u8], size: i32) -> Option<&[u8]> {
    let count = usize::from(u16::from_le_bytes(ico.get(4..6)?.try_into().ok()?));
    let mut best: Option<(i32, &[u8])> = None;
    for index in 0..count {
        let entry = ico.get(6 + 16 * index..6 + 16 * (index + 1))?;
        let width = match entry[0] {
            0 => 256,
            width => i32::from(width),
        };
        let length = usize::try_from(u32::from_le_bytes(entry[8..12].try_into().ok()?)).ok()?;
        let offset = usize::try_from(u32::from_le_bytes(entry[12..16].try_into().ok()?)).ok()?;
        let data = ico.get(offset..offset.checked_add(length)?)?;
        let better = match best {
            None => true,
            Some((current, _)) if current < size => width > current,
            Some((current, _)) => width >= size && width < current,
        };
        if better {
            best = Some((width, data));
        }
    }
    best.map(|(_, data)| data)
}

#[cfg(test)]
mod tests {
    use super::{DARK_ICON, frame};

    /// Returns the width that the embedded dark icon's directory gives for the frame starting with `data`.
    fn width_of(data: &[u8]) -> i32 {
        let start = data.as_ptr() as usize - DARK_ICON.as_ptr() as usize;
        let count = usize::from(u16::from_le_bytes([DARK_ICON[4], DARK_ICON[5]]));
        (0..count)
            .map(|index| &DARK_ICON[6 + 16 * index..6 + 16 * (index + 1)])
            .find(|entry| u32::from_le_bytes([entry[12], entry[13], entry[14], entry[15]]) as usize == start)
            .map(|entry| if entry[0] == 0 { 256 } else { i32::from(entry[0]) })
            .expect("the frame comes from the directory")
    }

    #[test]
    fn chooses_exact_then_larger_then_largest_frames() {
        for (size, expected) in [(16, 16), (24, 24), (36, 36), (25, 28), (100, 256), (512, 256)] {
            let data = frame(DARK_ICON, size).expect("the dark icon has frames");
            assert_eq!(width_of(data), expected, "frame for {size} px");
            assert!(data.starts_with(b"\x89PNG"), "frame for {size} px is a PNG image");
        }
    }

    #[test]
    fn rejects_malformed_files() {
        assert!(frame(&[], 16).is_none());
        assert!(frame(&DARK_ICON[..6 + 8], 16).is_none());
        assert!(frame(&[0, 0, 1, 0, 0, 0], 16).is_none());
    }
}
