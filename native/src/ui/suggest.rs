//! Suggestions while typing: variables of the environment after `{{`, header
//! names, and GraphQL fields.

use std::cell::RefCell;
use std::rc::Rc;

use anyhow::Result;
use gpui_kit::component::input::{CompletionProvider, EditorState, InputState, Rope, RopeExt as _};
use gpui_kit::component::list::{ListDelegate, ListItem, ListState};
use gpui_kit::component::{ActiveTheme as _, IndexPath, StyledExt as _};
use gpui_kit::{
    App, AppContext as _, Context, Entity, ParentElement as _, Styled as _, Task, Window, div,
};
use lsp_types::{
    CompletionContext, CompletionItem, CompletionItemKind, CompletionResponse, CompletionTextEdit,
    Documentation, TextEdit,
};

use crate::graphql::Schema;
use crate::spec::HEADER_NAMES;
use crate::store::Store;

const LIMIT: usize = 12;

/// The start of the variable name that the cursor is in: `{{ho|` gives `ho`.
fn open_variable(before: &str) -> Option<&str> {
    let start = before.rfind("{{")? + 2;
    let name = before[start..].trim_start();
    name.chars()
        .all(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '-'))
        .then_some(name)
}

/// Where the variable ends: the brackets may be there already.
fn variable_end(after: &str) -> usize {
    let name = after
        .find(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '.' | '-')))
        .unwrap_or(after.len());
    let rest = &after[name..];
    let spaces = rest.len() - rest.trim_start_matches(' ').len();
    let brackets = rest[spaces..].chars().take(2).take_while(|c| *c == '}');
    match brackets.count() {
        0 => name,
        count => name + spaces + count,
    }
}

fn matching_variables(typed: &str, cx: &App) -> Vec<(String, String)> {
    let typed = typed.to_lowercase();
    let mut variables = Store::get(cx).variables();
    variables.retain(|(name, _)| name.to_lowercase().contains(&typed));
    variables
}

/// The popup under a single-line field.
pub struct Suggestions {
    input: Entity<InputState>,
    headers: bool,
    /// The text to put, and what it means.
    items: Vec<(String, String)>,
    selected: Option<usize>,
}

impl Suggestions {
    pub fn attach(
        input: &Entity<InputState>,
        headers: bool,
        window: &mut Window,
        cx: &mut App,
    ) -> Entity<ListState<Self>> {
        let input = input.clone();
        cx.new(|cx| {
            ListState::new(
                Self {
                    input,
                    headers,
                    items: Vec::new(),
                    selected: None,
                },
                window,
                cx,
            )
        })
    }
}

impl ListDelegate for Suggestions {
    type Item = ListItem;

    fn perform_search(
        &mut self,
        _: &str,
        _: &mut Window,
        cx: &mut Context<ListState<Self>>,
    ) -> Task<()> {
        let input = self.input.read(cx);
        let (value, cursor) = (input.value(), input.cursor());
        let before = value.get(..cursor).unwrap_or_default();
        self.items = if let Some(typed) = open_variable(before) {
            matching_variables(typed, cx)
        } else if self.headers && !value.is_empty() {
            let typed = value.to_lowercase();
            HEADER_NAMES
                .iter()
                .filter(|name| {
                    let name = name.to_lowercase();
                    name.contains(&typed) && name != typed
                })
                .map(|name| ((*name).into(), String::new()))
                .collect()
        } else {
            Vec::new()
        };
        self.items.truncate(LIMIT);
        self.selected = None;
        cx.notify();
        Task::ready(())
    }

    fn items_count(&self, _: usize, _: &App) -> usize {
        self.items.len()
    }

    fn render_item(
        &mut self,
        index: IndexPath,
        _: &mut Window,
        cx: &mut Context<ListState<Self>>,
    ) -> Option<Self::Item> {
        let (name, hint) = self.items.get(index.row)?;
        Some(
            ListItem::new(index.row)
                .selected(self.selected == Some(index.row))
                .child(
                    div()
                        .h_flex()
                        .gap_3()
                        .child(div().child(name.clone()))
                        .child(
                            div()
                                .min_w_0()
                                .truncate()
                                .text_color(cx.theme().muted_foreground)
                                .child(hint.clone()),
                        ),
                ),
        )
    }

    fn set_selected_index(
        &mut self,
        index: Option<IndexPath>,
        _: &mut Window,
        cx: &mut Context<ListState<Self>>,
    ) {
        self.selected = index.map(|index| index.row);
        cx.notify();
    }

    fn confirm(&mut self, _: bool, window: &mut Window, cx: &mut Context<ListState<Self>>) {
        let Some((name, _)) = self.selected.and_then(|index| self.items.get(index)) else {
            return;
        };
        let name = name.clone();
        self.input.update(cx, |input, cx| {
            let (value, cursor) = (input.value(), input.cursor());
            let (before, after) = value.split_at_checked(cursor).unwrap_or((&value, ""));
            let (text, cursor) = match before.rfind("{{") {
                Some(start) if open_variable(before).is_some() => {
                    let head = format!("{}{{{{{name}}}}}", &before[..start]);
                    (
                        format!("{head}{}", &after[variable_end(after)..]),
                        head.len(),
                    )
                }
                _ => (name.clone(), name.len()),
            };
            input.set_value(text, window, cx);
            input.set_selected_range(cursor..cursor, cx);
        });
    }
}

pub type SharedSchema = Rc<RefCell<Option<Schema>>>;

/// Suggestions of the code editors.
struct EditorSuggestions {
    schema: Option<SharedSchema>,
}

pub fn install(state: &mut EditorState, schema: Option<SharedSchema>) {
    state.lsp_mut().completion_provider = Some(Rc::new(EditorSuggestions { schema }));
}

impl CompletionProvider for EditorSuggestions {
    fn completions(
        &self,
        text: &Rope,
        offset: usize,
        _: CompletionContext,
        _: &mut Window,
        cx: &mut App,
    ) -> Task<Result<CompletionResponse>> {
        let source = text.to_string();
        let (before, after) = source.split_at_checked(offset).unwrap_or((&source, ""));
        let edit = |start: usize, end: usize, new_text: String| {
            Some(CompletionTextEdit::Edit(TextEdit {
                range: lsp_types::Range {
                    start: text.offset_to_position(start),
                    end: text.offset_to_position(end),
                },
                new_text,
            }))
        };
        let items = if let Some(typed) = open_variable(before) {
            let start = before.rfind("{{").unwrap_or(offset);
            let end = offset + variable_end(after);
            matching_variables(typed, cx)
                .into_iter()
                .take(LIMIT)
                .map(|(name, hint)| CompletionItem {
                    text_edit: edit(start, end, format!("{{{{{name}}}}}")),
                    label: name,
                    filter_text: Some(typed.into()),
                    kind: Some(CompletionItemKind::VARIABLE),
                    detail: Some(hint),
                    ..CompletionItem::default()
                })
                .collect()
        } else if let Some(schema) = &self.schema
            && let Some(schema) = &*schema.borrow()
        {
            let start = before
                .rfind(|c: char| !c.is_alphanumeric() && c != '_')
                .map_or(0, |index| {
                    index + before[index..].chars().next().map_or(0, char::len_utf8)
                });
            let typed = before[start..].to_lowercase();
            schema
                .suggest(&before[..start])
                .into_iter()
                .filter(|item| {
                    let name = item.name.to_lowercase();
                    name.contains(&typed) && name != typed
                })
                .map(|item| CompletionItem {
                    text_edit: edit(start, offset, item.name.clone()),
                    label: item.name,
                    filter_text: Some(before[start..].into()),
                    kind: Some(CompletionItemKind::FIELD),
                    detail: Some(item.detail),
                    documentation: item.description.map(Documentation::String),
                    ..CompletionItem::default()
                })
                .collect()
        } else {
            Vec::new()
        };
        Task::ready(Ok(CompletionResponse::Array(items)))
    }

    fn is_completion_trigger(&self, _: usize, new_text: &str, _: &mut App) -> bool {
        new_text.chars().count() == 1
            && new_text
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '{' | '(' | ':' | ' '))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_variable_is_found_around_the_cursor() {
        assert_eq!(open_variable("https://{{ho"), Some("ho"));
        assert_eq!(open_variable("{{"), Some(""));
        assert_eq!(open_variable("{{host}}/"), None);
        assert_eq!(open_variable("{\"a\": {\"b\": 1"), None);
        assert_eq!(variable_end("}}/a"), 2);
        assert_eq!(variable_end("st }}/a"), 5);
        assert_eq!(variable_end("/a"), 0);
        assert_eq!(variable_end(""), 0);
    }
}
