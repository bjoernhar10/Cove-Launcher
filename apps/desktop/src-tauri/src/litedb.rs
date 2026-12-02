//! Reads documents out of a `LiteDB` 4 file (data file version 7), the format
//! Playnite keeps its library in (it stays on `LiteDB` 4 on purpose).
//!
//! The file is 4 KiB pages. Page 0 is the header ("** This is a `LiteDB` file **",
//! version 7). Data pages hold blocks one after another: index, the first
//! extend page (or none), length and the BSON. A document too big for its
//! block lives in a chain of extend pages instead. This walks the data pages
//! and parses the BSON; it does not write and does not read indexes, so it
//! only ever sees the documents that are in the file now.

use std::collections::{BTreeMap, BTreeSet};

const PAGE_SIZE: usize = 4096;
const PAGE_HEADER: usize = 25;
const HEADER_PAGE: u8 = 1;
const DATA_PAGE: u8 = 4;
const EXTEND_PAGE: u8 = 5;
const HEADER_INFO: &[u8] = b"** This is a LiteDB file **";
const FILE_VERSION: u8 = 7;
/// Where the encryption salt sits in the header page (all zero = no password).
const SALT: std::ops::Range<usize> = 85..101;
const NO_PAGE: u32 = u32::MAX;
/// Playnite's documents are a few KiB; anything bigger is a broken chain.
const MAX_DOCUMENT: usize = 16 * 1024 * 1024;

/// A BSON value `LiteDB` actually stores for the fields Cove reads.
#[derive(Debug, Clone, PartialEq)]
pub enum Bson {
    Bool(bool),
    Int(i64),
    String(String),
    /// A .NET `Guid`, formatted `aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee`.
    Guid(String),
    /// UTC milliseconds since the Unix epoch.
    DateTime(i64),
    Array(Vec<Bson>),
    Document(BTreeMap<String, Bson>),
    Null,
}

pub type Document = BTreeMap<String, Bson>;

/// Every document in the file, in page order. `None` when this is not an
/// unencrypted `LiteDB` 4 file (another version, a password, or no database).
pub fn documents(bytes: &[u8]) -> Option<Vec<Document>> {
    let header = bytes.get(..PAGE_SIZE)?;
    if header[4] != HEADER_PAGE
        || &header[PAGE_HEADER..PAGE_HEADER + HEADER_INFO.len()] != HEADER_INFO
        || header[PAGE_HEADER + HEADER_INFO.len()] != FILE_VERSION
        || header[SALT].iter().any(|byte| *byte != 0)
    {
        return None;
    }
    let mut docs = Vec::new();
    for page in bytes.chunks_exact(PAGE_SIZE).skip(1) {
        if page[4] != DATA_PAGE {
            continue;
        }
        for (extend, data) in blocks(page) {
            let buf = if extend == NO_PAGE {
                data.to_vec()
            } else {
                extend_data(bytes, extend)
            };
            if let Some(doc) = parse_document(&buf) {
                docs.push(doc);
            }
        }
    }
    Some(docs)
}

/// The blocks of a data page: (first extend page, inline data).
fn blocks(page: &[u8]) -> Vec<(u32, &[u8])> {
    let count = u16::from_le_bytes([page[13], page[14]]);
    let mut out = Vec::new();
    let mut at = PAGE_HEADER;
    for _ in 0..count {
        // index (u16), extend page (u32), length (u16), data
        let Some(head) = page.get(at..at + 8) else {
            break;
        };
        let extend = u32::from_le_bytes([head[2], head[3], head[4], head[5]]);
        let length = usize::from(u16::from_le_bytes([head[6], head[7]]));
        let Some(data) = page.get(at + 8..at + 8 + length) else {
            break;
        };
        out.push((extend, data));
        at += 8 + length;
    }
    out
}

/// A document's bytes from its chain of extend pages; empty when the chain is broken.
fn extend_data(bytes: &[u8], first: u32) -> Vec<u8> {
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    let mut page_id = first;
    while page_id != NO_PAGE && seen.insert(page_id) {
        let Some(page) = usize::try_from(page_id)
            .ok()
            .and_then(|id| id.checked_mul(PAGE_SIZE))
            .and_then(|start| bytes.get(start..start + PAGE_SIZE))
        else {
            return Vec::new();
        };
        let used = usize::from(u16::from_le_bytes([page[13], page[14]]));
        if page[4] != EXTEND_PAGE
            || used > PAGE_SIZE - PAGE_HEADER
            || out.len() + used > MAX_DOCUMENT
        {
            return Vec::new();
        }
        out.extend_from_slice(&page[PAGE_HEADER..PAGE_HEADER + used]);
        page_id = u32::from_le_bytes([page[9], page[10], page[11], page[12]]);
    }
    out
}

fn parse_document(bytes: &[u8]) -> Option<Document> {
    let (doc, end) = parse_doc(bytes, 0)?;
    if end == bytes.len() || bytes[end..].iter().all(|byte| *byte == 0) {
        Some(doc)
    } else {
        None
    }
}

fn parse_doc(bytes: &[u8], at: usize) -> Option<(Document, usize)> {
    let length = usize::try_from(read_i32(bytes, at)?).ok()?;
    if length < 5 || at + length > bytes.len() || bytes[at + length - 1] != 0 {
        return None;
    }
    let end = at + length - 1;
    let mut cursor = at + 4;
    let mut doc = Document::new();
    while cursor < end {
        let (key, value, next) = parse_element(bytes, cursor, end)?;
        if !matches!(value, Bson::Null) {
            doc.insert(key, value);
        }
        cursor = next;
    }
    if cursor != end {
        return None;
    }
    Some((doc, at + length))
}

fn parse_element(bytes: &[u8], at: usize, limit: usize) -> Option<(String, Bson, usize)> {
    let kind = *bytes.get(at)?;
    let (name, mut cursor) = cstring(bytes, at + 1, limit)?;
    let value = match kind {
        0x01 => {
            let value = Bson::Int(f64_to_i64(read_f64(bytes, cursor)?)?);
            cursor += 8;
            value
        }
        0x02 => {
            let length = usize::try_from(read_i32(bytes, cursor)?).ok()?;
            cursor += 4;
            if length == 0 || cursor + length > bytes.len() || bytes[cursor + length - 1] != 0 {
                return None;
            }
            let text = std::str::from_utf8(&bytes[cursor..cursor + length - 1]).ok()?;
            cursor += length;
            Bson::String(text.to_owned())
        }
        0x03 => {
            let (nested, next) = parse_doc(bytes, cursor)?;
            cursor = next;
            Bson::Document(nested)
        }
        0x04 => {
            let (items, next) = parse_array(bytes, cursor)?;
            cursor = next;
            Bson::Array(items)
        }
        0x05 => {
            let length = usize::try_from(read_i32(bytes, cursor)?).ok()?;
            cursor += 4;
            let subtype = *bytes.get(cursor)?;
            cursor += 1;
            if cursor + length > bytes.len() {
                return None;
            }
            let raw = &bytes[cursor..cursor + length];
            cursor += length;
            if subtype == 0x04 {
                Bson::Guid(guid_string(raw)?)
            } else {
                Bson::Null
            }
        }
        0x07 => {
            if cursor + 12 > bytes.len() {
                return None;
            }
            cursor += 12;
            Bson::Null
        }
        0x08 => {
            let value = Bson::Bool(*bytes.get(cursor)? != 0);
            cursor += 1;
            value
        }
        0x09 => {
            let millis = read_i64(bytes, cursor)?;
            cursor += 8;
            // .NET's DateTime.MinValue / MaxValue stand for "no date".
            if millis <= 0 || millis >= 253_402_300_800_000 {
                Bson::Null
            } else {
                Bson::DateTime(millis)
            }
        }
        0x0A | 0xFF | 0x7F => Bson::Null,
        0x10 => {
            let value = Bson::Int(i64::from(read_i32(bytes, cursor)?));
            cursor += 4;
            value
        }
        0x12 => {
            let value = Bson::Int(read_i64(bytes, cursor)?);
            cursor += 8;
            value
        }
        0x13 => {
            cursor += 16;
            Bson::Null
        }
        _ => return None,
    };
    Some((name, value, cursor))
}

fn parse_array(bytes: &[u8], at: usize) -> Option<(Vec<Bson>, usize)> {
    let (doc, end) = parse_doc(bytes, at)?;
    let mut items: Vec<(usize, Bson)> = Vec::new();
    for (key, value) in doc {
        let index = key.parse().ok()?;
        items.push((index, value));
    }
    items.sort_by_key(|(index, _)| *index);
    Some((items.into_iter().map(|(_, value)| value).collect(), end))
}

fn cstring(bytes: &[u8], at: usize, limit: usize) -> Option<(String, usize)> {
    let end = bytes[at..limit].iter().position(|byte| *byte == 0)?;
    let text = std::str::from_utf8(&bytes[at..at + end]).ok()?;
    if text.is_empty() {
        return None;
    }
    Some((text.to_owned(), at + end + 1))
}

fn guid_string(bytes: &[u8]) -> Option<String> {
    if bytes.len() != 16 {
        return None;
    }
    let a = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let b = u16::from_le_bytes([bytes[4], bytes[5]]);
    let c = u16::from_le_bytes([bytes[6], bytes[7]]);
    Some(format!(
        "{a:08x}-{b:04x}-{c:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    ))
}

fn f64_to_i64(number: f64) -> Option<i64> {
    if !number.is_finite() {
        return None;
    }
    let truncated = number.trunc();
    if (number - truncated).abs() > f64::EPSILON || !(-9.22e18..9.22e18).contains(&truncated) {
        return None;
    }
    #[allow(clippy::cast_possible_truncation)]
    Some(truncated as i64)
}

fn read_i32(bytes: &[u8], at: usize) -> Option<i32> {
    Some(i32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn read_i64(bytes: &[u8], at: usize) -> Option<i64> {
    Some(i64::from_le_bytes(bytes.get(at..at + 8)?.try_into().ok()?))
}

fn read_f64(bytes: &[u8], at: usize) -> Option<f64> {
    Some(f64::from_le_bytes(bytes.get(at..at + 8)?.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn element_string(name: &str, value: &str) -> Vec<u8> {
        let mut out = vec![0x02];
        out.extend(name.bytes());
        out.push(0);
        let length = i32::try_from(value.len() + 1).unwrap();
        out.extend(length.to_le_bytes());
        out.extend(value.bytes());
        out.push(0);
        out
    }

    fn element_i64(name: &str, value: i64) -> Vec<u8> {
        let mut out = vec![0x12];
        out.extend(name.bytes());
        out.push(0);
        out.extend(value.to_le_bytes());
        out
    }

    fn element_bool(name: &str, value: bool) -> Vec<u8> {
        let mut out = vec![0x08];
        out.extend(name.bytes());
        out.push(0);
        out.push(u8::from(value));
        out
    }

    fn document(elements: &[u8]) -> Vec<u8> {
        let length = i32::try_from(4 + elements.len() + 1).unwrap();
        let mut out = length.to_le_bytes().to_vec();
        out.extend_from_slice(elements);
        out.push(0);
        out
    }

    fn page(page_id: u32, kind: u8, next: u32, count: u16, body: &[u8]) -> Vec<u8> {
        let mut page = vec![0_u8; PAGE_SIZE];
        page[..4].copy_from_slice(&page_id.to_le_bytes());
        page[4] = kind;
        page[5..9].copy_from_slice(&NO_PAGE.to_le_bytes());
        page[9..13].copy_from_slice(&next.to_le_bytes());
        page[13..15].copy_from_slice(&count.to_le_bytes());
        page[PAGE_HEADER..PAGE_HEADER + body.len()].copy_from_slice(body);
        page
    }

    fn header() -> Vec<u8> {
        let mut body = HEADER_INFO.to_vec();
        body.push(FILE_VERSION);
        page(0, HEADER_PAGE, NO_PAGE, 0, &body)
    }

    fn block(index: u16, extend: u32, data: &[u8]) -> Vec<u8> {
        let mut out = index.to_le_bytes().to_vec();
        out.extend(extend.to_le_bytes());
        out.extend(u16::try_from(data.len()).unwrap().to_le_bytes());
        out.extend_from_slice(data);
        out
    }

    #[test]
    fn reads_inline_documents_and_extend_chains() {
        let mut small = element_string("Name", "Hades");
        small.extend(element_i64("Playtime", 5400));
        small.extend(element_bool("Favorite", true));
        let small = document(&small);
        // Bigger than one extend page, so it spans two.
        let big = document(&element_string("Name", &"x".repeat(5000)));
        let split = PAGE_SIZE - PAGE_HEADER;

        let mut data = block(0, NO_PAGE, &small);
        data.extend(block(1, 2, &[]));
        let mut file = header();
        file.extend(page(1, DATA_PAGE, NO_PAGE, 2, &data));
        file.extend(page(
            2,
            EXTEND_PAGE,
            3,
            u16::try_from(split).unwrap(),
            &big[..split],
        ));
        file.extend(page(
            3,
            EXTEND_PAGE,
            NO_PAGE,
            u16::try_from(big.len() - split).unwrap(),
            &big[split..],
        ));
        // A freed page keeps old bytes but is no longer a data page.
        file.extend(page(4, 0, NO_PAGE, 1, &block(0, NO_PAGE, &small)));

        let docs = documents(&file).unwrap();
        assert_eq!(docs.len(), 2);
        assert_eq!(docs[0].get("Name"), Some(&Bson::String("Hades".into())));
        assert_eq!(docs[0].get("Playtime"), Some(&Bson::Int(5400)));
        assert_eq!(docs[0].get("Favorite"), Some(&Bson::Bool(true)));
        assert_eq!(docs[1].get("Name"), Some(&Bson::String("x".repeat(5000))));
    }

    #[test]
    fn refuses_other_versions_and_passwords() {
        assert_eq!(documents(&[0_u8; 100]), None);
        let mut v5 = header();
        v5[PAGE_HEADER + HEADER_INFO.len()] = 8;
        assert_eq!(documents(&v5), None);
        let mut locked = header();
        locked[SALT.start] = 1;
        assert_eq!(documents(&locked), None);
        assert_eq!(documents(&header()), Some(Vec::new()));
    }

    #[test]
    fn a_broken_extend_chain_is_skipped() {
        let mut file = header();
        file.extend(page(1, DATA_PAGE, NO_PAGE, 1, &block(0, 9, &[])));
        assert_eq!(documents(&file), Some(Vec::new()));
    }
}
