//! The authorization of a request or of a whole collection.

use gpui_kit::component::StyledExt as _;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::list::ListState;
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AppContext as _, Context, Entity, EventEmitter, IntoElement, ParentElement as _, Render,
    Styled as _, Subscription, Window, div, px,
};
use rust_i18n::t;

use super::suggest::Suggestions;
use super::widgets::{choice, field, hint, options};
use crate::api::{AuthType, Placement, RequestAuth};
use crate::store::{Store, TabId};

struct TextField {
    input: Entity<InputState>,
    list: Entity<ListState<Suggestions>>,
    _changes: Subscription,
}

pub struct AuthEditor {
    kind: AuthType,
    placement: Placement,
    /// `None` when a collection is edited: it has nothing to inherit from.
    tab: Option<TabId>,
    token: TextField,
    username: TextField,
    password: TextField,
    key: TextField,
    value: TextField,
}

pub struct AuthChanged;

impl EventEmitter<AuthChanged> for AuthEditor {}

impl AuthEditor {
    pub fn new(
        auth: &RequestAuth,
        tab: Option<TabId>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let mut text = |value: &str, secret: bool| {
            let value = value.to_string();
            let input = cx.new(|cx| {
                InputState::new(window, cx)
                    // A reference to a variable is not a secret.
                    .masked(secret && !value.is_empty() && !value.starts_with("{{"))
                    .default_value(value)
            });
            TextField {
                list: Suggestions::attach(&input, false, window, cx),
                _changes: cx.subscribe(&input, |_, _, event, cx| {
                    if matches!(event, InputEvent::Change) {
                        cx.emit(AuthChanged);
                    }
                }),
                input,
            }
        };
        Self {
            kind: auth.kind,
            placement: auth.placement,
            tab,
            token: text(&auth.token, true),
            username: text(&auth.username, false),
            password: text(&auth.password, true),
            key: text(&auth.key, false),
            value: text(&auth.value, true),
        }
    }

    pub fn auth(&self, cx: &gpui_kit::App) -> RequestAuth {
        let text = |field: &TextField| field.input.read(cx).value().to_string();
        RequestAuth {
            kind: self.kind,
            token: text(&self.token),
            username: text(&self.username),
            password: text(&self.password),
            key: text(&self.key),
            value: text(&self.value),
            placement: self.placement,
        }
    }

    fn text(id: &'static str, label: String, field_: &TextField, secret: bool) -> impl IntoElement {
        let input = Input::new(&field_.input)
            .id(id)
            .list(&field_.list)
            .aria_label(label.clone())
            .when(secret, |input| input.mask_toggle());
        field(label, input)
    }

    /// What "Same as collection" means for this request now.
    fn inherited(&self, cx: &Context<Self>) -> String {
        let store = Store::get(cx);
        let collection = self
            .tab
            .and_then(|id| store.tab(id)?.collection_id.as_deref())
            .and_then(|id| store.collection(id));
        let Some(collection) = collection else {
            return t!("requests.auth_inherit_draft").into_owned();
        };
        match &collection.auth {
            Some(auth) if !matches!(auth.kind, AuthType::None | AuthType::Inherit) => t!(
                "requests.auth_inherit_text",
                name = collection.name,
                "type" = t!(format!("requests.auth_{}", auth.kind.key()))
            )
            .into_owned(),
            _ => t!("requests.auth_inherit_none", name = collection.name).into_owned(),
        }
    }
}

impl Render for AuthEditor {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let kinds = if self.tab.is_some() {
            AuthType::ALL
        } else {
            &AuthType::ALL[1..]
        };
        let label = |key: &str| t!(format!("requests.{key}")).into_owned();
        let has_secret = !matches!(self.kind, AuthType::Inherit | AuthType::None);
        let this = cx.entity();
        div()
            .v_flex()
            .gap_4()
            .max_w(px(560.))
            .child(div().h_flex().child(choice(
                "auth-type",
                t!("requests.auth_type"),
                options(kinds, "requests.auth_", AuthType::key),
                &self.kind,
                {
                    let this = this.clone();
                    move |kind, _, cx| {
                        this.update(cx, |this, cx| {
                            this.kind = kind;
                            cx.emit(AuthChanged);
                            cx.notify();
                        });
                    }
                },
            )))
            .map(|content| match self.kind {
                AuthType::Inherit => content.child(hint(self.inherited(cx), cx)),
                AuthType::None => content.child(hint(t!("requests.auth_none_text"), cx)),
                AuthType::Bearer => {
                    content.child(Self::text("token", label("token"), &self.token, true))
                }
                AuthType::Basic => content
                    .child(Self::text(
                        "username",
                        label("username"),
                        &self.username,
                        false,
                    ))
                    .child(Self::text(
                        "password",
                        label("password"),
                        &self.password,
                        true,
                    )),
                AuthType::ApiKey => content
                    .child(Self::text("api-key", label("key"), &self.key, false))
                    .child(Self::text("api-value", label("value"), &self.value, true))
                    .child(field(
                        t!("requests.placement"),
                        div().h_flex().child(choice(
                            "placement",
                            t!("requests.placement"),
                            options(Placement::ALL, "requests.placement_", Placement::key),
                            &self.placement,
                            move |placement, _, cx| {
                                this.update(cx, |this, cx| {
                                    this.placement = placement;
                                    cx.emit(AuthChanged);
                                    cx.notify();
                                });
                            },
                        )),
                    )),
            })
            .when(has_secret, |content| {
                content.child(hint(t!("requests.auth_hint"), cx))
            })
    }
}
