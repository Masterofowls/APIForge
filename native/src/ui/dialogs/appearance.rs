use gpui_kit::component::button::{Button, ButtonVariants as _};
use gpui_kit::component::{Icon, Selectable as _, StyledExt as _, WindowExt as _};
use gpui_kit::{
    App, AppContext as _, Context, IntoElement, ParentElement as _, Render, SharedString,
    Styled as _, Window, div,
};
use rust_i18n::t;
use serde_json::json;

use crate::api::{Collection, CollectionColor, CollectionIcon};
use crate::backend;
use crate::store::Store;
use crate::ui::widgets::{act, collection_look, dialog_buttons, field, hint, open_dialog, tr};

struct Appearance {
    id: String,
    color: Option<CollectionColor>,
    icon: Option<CollectionIcon>,
}

pub fn open(id: &str, window: &mut Window, cx: &mut App) {
    let Some(collection) = Store::get(cx).collection(id) else {
        return;
    };
    let view = Appearance {
        id: id.into(),
        color: collection.color,
        icon: collection.icon,
    };
    let view = cx.new(|_| view);
    open_dialog(t!("collections.appearance"), 440., view, window, cx);
}

impl Appearance {
    fn submit(&self, window: &mut Window, cx: &mut App) {
        let path = format!("/api/collections/{}", self.id);
        let body = json!({"color": self.color, "icon": self.icon});
        let call = backend::call(cx, move |client| client.patch::<Collection>(&path, &body));
        window.close_dialog(cx);
        act(call, window, cx, |_, _, cx| {
            Store::global(cx).update(cx, |store, cx| store.refresh(cx));
        });
    }
}

impl Render for Appearance {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let colors = CollectionColor::ALL.iter().map(|color| {
            let color = *color;
            let (shade, _) = collection_look(Some(color), None, cx);
            let label = tr(t!(format!("collections.color_{}", color.key())));
            Button::new(SharedString::from(format!("color-{}", color.key())))
                .ghost()
                .selected(self.color == Some(color))
                .accessibility_label(label.clone())
                .tooltip(label)
                .child(div().size_5().rounded_full().bg(shade))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.color = (this.color != Some(color)).then_some(color);
                    cx.notify();
                }))
        });
        let icons = CollectionIcon::ALL.iter().map(|icon| {
            let icon = *icon;
            let (shade, name) = collection_look(self.color, Some(icon), cx);
            let label = tr(t!(format!("collections.icon_{}", icon.key())));
            Button::new(SharedString::from(format!("icon-{}", icon.key())))
                .ghost()
                .selected(self.icon == Some(icon))
                .accessibility_label(label.clone())
                .tooltip(label)
                .child(Icon::new(name).text_color(shade))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.icon = (this.icon != Some(icon)).then_some(icon);
                    cx.notify();
                }))
        });
        let line = || div().h_flex().flex_wrap().gap_1();
        let this = cx.entity();
        div()
            .v_flex()
            .gap_4()
            .child(field(t!("collections.color"), line().children(colors)))
            .child(field(t!("collections.icon"), line().children(icons)))
            .child(hint(t!("collections.appearance_hint"), cx))
            .child(dialog_buttons(
                t!("common.save"),
                true,
                false,
                move |window, cx| this.update(cx, |this, cx| this.submit(window, cx)),
            ))
    }
}
