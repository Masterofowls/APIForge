//! Small parts that several screens use.

use std::fmt::Display;
use std::rc::Rc;

use gpui_kit::assets::IconName;
use gpui_kit::component::button::{Button, ButtonVariant, ButtonVariants as _};
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::menu::{DropdownMenu as _, PopupMenuItem};
use gpui_kit::component::notification::Notification;
use gpui_kit::component::tag::Tag;
use gpui_kit::component::{
    ActiveTheme as _, Disableable as _, Sizable as _, StyledExt as _, WindowExt as _,
};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AnyElement, App, AppContext as _, ClipboardItem, Context, Entity, Hsla,
    InteractiveElement as _, IntoElement, ParentElement as _, Render, Role, SharedString,
    StatefulInteractiveElement as _, Styled as _, Subscription, Task, Window, div, hsla, px,
};
use rust_i18n::t;

use crate::api::{CheckResult, RunStatus};
use crate::backend::ApiError;
use crate::text;

/// A translated string for an element.
pub fn tr(text: impl Display) -> SharedString {
    text.to_string().into()
}

// Actions

/// Waits for a call and then either goes on with its answer or shows the error.
pub fn act<T: 'static>(
    call: Task<Result<T, ApiError>>,
    window: &mut Window,
    cx: &mut App,
    done: impl FnOnce(T, &mut Window, &mut App) + 'static,
) {
    window
        .spawn(cx, async move |cx| {
            let result = call.await;
            let _ = cx.update(|window, cx| match result {
                Ok(answer) => done(answer, window, cx),
                Err(error) => fail(error, window, cx),
            });
        })
        .detach();
}

pub fn fail(error: impl Display, window: &mut Window, cx: &mut App) {
    window.push_notification(Notification::error(error.to_string()).autohide(false), cx);
}

pub fn say(text: impl Display, window: &mut Window, cx: &mut App) {
    window.push_notification(Notification::success(text.to_string()), cx);
}

pub fn copy(text: impl Into<String>, window: &mut Window, cx: &mut App) {
    cx.write_to_clipboard(ClipboardItem::new_string(text.into()));
    say(t!("common.copied"), window, cx);
}

/// Asks before something that cannot be undone.
pub fn confirm(
    title: impl Display,
    text: impl Display,
    action: impl Display,
    window: &mut Window,
    cx: &mut App,
    on_ok: impl Fn(&mut Window, &mut App) + 'static,
) {
    let (title, text, action) = (tr(title), tr(text), tr(action));
    let on_ok = Rc::new(on_ok);
    window.open_alert_dialog(cx, move |alert, _, _| {
        let on_ok = on_ok.clone();
        alert
            .confirm()
            .title(title.clone())
            .description(text.clone())
            .ok_text(action.clone())
            .ok_variant(ButtonVariant::Danger)
            .cancel_text(tr(t!("common.cancel")))
            .on_ok(move |_, window, cx| {
                on_ok(window, cx);
                true
            })
    });
}

/// Shows a view with its own buttons in a dialog.
pub fn open_dialog<V: Render>(
    title: impl Display,
    width: f32,
    view: Entity<V>,
    window: &mut Window,
    cx: &mut App,
) {
    let title = tr(title);
    window.open_dialog(cx, move |dialog, _, _| {
        dialog.title(title.clone()).w(px(width)).child(view.clone())
    });
}

/// The buttons at the end of a dialog.
pub fn dialog_buttons(
    action: impl Display,
    ready: bool,
    busy: bool,
    on_ok: impl Fn(&mut Window, &mut App) + 'static,
) -> impl IntoElement {
    div()
        .h_flex()
        .justify_end()
        .gap_2()
        .child(
            Button::new("cancel")
                .label(tr(t!("common.cancel")))
                .on_click(|_, window, cx| window.close_dialog(cx)),
        )
        .child(
            Button::new("ok")
                .primary()
                .label(tr(action))
                .disabled(!ready)
                .loading(busy)
                .on_click(move |_, window, cx| on_ok(window, cx)),
        )
}

type OnName = Rc<dyn Fn(String, &mut Window, &mut App)>;

struct NameDialog {
    input: Entity<InputState>,
    action: SharedString,
    on_ok: OnName,
    _submit: Subscription,
}

impl NameDialog {
    fn submit(&self, window: &mut Window, cx: &mut App) {
        let name = self.input.read(cx).value().trim().to_string();
        if !name.is_empty() {
            window.close_dialog(cx);
            (self.on_ok)(name, window, cx);
        }
    }
}

impl Render for NameDialog {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let ready = !self.input.read(cx).value().trim().is_empty();
        let this = cx.entity();
        div()
            .v_flex()
            .gap_4()
            .child(field(
                t!("common.name"),
                Input::new(&self.input)
                    .id("name")
                    .aria_label(tr(t!("common.name"))),
            ))
            .child(dialog_buttons(
                &self.action,
                ready,
                false,
                move |window, cx| this.update(cx, |this, cx| this.submit(window, cx)),
            ))
    }
}

/// Asks for a name; `on_ok` gets it without spaces around it.
pub fn ask_name(
    title: impl Display,
    value: &str,
    action: impl Display,
    window: &mut Window,
    cx: &mut App,
    on_ok: impl Fn(String, &mut Window, &mut App) + 'static,
) {
    let value = value.to_string();
    let input = cx.new(|cx| InputState::new(window, cx).default_value(value));
    let view = cx.new(|cx| NameDialog {
        action: tr(action),
        on_ok: Rc::new(on_ok),
        _submit: cx.subscribe_in(
            &input,
            window,
            |this: &mut NameDialog, _, event, window, cx| match event {
                InputEvent::PressEnter { .. } => this.submit(window, cx),
                InputEvent::Change => cx.notify(),
                _ => {}
            },
        ),
        input: input.clone(),
    });
    open_dialog(title, 420., view, window, cx);
    input.update(cx, |input, cx| {
        input.focus(window, cx);
        input.select_all(window, cx);
    });
}

// Controls

/// A button that shows the chosen option and a menu with all of them.
pub fn choice<T: Clone + PartialEq + 'static>(
    id: impl Into<gpui_kit::ElementId>,
    label: impl Display,
    options: Vec<(T, SharedString)>,
    chosen: &T,
    on_choose: impl Fn(T, &mut Window, &mut App) + 'static,
) -> AnyElement {
    let current = options
        .iter()
        .find(|(value, _)| value == chosen)
        .map(|(_, name)| name.clone())
        .unwrap_or_default();
    let chosen = chosen.clone();
    let on_choose = Rc::new(on_choose);
    Button::new(id)
        .small()
        .outline()
        .dropdown_caret(true)
        .accessibility_label(format!("{label}: {current}"))
        .label(current)
        .dropdown_menu(move |menu, _, _| {
            options.iter().fold(
                menu.max_h(px(400.)).scrollable(true),
                |menu, (value, name)| {
                    let (option, on_choose) = (value.clone(), on_choose.clone());
                    menu.item(
                        PopupMenuItem::new(name.clone())
                            .checked(*value == chosen)
                            .on_click(move |_, window, cx| {
                                on_choose(option.clone(), window, cx);
                            }),
                    )
                },
            )
        })
        .into_any_element()
}

/// Options of an API enum with names from the locale file.
pub fn options<T: Copy + 'static>(
    all: &[T],
    prefix: &str,
    key: impl Fn(T) -> &'static str,
) -> Vec<(T, SharedString)> {
    all.iter()
        .map(|item| (*item, tr(t!(format!("{prefix}{}", key(*item))))))
        .collect()
}

pub fn icon_button(
    id: impl Into<gpui_kit::ElementId>,
    icon: IconName,
    label: impl Display,
) -> Button {
    let label = tr(label);
    Button::new(id)
        .ghost()
        .small()
        .icon(icon)
        .accessibility_label(label.clone())
        .tooltip(label)
}

/// A label above a control.
pub fn field(label: impl Display, control: impl IntoElement) -> impl IntoElement {
    div()
        .v_flex()
        .gap_1()
        .child(div().text_sm().font_medium().child(tr(label)))
        .child(control)
}

pub fn hint(text: impl Display, cx: &App) -> gpui_kit::Div {
    div()
        .text_sm()
        .text_color(cx.theme().muted_foreground)
        .child(tr(text))
}

/// What a screen without content shows.
pub fn empty(
    title: impl Display,
    text: impl Display,
    action: Option<AnyElement>,
    cx: &App,
) -> impl IntoElement {
    div()
        .v_flex()
        .items_center()
        .justify_center()
        .gap_2()
        .size_full()
        .p_8()
        .child(div().text_lg().font_semibold().child(tr(title)))
        .child(hint(text, cx).max_w(px(460.)).text_center())
        .children(action.map(|action| div().pt_2().child(action)))
}

// Requests and answers

fn by_theme(light: Hsla, dark: Hsla, cx: &App) -> Hsla {
    if cx.theme().is_dark() { dark } else { light }
}

fn color(hue: f32, saturation: f32, lightness: f32) -> Hsla {
    hsla(hue / 360., saturation / 100., lightness / 100., 1.)
}

pub fn method_color(method: &str, cx: &App) -> Hsla {
    let (light, dark) = match method {
        "GET" => (color(150., 70., 25.), color(150., 50., 62.)),
        "POST" => (color(215., 75., 42.), color(213., 90., 74.)),
        "PUT" => (color(265., 55., 47.), color(265., 85., 80.)),
        "PATCH" => (color(187., 90., 24.), color(187., 60., 60.)),
        "DELETE" => (color(355., 70., 42.), color(355., 85., 75.)),
        _ => (color(200., 20., 35.), color(200., 20., 70.)),
    };
    by_theme(light, dark, cx)
}

pub fn collection_look(
    color_name: Option<crate::api::CollectionColor>,
    icon: Option<crate::api::CollectionIcon>,
    cx: &App,
) -> (Hsla, IconName) {
    use crate::api::{CollectionColor as Color, CollectionIcon as Icon};
    let color = match color_name {
        None => cx.theme().muted_foreground,
        Some(Color::Orange) => by_theme(color(24., 90., 42.), color(28., 95., 62.), cx),
        Some(Color::Red) => by_theme(color(355., 70., 46.), color(355., 85., 72.), cx),
        Some(Color::Green) => by_theme(color(140., 60., 30.), color(140., 45., 60.), cx),
        Some(Color::Teal) => by_theme(color(187., 90., 27.), color(187., 55., 58.), cx),
        Some(Color::Blue) => by_theme(color(215., 75., 45.), color(213., 90., 72.), cx),
        Some(Color::Purple) => by_theme(color(265., 55., 50.), color(265., 85., 78.), cx),
    };
    let icon = match icon {
        None | Some(Icon::Folder) => IconName::Folder,
        Some(Icon::Cart) => IconName::ShoppingCart,
        Some(Icon::User) => IconName::User,
        Some(Icon::Lock) => IconName::Lock,
        Some(Icon::Bolt) => IconName::Zap,
        Some(Icon::Database) => IconName::Database,
        Some(Icon::Cloud) => IconName::Cloud,
        Some(Icon::Star) => IconName::Star,
    };
    (color, icon)
}

pub fn method_label(method: &str, cx: &App) -> gpui_kit::Div {
    let short = match method {
        "DELETE" => "DEL",
        "OPTIONS" => "OPT",
        other => other,
    };
    div()
        .flex_none()
        .w(px(44.))
        .text_xs()
        .font_semibold()
        .text_color(method_color(method, cx))
        .child(short.to_string())
}

/// `None` and 0 mean that there was no answer.
pub fn status_color(status: Option<u16>, cx: &App) -> Hsla {
    match status.unwrap_or(0) {
        0 | 500.. => cx.theme().danger,
        400..=499 => cx.theme().warning,
        300..=399 => cx.theme().link,
        _ => cx.theme().success,
    }
}

pub fn run_tag(status: RunStatus) -> impl IntoElement {
    let tag = match status {
        RunStatus::Passed => Tag::success(),
        RunStatus::Failed => Tag::danger(),
        RunStatus::Running => Tag::info(),
        RunStatus::Cancelled | RunStatus::Interrupted => Tag::warning(),
    };
    tag.outline()
        .small()
        .child(tr(t!(format!("runs.status_{}", status.key()))))
}

pub fn header_list(headers: &[(String, String)], cx: &App) -> impl IntoElement {
    div()
        .v_flex()
        .children(headers.iter().enumerate().map(|(index, (name, value))| {
            let line = format!("{name}: {value}");
            div()
                .id(("header", index))
                .h_flex()
                .items_start()
                .gap_3()
                .px_3()
                .py_1p5()
                .border_b_1()
                .border_color(cx.theme().border)
                .text_sm()
                .group("header")
                .child(
                    div()
                        .w(px(200.))
                        .flex_none()
                        .font_medium()
                        .child(name.clone()),
                )
                .child(div().flex_1().min_w_0().child(value.clone()))
                .child(
                    icon_button(("copy-header", index), IconName::Copy, t!("common.copy"))
                        .xsmall()
                        .on_click(move |_, window, cx| copy(line.clone(), window, cx)),
                )
        }))
}

pub fn check_results(checks: &[CheckResult], cx: &App) -> impl IntoElement {
    div()
        .v_flex()
        .children(checks.iter().enumerate().map(|(index, check)| {
            let mut what = t!(format!("assertions.type_{}", check.kind.key())).into_owned();
            if !check.target.is_empty() {
                what = format!("{what} {}", check.target);
            }
            what = format!(
                "{what} {}",
                t!(format!("assertions.operator_{}", check.operator.key()))
            );
            if check.operator.has_expected() {
                what = format!("{what} {}", check.expected);
            }
            let detail = match (&check.problem, &check.actual) {
                (Some(problem), _) => {
                    let key = format!("assertions.problem_{problem}");
                    let text = t!(key);
                    // A new backend may know more problems.
                    Some(if text.contains("problem_") {
                        problem.clone()
                    } else {
                        text.into_owned()
                    })
                }
                (None, Some(actual)) if !check.passed => {
                    let short: String = actual.chars().take(300).collect();
                    Some(t!("assertions.actual", value = short).into_owned())
                }
                _ => None,
            };
            let (icon, color, state) = if check.passed {
                (
                    IconName::CircleCheck,
                    cx.theme().success,
                    t!("assertions.passed"),
                )
            } else {
                (
                    IconName::CircleX,
                    cx.theme().danger,
                    t!("assertions.failed"),
                )
            };
            div()
                .id(("check", index))
                .role(Role::ListItem)
                .aria_label(format!("{state}: {what}"))
                .h_flex()
                .items_start()
                .gap_3()
                .px_3()
                .py_2()
                .border_b_1()
                .border_color(cx.theme().border)
                .text_sm()
                .child(
                    gpui_kit::component::Icon::new(icon)
                        .mt_0p5()
                        .flex_none()
                        .text_color(color),
                )
                .child(
                    div()
                        .v_flex()
                        .flex_1()
                        .min_w_0()
                        .child(what)
                        .when_some(detail, |this, detail| this.child(hint(detail, cx))),
                )
        }))
}

/// Time, size, and other facts next to a status.
pub fn fact(label: impl Display, value: impl Display, cx: &App) -> impl IntoElement {
    div()
        .h_flex()
        .gap_1p5()
        .text_sm()
        .child(hint(label, cx))
        .child(tr(value))
}

pub fn passed_of(passed: u32, total: u32) -> String {
    t!(
        "runs.progress_value",
        passed = text::number(passed.into()),
        total = text::number(total.into())
    )
    .into_owned()
}
