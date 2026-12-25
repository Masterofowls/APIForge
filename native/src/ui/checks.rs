//! The conditions that every answer to a request is tested against.

use gpui_kit::assets::IconName;
use gpui_kit::component::button::Button;
use gpui_kit::component::checkbox::Checkbox;
use gpui_kit::component::input::{Input, InputEvent, InputState};
use gpui_kit::component::{Sizable as _, StyledExt as _};
use gpui_kit::prelude::FluentBuilder as _;
use gpui_kit::{
    AppContext as _, Context, Entity, EventEmitter, InteractiveElement as _, IntoElement,
    ParentElement as _, Render, Styled as _, Subscription, Window, div, px,
};
use rust_i18n::t;

use super::widgets::{choice, hint, icon_button, options, tr};
use crate::api::{Assertion, CheckType, Operator};
use crate::spec;

struct Row {
    id: u64,
    kind: CheckType,
    operator: Operator,
    enabled: bool,
    target: Entity<InputState>,
    expected: Entity<InputState>,
    _changes: [Subscription; 2],
}

pub struct Checks {
    rows: Vec<Row>,
    next: u64,
}

pub struct ChecksChanged;

impl EventEmitter<ChecksChanged> for Checks {}

impl Checks {
    pub fn new(checks: &[Assertion], window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut this = Self {
            rows: Vec::new(),
            next: 0,
        };
        for check in checks {
            this.add(check.clone(), window, cx);
        }
        this
    }

    pub fn checks(&self, cx: &Context<Self>) -> Vec<Assertion> {
        self.rows
            .iter()
            .map(|row| Assertion {
                kind: row.kind,
                target: row.target.read(cx).value().to_string(),
                operator: row.operator,
                expected: row.expected.read(cx).value().to_string(),
                enabled: row.enabled,
            })
            .collect()
    }

    fn add(&mut self, check: Assertion, window: &mut Window, cx: &mut Context<Self>) {
        self.next += 1;
        let mut text = |value: String| {
            let input = cx.new(|cx| InputState::new(window, cx).default_value(value));
            let changes = cx.subscribe(&input, |_, _, event, cx| {
                if matches!(event, InputEvent::Change) {
                    cx.emit(ChecksChanged);
                }
            });
            (input, changes)
        };
        let (target, target_changes) = text(check.target);
        let (expected, expected_changes) = text(check.expected);
        self.rows.push(Row {
            id: self.next,
            kind: check.kind,
            operator: check.operator,
            enabled: check.enabled,
            target,
            expected,
            _changes: [target_changes, expected_changes],
        });
    }

    fn change(&mut self, id: u64, cx: &mut Context<Self>, change: impl FnOnce(&mut Row)) {
        if let Some(row) = self.rows.iter_mut().find(|row| row.id == id) {
            change(row);
            // Not every condition fits every kind of value.
            if !row.kind.operators().contains(&row.operator) {
                row.operator = row.kind.operators()[0];
            }
            cx.emit(ChecksChanged);
            cx.notify();
        }
    }

    fn row(&self, index: usize, row: &Row, cx: &Context<Self>) -> impl IntoElement {
        let (id, number) = (row.id, index + 1);
        let this = cx.entity();
        let choose_kind = this.clone();
        div()
            .id(("check-row", id))
            .h_flex()
            .flex_wrap()
            .gap_1()
            .child(
                Checkbox::new(("check-enabled", id))
                    .accessibility_label(tr(t!("assertions.enable", row = number)))
                    .checked(row.enabled)
                    .on_change(cx.listener(move |this, value: &bool, _, cx| {
                        let value = *value;
                        this.change(id, cx, |row| row.enabled = value);
                    })),
            )
            .child(choice(
                ("check-type", id),
                t!("assertions.type"),
                options(CheckType::ALL, "assertions.type_", CheckType::key),
                &row.kind,
                move |kind, _, cx| {
                    choose_kind.update(cx, |this, cx| this.change(id, cx, |row| row.kind = kind));
                },
            ))
            .when(row.kind.has_target(), |line| {
                line.child(
                    div().flex_1().min_w(px(120.)).child(
                        Input::new(&row.target)
                            .id(("check-target", id))
                            .small()
                            .aria_label(tr(t!("assertions.target"))),
                    ),
                )
            })
            .child(choice(
                ("check-operator", id),
                t!("assertions.operator"),
                options(row.kind.operators(), "assertions.operator_", Operator::key),
                &row.operator,
                move |operator, _, cx| {
                    this.update(cx, |this, cx| {
                        this.change(id, cx, |row| row.operator = operator);
                    });
                },
            ))
            .when(row.operator.has_expected(), |line| {
                line.child(
                    div().flex_1().min_w(px(100.)).child(
                        Input::new(&row.expected)
                            .id(("check-expected", id))
                            .small()
                            .aria_label(tr(t!("assertions.expected"))),
                    ),
                )
            })
            .child(
                icon_button(
                    ("check-delete", id),
                    IconName::X,
                    t!("assertions.delete", row = number),
                )
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.rows.retain(|row| row.id != id);
                    cx.emit(ChecksChanged);
                    cx.notify();
                })),
            )
    }
}

impl Render for Checks {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        for row in &self.rows {
            if row.kind.has_target() {
                let example = tr(t!(format!("assertions.target_{}", row.kind.key())));
                row.target
                    .update(cx, |input, cx| input.set_placeholder(example, window, cx));
            }
        }
        let rows: Vec<_> = self
            .rows
            .iter()
            .enumerate()
            .map(|(index, row)| self.row(index, row, cx).into_any_element())
            .collect();
        div()
            .v_flex()
            .items_stretch()
            .gap_2()
            .when(rows.is_empty(), |this| {
                this.child(hint(t!("assertions.empty"), cx))
            })
            .children(rows)
            .child(
                div().h_flex().child(
                    Button::new("add-check")
                        .small()
                        .icon(IconName::Plus)
                        .label(tr(t!("assertions.add")))
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.add(spec::new_check(), window, cx);
                            cx.emit(ChecksChanged);
                            cx.notify();
                        })),
                ),
            )
    }
}
