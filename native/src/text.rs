//! Numbers, dates, and JSON as the user reads them.

use jiff::Timestamp;
use jiff::civil::Date;
use jiff::tz::TimeZone;

const NBSP: char = '\u{a0}';

fn is_russian() -> bool {
    &*rust_i18n::locale() == "ru"
}

pub fn number(value: u64) -> String {
    let digits = value.to_string();
    let separator = if is_russian() { NBSP } else { ',' };
    let mut text = String::new();
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            text.push(separator);
        }
        text.push(digit);
    }
    text
}

/// At most one digit after the point.
fn decimal(value: f64) -> String {
    let text = format!("{value:.1}");
    let text = text.strip_suffix(".0").unwrap_or(&text);
    if is_russian() {
        text.replace('.', ",")
    } else {
        text.into()
    }
}

fn unit(value: String, english: &str, russian: &str) -> String {
    format!(
        "{value}{NBSP}{}",
        if is_russian() { russian } else { english }
    )
}

pub fn duration(ms: f64) -> String {
    if ms.round() < 1000. {
        unit(format!("{:.0}", ms.max(0.)), "ms", "мс")
    } else {
        unit(decimal(ms / 1000.), "s", "с")
    }
}

pub fn size(bytes: u64) -> String {
    const KB: f64 = 1024.;
    let value = bytes as f64;
    if value < KB {
        unit(bytes.to_string(), "B", "Б")
    } else if value < KB * KB {
        unit(decimal(value / KB), "KB", "КБ")
    } else {
        unit(decimal(value / KB / KB), "MB", "МБ")
    }
}

pub fn percent(part: u32, total: u32) -> String {
    let value = f64::from(part) / f64::from(total.max(1)) * 100.;
    if is_russian() {
        format!("{value:.0}{NBSP}%")
    } else {
        format!("{value:.0}%")
    }
}

/// The backend sends UTC; an answer without an offset is UTC as well.
pub fn date_time(iso: &str) -> String {
    let parsed: Result<Timestamp, _> = iso.parse().or_else(|_| format!("{iso}Z").parse());
    let Ok(time) = parsed else {
        return iso.into();
    };
    let time = time.to_zoned_datetime(TimeZone::system());
    let format = if is_russian() {
        "%d.%m.%Y, %H:%M:%S"
    } else {
        "%b %-d, %Y, %-I:%M:%S %p"
    };
    time.strftime(format).to_string()
}

/// A calendar date such as 2026-12-25.
pub fn day(iso: &str) -> String {
    let Ok(date) = iso.parse::<Date>() else {
        return iso.into();
    };
    if is_russian() {
        date.strftime("%d.%m").to_string()
    } else {
        date.strftime("%b %-d").to_string()
    }
}

/// A translation that depends on the number: `<key>_one`, `_few`, `_many`, `_other`.
pub fn count(key: &str, count: u32) -> String {
    let form = match (is_russian(), count % 10, count % 100) {
        (false, ..) if count == 1 => "one",
        (false, ..) => "other",
        (true, 1, tens) if tens != 11 => "one",
        (true, 2..=4, tens) if !(12..=14).contains(&tens) => "few",
        _ => "many",
    };
    rust_i18n::t!(format!("{key}_{form}"), count = count).into_owned()
}

/// Indents JSON without reading the values, so long numbers keep every digit.
/// `None` when the text is not JSON.
pub fn format_json(source: &str) -> Option<String> {
    serde_json::from_str::<serde::de::IgnoredAny>(source).ok()?;
    let mut text = String::with_capacity(source.len() * 2);
    let mut depth = 0;
    let mut characters = source.chars().peekable();
    let new_line = |text: &mut String, depth: usize| {
        text.push('\n');
        text.extend(std::iter::repeat_n("  ", depth));
    };
    while let Some(character) = characters.next() {
        match character {
            '"' => {
                text.push('"');
                while let Some(inner) = characters.next() {
                    text.push(inner);
                    match inner {
                        '\\' => text.extend(characters.next()),
                        '"' => break,
                        _ => {}
                    }
                }
            }
            '{' | '[' => {
                text.push(character);
                while characters
                    .next_if(|next| next.is_ascii_whitespace())
                    .is_some()
                {}
                if let Some(close) = characters.next_if(|next| matches!(next, '}' | ']')) {
                    text.push(close);
                } else {
                    depth += 1;
                    new_line(&mut text, depth);
                }
            }
            '}' | ']' => {
                depth -= 1;
                new_line(&mut text, depth);
                text.push(character);
            }
            ',' => {
                text.push(',');
                new_line(&mut text, depth);
            }
            ':' => text.push_str(": "),
            space if space.is_ascii_whitespace() => {}
            other => text.push(other),
        }
    }
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The language is global, so one test checks both.
    #[test]
    fn numbers_and_plurals_follow_the_language() {
        let _guard = crate::testing::language("en");
        assert_eq!(number(1_234_567), "1,234,567");
        assert_eq!(duration(999.4), "999\u{a0}ms");
        assert_eq!(duration(999.6), "1\u{a0}s");
        assert_eq!(size(1536), "1.5\u{a0}KB");
        assert_eq!(percent(1, 3), "33%");
        assert_eq!(day("2026-12-05"), "Dec 5");
        assert!(count("requests.discard_many", 1).contains("1 request "));
        rust_i18n::set_locale("ru");
        assert_eq!(number(1_234), "1\u{a0}234");
        assert_eq!(duration(1250.), "1,2\u{a0}с");
        assert_eq!(day("2026-12-05"), "05.12");
        for (number, form) in [
            (1, "запросе"),
            (3, "запросах"),
            (11, "запросах"),
            (21, "запросе"),
        ] {
            let text = count("requests.discard_many", number);
            assert!(text.contains(form), "{number}: {text}");
        }
    }

    #[test]
    fn json_keeps_digits_strings_and_empty_groups() {
        let source = r#"{"id":12345678901234567890.10,"a":[],"b":{ },"c":[1,{"d":"x, \"{y\""}]}"#;
        let expected = "{\n  \"id\": 12345678901234567890.10,\n  \"a\": [],\n  \"b\": {},\n  \"c\": [\n    1,\n    {\n      \"d\": \"x, \\\"{y\\\"\"\n    }\n  ]\n}";
        assert_eq!(format_json(source).as_deref(), Some(expected));
        assert_eq!(format_json("{a: 1}"), None);
        assert_eq!(format_json(" 7 ").as_deref(), Some("7"));
    }

    #[test]
    fn an_unknown_date_is_shown_as_it_is() {
        assert_eq!(date_time("soon"), "soon");
        assert_ne!(
            date_time("2026-12-25T10:00:00.123456"),
            "2026-12-25T10:00:00.123456"
        );
    }
}
