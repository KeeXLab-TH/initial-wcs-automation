use std::ffi::c_void;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;
use std::sync::OnceLock;

const WEBVIEW2_LOADER_DLL: &[u8] = include_bytes!("../x64/WebView2Loader.dll");

#[link(name = "kernel32")]
extern "system" {
    fn LoadLibraryW(lpLibFileName: *const u16) -> *mut c_void;
    fn GetProcAddress(hModule: *mut c_void, lpProcName: *const u8) -> *mut c_void;
}

static MODULE: OnceLock<usize> = OnceLock::new();

fn ensure_module() -> *mut c_void {
    let handle = *MODULE.get_or_init(|| {
        let base_dir = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("InitialGateways");
        let _ = fs::create_dir_all(&base_dir);
        let dll_path = base_dir.join("WebView2Loader.dll");

        let need_write = match fs::metadata(&dll_path) {
            Ok(m) => m.len() != WEBVIEW2_LOADER_DLL.len() as u64,
            Err(_) => true,
        };
        if need_write {
            let _ = fs::write(&dll_path, WEBVIEW2_LOADER_DLL);
        }

        let wide: Vec<u16> = dll_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let h = unsafe { LoadLibraryW(wide.as_ptr()) };
        if !h.is_null() {
            return h as usize;
        }

        // Fallback to temp_dir with unique name if locked
        let fallback = std::env::temp_dir().join("InitialGateways_WebView2Loader.dll");
        let _ = fs::write(&fallback, WEBVIEW2_LOADER_DLL);
        let wide2: Vec<u16> = fallback
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        unsafe { LoadLibraryW(wide2.as_ptr()) as usize }
    });
    handle as *mut c_void
}

pub unsafe fn get_proc(name: &'static [u8]) -> *mut c_void {
    let m = ensure_module();
    if m.is_null() {
        return std::ptr::null_mut();
    }
    GetProcAddress(m, name.as_ptr())
}
