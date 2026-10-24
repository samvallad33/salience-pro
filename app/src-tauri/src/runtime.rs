//! Native-only composition; the renderer cannot invoke the tray or filesystem.
use salience_core::{FixtureReader, shell::allowed_origin};
use tauri::{
    Manager, WebviewUrl, WebviewWindowBuilder,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};

pub fn run() {
    let fixture = std::env::args().any(|arg| arg == "--fixture");
    let mut context = tauri::generate_context!();
    if let Some(root) = std::env::var_os("SALIENCE_APP_ROOT") {
        let path = std::path::PathBuf::from(root);
        assert!(path.is_absolute(), "SALIENCE_APP_ROOT must be absolute");
        context.config_mut().app.app_directories_override =
            Some(tauri::utils::config::AppDirectoriesOverride::Root(path));
    }
    let reader = FixtureReader::recorded_maya()
        .expect("reviewed Maya fixture")
        .with_shell(fixture);
    crate::configure(tauri::Builder::default(), reader)
        .setup(move |app| {
            let state_root = app.path().app_local_data_dir()?;
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Salience Pro · Local preview")
                    .inner_size(1440.0, 1000.0)
                    .min_inner_size(900.0, 650.0)
                    .data_directory(state_root.join("webview"))
                    .incognito(true)
                    .on_navigation(|url| {
                        allowed_origin(url.scheme(), url.host_str(), url.port(), cfg!(dev))
                            && url.username().is_empty()
                            && url.password().is_none()
                    })
                    .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                    .build()?;
            window.set_focus()?;
            let status = MenuItem::with_id(
                app,
                "status",
                if fixture {
                    "Fixture: 1 recorded stop · permits unknown"
                } else {
                    "Operator not connected"
                },
                false,
                None::<&str>,
            )?;
            let show = MenuItem::with_id(app, "show", "Open Salience Pro", true, None::<&str>)?;
            let review = MenuItem::with_id(app, "review", "Memory Review", fixture, None::<&str>)?;
            let stops =
                MenuItem::with_id(app, "stops", "Review recorded stop", fixture, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Salience Pro", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&status, &show, &review, &stops, &quit])?;
            TrayIconBuilder::with_id("salience-tray")
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/icon.png"
                ))?)
                .tooltip("Salience Pro · read-only local preview")
                .title(if fixture {
                    "S · 1 fixture stop"
                } else {
                    "Salience"
                })
                .menu(&menu)
                .on_menu_event(|app, event| {
                    if event.id.as_ref() == "quit" {
                        app.exit(0);
                        return;
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        let view = match event.id.as_ref() {
                            "review" => "memory-review",
                            "stops" => "permits",
                            _ => "field",
                        };
                        if let Ok(mut url) = window.url() {
                            url.set_path("/index.html");
                            url.set_query(Some(&format!("view={view}")));
                            let _ = window.navigate(url);
                        }
                        let _ = window.show();
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }
                })
                .build(app)?;
            Ok(())
        })
        .run(context)
        .expect("Salience native runtime failed");
}
