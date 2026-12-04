use tiarun::{AppWindow, LauncherItemData};

#[test]
fn test_window_layout_and_expansion() {
    let ui_res = std::panic::catch_unwind(|| AppWindow::new());
    let ui = match ui_res {
        Ok(Ok(ui)) => ui,
        Ok(Err(e)) => {
            eprintln!("Skipping test (no graphical display available): {:?}", e);
            return;
        }
        Err(_) => {
            eprintln!("Skipping test (window backend missing in test runner)");
            return;
        }
    };

    // Initially search text is empty and not expanded
    ui.set_search_text("".into());
    ui.set_is_expanded(false);
    assert!(!ui.get_is_expanded());

    // Focus search should work without error
    ui.invoke_focus_search();

    // Typing should expand the panel
    ui.set_search_text("calc".into());
    ui.invoke_search_text_changed("calc".into());
    ui.set_is_expanded(true);
    assert!(ui.get_is_expanded());

    // Clearing search text should allow collapse
    ui.set_search_text("".into());
    ui.set_is_expanded(false);
    assert!(!ui.get_is_expanded());

    ui.set_cfg_compact_empty(true);
    assert_eq!(ui.get_launcher_width(), 680.0);
    assert_eq!(ui.get_launcher_height(), 48.0);
    assert_eq!(ui.get_launcher_radius(), 24.0);

    ui.set_is_expanded(true);
    assert_eq!(ui.get_launcher_width(), 920.0);
    assert_eq!(ui.get_launcher_radius(), 18.0);

    // The results panel height follows the result count: never shorter than
    // 4 rows, capped at the 520px panel height.
    let compact_height = ui.get_launcher_height();
    assert!(compact_height > 48.0 && compact_height < 520.0, "got {compact_height}");
    let rows = |n: usize| {
        let items: Vec<LauncherItemData> = (0..n).map(|_| LauncherItemData::default()).collect();
        std::rc::Rc::new(slint::VecModel::from(items)).into()
    };
    ui.set_has_results(true);
    ui.set_items(rows(2));
    assert_eq!(ui.get_launcher_height(), compact_height, "fewer than 4 rows keeps the minimum");
    ui.set_items(rows(6));
    assert_eq!(ui.get_launcher_height(), compact_height + 2.0 * 44.0);
    ui.set_items(rows(50));
    assert_eq!(ui.get_launcher_height(), 520.0);
    ui.set_items(rows(2));
    // Files scope keeps full height so the preview pane fits without a jump
    ui.set_active_scope("files".into());
    assert_eq!(ui.get_launcher_height(), 520.0);
    ui.set_active_scope("apps".into());
    assert_eq!(ui.get_launcher_height(), compact_height);
    // Dynamic height off (Windows): the expanded panel is always full height
    ui.set_cfg_dynamic_height(false);
    assert_eq!(ui.get_launcher_height(), 520.0);
    ui.set_cfg_dynamic_height(true);
    assert_eq!(ui.get_launcher_height(), compact_height);

    // Preview mode keeps fixed 920px width and full height
    ui.set_show_preview(true);
    assert_eq!(ui.get_launcher_width(), 920.0);
    assert_eq!(ui.get_launcher_height(), 520.0);
    ui.set_show_preview(false);
    assert_eq!(ui.get_launcher_width(), 920.0);

    ui.set_in_settings_mode(true);
    assert_eq!(ui.get_launcher_height(), 428.0);
    ui.set_in_settings_mode(false);
    ui.set_is_expanded(false);

    // Non-compact mode expands immediately even with empty query
    ui.set_cfg_compact_empty(false);
    assert_eq!(ui.get_launcher_width(), 920.0);
    assert_eq!(ui.get_launcher_height(), compact_height);
    assert_eq!(ui.get_launcher_radius(), 18.0);
    ui.set_cfg_compact_empty(true);

    // GNOME Wayland fixed geometry mode
    ui.set_cfg_fixed_width(true);
    assert_eq!(ui.get_launcher_width(), 920.0);
    assert_eq!(ui.get_launcher_height(), 520.0);
    assert_eq!(ui.get_launcher_radius(), 24.0);
    ui.set_is_expanded(true);
    assert_eq!(ui.get_launcher_height(), 520.0);
    assert_eq!(ui.get_launcher_radius(), 18.0);
    ui.set_is_expanded(false);
    ui.set_cfg_fixed_width(false);
}

#[test]
fn test_category_chips_loaded_on_startup_and_filter_results() {
    use tiarun::apps::AppCategoryFilter;
    use tiarun::config::Config;
    use tiarun::launcher::LauncherEngine;

    let engine = LauncherEngine::new(Config::default());
    let available = engine.available_categories();
    assert!(available.contains(&"Applications".to_string()));
    assert!(available.contains(&"Actions".to_string()));

    for cat in &available {
        let filter = AppCategoryFilter::from_chip_name(cat);
        let mut results = if filter == AppCategoryFilter::Actions {
            engine.search("@sys")
        } else {
            engine.search("")
        };
        if filter != AppCategoryFilter::All {
            results.retain(|(item, _)| filter.matches(item));
        }
        if filter == AppCategoryFilter::Help {
            results.extend(engine.search("?"));
        }
        assert!(
            !results.is_empty(),
            "Category '{}' in available_categories must not be empty",
            cat
        );
    }
}

#[test]
fn test_category_matching_and_untruncated_counts() {
    use tiarun::apps::AppCategoryFilter;
    use tiarun::launcher::{ItemType, LauncherItem};

    let dev_items = [
        LauncherItem::new(
            "IntelliJ IDEA".into(),
            "/opt/idea.sh".into(),
            ItemType::App,
            None,
            false,
            None,
        ),
        LauncherItem::new(
            "Visual Studio Code".into(),
            "/usr/bin/code".into(),
            ItemType::App,
            None,
            false,
            None,
        ),
        LauncherItem::new(
            "DBeaver CE".into(),
            "/usr/bin/dbeaver".into(),
            ItemType::App,
            None,
            false,
            None,
        ),
        LauncherItem::new(
            "Postman".into(),
            "/usr/bin/postman".into(),
            ItemType::App,
            None,
            false,
            None,
        ),
        LauncherItem::new(
            "Claude".into(),
            "/usr/bin/claude".into(),
            ItemType::App,
            None,
            false,
            None,
        ),
    ];

    let filter = AppCategoryFilter::Development;
    for item in &dev_items {
        assert!(
            filter.matches(item),
            "App '{}' must match Development category",
            item.name
        );
    }
}
