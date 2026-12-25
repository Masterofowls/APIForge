use gpui_kit::component::{StyledExt as _, WindowExt as _};
use gpui_kit::{
    App, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled as _,
    Window, div,
};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::api::{AuthType, Collection, RequestAuth};
use crate::backend;
use crate::store::Store;
use crate::ui::auth::AuthEditor;
use crate::ui::widgets::{act, dialog_buttons, hint, open_dialog, say};

struct CollectionAuth {
    id: String,
    editor: Entity<AuthEditor>,
}

pub fn open(id: &str, window: &mut Window, cx: &mut App) {
    let Some(collection) = Store::get(cx).collection(id) else {
        return;
    };
    let title = t!("collections.auth_title", name = collection.name).into_owned();
    let auth = collection.auth.clone();
    let auth = auth.unwrap_or_else(|| RequestAuth::empty(AuthType::None));
    let editor = cx.new(|cx| AuthEditor::new(&auth, None, window, cx));
    let view = cx.new(|_| CollectionAuth {
        id: id.into(),
        editor,
    });
    open_dialog(title, 520., view, window, cx);
}

impl CollectionAuth {
    fn submit(&self, window: &mut Window, cx: &mut App) {
        let auth = self.editor.read(cx).auth(cx);
        let auth = if auth.kind == AuthType::None {
            Value::Null
        } else {
            json!(auth)
        };
        let path = format!("/api/collections/{}", self.id);
        let call = backend::call(cx, move |client| {
            client.patch::<Collection>(&path, &json!({"auth": auth}))
        });
        window.close_dialog(cx);
        act(call, window, cx, |_, window, cx| {
            Store::global(cx).update(cx, |store, cx| store.refresh(cx));
            say(t!("common.saved"), window, cx);
        });
    }
}

impl Render for CollectionAuth {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let this = cx.entity();
        div()
            .v_flex()
            .gap_4()
            .child(hint(t!("collections.auth_text"), cx))
            .child(self.editor.clone())
            .child(dialog_buttons(
                t!("common.save"),
                true,
                false,
                move |window, cx| this.update(cx, |this, cx| this.submit(window, cx)),
            ))
    }
}
