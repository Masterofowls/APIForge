//! Progress on the taskbar button.

use gpui_kit::Window;

/// Percent of the work done; `None` removes the bar.
#[cfg(windows)]
pub fn show_progress(percent: Option<f32>, window: &Window) {
    use raw_window_handle::RawWindowHandle;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
    use windows::Win32::UI::Shell::{ITaskbarList3, TBPF_NOPROGRESS, TaskbarList};

    let Ok(RawWindowHandle::Win32(handle)) =
        raw_window_handle::HasWindowHandle::window_handle(window).map(|handle| handle.as_raw())
    else {
        return;
    };
    let window = HWND(handle.hwnd.get() as *mut _);
    // SAFETY: the handle belongs to the open window that was passed in, and
    // GPUI has initialized COM on this thread.
    let result = unsafe {
        CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER).and_then(
            |taskbar| match percent {
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                Some(percent) => {
                    taskbar.SetProgressValue(window, percent.clamp(0., 100.) as u64, 100)
                }
                None => taskbar.SetProgressState(window, TBPF_NOPROGRESS),
            },
        )
    };
    if let Err(error) = result {
        log::warn!("taskbar progress is not available: {error}");
    }
}

#[cfg(not(windows))]
pub fn show_progress(_: Option<f32>, _: &Window) {}
