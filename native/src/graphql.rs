//! What a GraphQL server can answer: reads its schema and tells which names
//! fit at the cursor. It does not check the query.

use std::collections::HashMap;

use serde::Deserialize;

pub const INTROSPECTION: &str = "query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      fields(includeDeprecated: true) {
        name
        description
        args { name description type { ...TypeRef } }
        type { ...TypeRef }
      }
      enumValues(includeDeprecated: true) { name description }
    }
  }
}

fragment TypeRef on __Type {
  kind
  name
  ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }
}";

#[derive(Deserialize)]
struct Named {
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TypeRef {
    kind: String,
    name: Option<String>,
    of_type: Option<Box<TypeRef>>,
}

impl TypeRef {
    fn base(&self) -> &str {
        match &self.of_type {
            Some(inner) => inner.base(),
            None => self.name.as_deref().unwrap_or_default(),
        }
    }

    fn text(&self) -> String {
        match (&self.of_type, self.kind.as_str()) {
            (Some(inner), "NON_NULL") => format!("{}!", inner.text()),
            (Some(inner), _) => format!("[{}]", inner.text()),
            (None, _) => self.name.clone().unwrap_or_default(),
        }
    }
}

#[derive(Deserialize)]
struct Argument {
    name: String,
    description: Option<String>,
    #[serde(rename = "type")]
    kind: TypeRef,
}

#[derive(Deserialize)]
struct Field {
    name: String,
    description: Option<String>,
    #[serde(default)]
    args: Vec<Argument>,
    #[serde(rename = "type")]
    kind: TypeRef,
}

#[derive(Deserialize)]
struct EnumValue {
    name: String,
    description: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Type {
    kind: String,
    name: String,
    fields: Option<Vec<Field>>,
    enum_values: Option<Vec<EnumValue>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    query_type: Named,
    mutation_type: Option<Named>,
    subscription_type: Option<Named>,
    types: Vec<Type>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Suggestion {
    pub name: String,
    pub detail: String,
    pub description: Option<String>,
}

pub struct Schema {
    query: String,
    mutation: Option<String>,
    subscription: Option<String>,
    types: HashMap<String, Type>,
}

/// What stands before the cursor.
#[derive(Default)]
struct Position<'a> {
    /// The type of every open selection; `None` when the schema does not know it.
    selections: Vec<Option<&'a str>>,
    /// The type that the next `{` opens.
    next: Option<&'a str>,
    field: Option<&'a Field>,
    /// The last argument name while its value is expected.
    argument: Option<&'a Argument>,
    /// Open `(`, `[`, and `{` inside arguments.
    depth: usize,
    after_on: bool,
}

impl Schema {
    /// Reads the answer to [`INTROSPECTION`].
    pub fn parse(answer: &str) -> Option<Self> {
        #[derive(Deserialize)]
        struct Data {
            #[serde(rename = "__schema")]
            schema: Source,
        }
        #[derive(Deserialize)]
        struct Answer {
            data: Data,
        }
        let source = serde_json::from_str::<Answer>(answer).ok()?.data.schema;
        Some(Self {
            query: source.query_type.name,
            mutation: source.mutation_type.map(|item| item.name),
            subscription: source.subscription_type.map(|item| item.name),
            types: source
                .types
                .into_iter()
                .map(|item| (item.name.clone(), item))
                .collect(),
        })
    }

    /// The names that fit after `before`, which ends where the typed name starts.
    pub fn suggest(&self, before: &str) -> Vec<Suggestion> {
        let position = self.read(before);
        let plain = |name: &str| Suggestion {
            name: name.into(),
            detail: String::new(),
            description: None,
        };
        if position.after_on {
            let mut names: Vec<_> = self
                .types
                .values()
                .filter(|item| matches!(item.kind.as_str(), "OBJECT" | "INTERFACE" | "UNION"))
                .filter(|item| !item.name.starts_with("__"))
                .map(|item| plain(&item.name))
                .collect();
            names.sort_by(|left, right| left.name.cmp(&right.name));
            return names;
        }
        if position.depth > 0 {
            return position.arguments(self);
        }
        let Some(selection) = position.selections.last() else {
            return ["query", "mutation", "subscription", "fragment"]
                .map(plain)
                .into();
        };
        let fields = selection
            .and_then(|name| self.types.get(name))
            .and_then(|item| item.fields.as_deref())
            .unwrap_or_default();
        let mut names: Vec<_> = fields
            .iter()
            .map(|field| Suggestion {
                name: field.name.clone(),
                detail: field.kind.text(),
                description: field.description.clone(),
            })
            .collect();
        if selection.is_some() {
            names.push(plain("__typename"));
        }
        names
    }

    fn field(&self, owner: Option<&str>, name: &str) -> Option<&Field> {
        let fields = self.types.get(owner?)?.fields.as_ref()?;
        fields.iter().find(|field| field.name == name)
    }

    fn known(&self, name: &str) -> Option<&str> {
        self.types.get(name).map(|item| item.name.as_str())
    }

    fn read(&self, before: &str) -> Position<'_> {
        let mut at = Position::default();
        let mut spread = false;
        let mut directive = false;
        let mut variable = false;
        let mut fragment = false;
        for token in tokens(before) {
            let name = token
                .chars()
                .next()
                .is_some_and(|first| first.is_alphabetic() || first == '_');
            if !name {
                match token {
                    "(" | "[" => at.depth += 1,
                    "{" if at.depth > 0 => at.depth += 1,
                    ")" | "]" => at.depth = at.depth.saturating_sub(1),
                    "}" if at.depth > 0 => at.depth -= 1,
                    "{" => {
                        if at.selections.is_empty() && at.next.is_none() && !fragment {
                            at.next = Some(&self.query);
                        }
                        let next = at.next.take();
                        at.selections.push(next);
                        fragment = false;
                    }
                    "}" => {
                        at.selections.pop();
                        at.next = None;
                    }
                    _ => {}
                }
                // An inline fragment without a condition keeps the type.
                if token == "..." {
                    at.next = at.selections.last().copied().flatten();
                }
                spread = token == "...";
                directive = token == "@";
                variable = token == "$";
                at.after_on = false;
                if token != ":" {
                    at.argument = None;
                }
                continue;
            }
            if directive || variable {
                (directive, variable) = (false, false);
                at.argument = None;
                continue;
            }
            if at.after_on {
                at.next = self.known(token);
                at.after_on = false;
                continue;
            }
            if token == "on" && (spread || fragment) {
                at.after_on = true;
                spread = false;
                continue;
            }
            if at.depth > 0 {
                let arguments = at.field.map(|field| field.args.as_slice());
                at.argument = arguments
                    .unwrap_or_default()
                    .iter()
                    .find(|argument| at.depth == 1 && argument.name == token);
                continue;
            }
            if at.selections.is_empty() {
                match token {
                    "query" => at.next = Some(&self.query),
                    "mutation" => at.next = self.mutation.as_deref(),
                    "subscription" => at.next = self.subscription.as_deref(),
                    "fragment" => fragment = true,
                    _ => {}
                }
                continue;
            }
            if spread {
                spread = false;
                continue;
            }
            at.field = self.field(at.selections.last().copied().flatten(), token);
            at.next = at.field.map(|field| field.kind.base());
        }
        at
    }
}

impl Position<'_> {
    fn arguments(&self, schema: &Schema) -> Vec<Suggestion> {
        if let Some(argument) = self.argument {
            let base = argument.kind.base();
            if base == "Boolean" {
                return ["true", "false"]
                    .map(|name| Suggestion {
                        name: name.into(),
                        detail: base.into(),
                        description: None,
                    })
                    .into();
            }
            let values = schema
                .types
                .get(base)
                .and_then(|item| item.enum_values.as_deref());
            return values
                .unwrap_or_default()
                .iter()
                .map(|value| Suggestion {
                    name: value.name.clone(),
                    detail: base.into(),
                    description: value.description.clone(),
                })
                .collect();
        }
        if self.depth > 1 || self.selections.is_empty() {
            return Vec::new();
        }
        let arguments = self.field.map(|field| field.args.as_slice());
        arguments
            .unwrap_or_default()
            .iter()
            .map(|argument| Suggestion {
                name: argument.name.clone(),
                detail: argument.kind.text(),
                description: argument.description.clone(),
            })
            .collect()
    }
}

/// Names, `...`, and single signs; strings, numbers, and comments are left out.
fn tokens(source: &str) -> Vec<&str> {
    let mut tokens = Vec::new();
    let mut rest = source;
    while let Some(first) = rest.chars().next() {
        let length = if first == '#' {
            rest.find('\n').unwrap_or(rest.len())
        } else if let Some(text) = rest.strip_prefix("\"\"\"") {
            text.find("\"\"\"").map_or(rest.len(), |end| end + 6)
        } else if first == '"' {
            string_length(rest)
        } else if first.is_alphanumeric() || first == '_' {
            let end = rest.find(|c: char| !c.is_alphanumeric() && c != '_');
            let end = end.unwrap_or(rest.len());
            tokens.push(&rest[..end]);
            end
        } else if rest.starts_with("...") {
            tokens.push(&rest[..3]);
            3
        } else {
            if !first.is_whitespace() && first != ',' {
                tokens.push(&rest[..first.len_utf8()]);
            }
            first.len_utf8()
        };
        rest = &rest[length..];
    }
    tokens
}

fn string_length(source: &str) -> usize {
    let mut escaped = false;
    for (index, character) in source.char_indices().skip(1) {
        match character {
            _ if escaped => escaped = false,
            '\\' => escaped = true,
            '"' => return index + 1,
            _ => {}
        }
    }
    source.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn schema() -> Schema {
        let named = |kind: &str, name: &str| serde_json::json!({"kind": kind, "name": name});
        let answer = serde_json::json!({"data": {"__schema": {
            "queryType": {"name": "Query"},
            "types": [
                {"kind": "OBJECT", "name": "Query", "fields": [{
                    "name": "country",
                    "description": "One country",
                    "args": [
                        {"name": "code", "type": {"kind": "NON_NULL", "ofType": named("SCALAR", "ID")}},
                        {"name": "sort", "type": named("ENUM", "Sort")}
                    ],
                    "type": {"kind": "LIST", "ofType": named("OBJECT", "Country")}
                }]},
                {"kind": "OBJECT", "name": "Country", "fields": [
                    {"name": "name", "type": named("SCALAR", "String")},
                    {"name": "capital", "type": named("SCALAR", "String")}
                ]},
                {"kind": "ENUM", "name": "Sort", "enumValues": [{"name": "ASC"}, {"name": "DESC"}]}
            ]
        }}});
        Schema::parse(&answer.to_string()).unwrap()
    }

    fn names(before: &str) -> Vec<String> {
        let suggestions = schema().suggest(before);
        suggestions.into_iter().map(|item| item.name).collect()
    }

    #[test]
    fn fields_follow_the_selection() {
        assert_eq!(names("{ "), ["country", "__typename"]);
        assert_eq!(names("query Q($c: ID!) { "), ["country", "__typename"]);
        let country = ["name", "capital", "__typename"];
        assert_eq!(names("{ country(code: \"{\") { "), country);
        assert_eq!(names("{ x: country { name # }\n "), country);
        assert_eq!(names("{ country { name } "), ["country", "__typename"]);
        assert_eq!(names("fragment F on Country { "), country);
        assert_eq!(names("{ ... on Country { "), country);
        assert!(names("{ unknown { ").is_empty());
    }

    #[test]
    fn arguments_and_their_values() {
        assert_eq!(names("{ country("), ["code", "sort"]);
        assert_eq!(names("{ country(sort: "), ["ASC", "DESC"]);
        assert_eq!(names("{ country(sort: ASC, "), ["code", "sort"]);
        assert!(names("{ country(code: {").is_empty());
        assert_eq!(schema().suggest("{ country(")[0].detail, "ID!");
    }

    #[test]
    fn the_start_and_types() {
        assert_eq!(names("")[0], "query");
        assert_eq!(names("fragment F on "), ["Country", "Query"]);
        assert!(Schema::parse(r#"{"errors": []}"#).is_none());
    }
}
