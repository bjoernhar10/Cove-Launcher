//! Reads documents out of a `LiteDB` 5 file (Playnite's library).
//!
//! `LiteDB` stores each document as BSON inside data-page blocks. A document
//! that does not fit in one block continues in the next. This walks those
//! blocks and parses the BSON. It does not write, and it does not understand
//! indexes.

use std::collections::{BTreeMap, BTreeSet};

const PAGE_SIZE: usize = 8192;
const PAGE_HEADER: usize = 32;
const DATA_PAGE: u8 = 4;
const BLOCK_HEADER: usize = 6;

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

/// Every BSON document stored in data pages, in file order.
pub fn documents(bytes: &[u8]) -> Vec<Document> {
    let blocks = data_blocks(bytes);
    let mut docs = Vec::new();
    for (page, index) in block_order(&blocks) {
        let Some(block) = blocks.get(&(page, index)) else {
            continue;
        };
        if block.extend {
            continue;
        }
        let buf = assemble(&blocks, page, index);
        if let Some(doc) = parse_document(&buf) {
            docs.push(doc);
        }
    }
    docs
}

struct Block {
    extend: bool,
    next_page: u32,
    next_index: u8,
    data: Vec<u8>,
}

fn data_blocks(bytes: &[u8]) -> BTreeMap<(u32, u8), Block> {
    let mut blocks = BTreeMap::new();
    let pages = bytes.len() / PAGE_SIZE;
    for page_index in 0..pages {
        let page = &bytes[page_index * PAGE_SIZE..(page_index + 1) * PAGE_SIZE];
        if page[4] != DATA_PAGE {
            continue;
        }
        let page_id = u32::from_le_bytes([page[0], page[1], page[2], page[3]]);
        let highest = page[30];
        if highest == u8::MAX {
            continue;
        }
        for index in 0..=highest {
            let Some(block) = read_block(page, index) else {
                continue;
            };
            blocks.insert((page_id, index), block);
        }
    }
    blocks
}

fn read_block(page: &[u8], index: u8) -> Option<Block> {
    let slot = PAGE_SIZE - (usize::from(index) + 1) * 4;
    if slot + 4 > PAGE_SIZE {
        return None;
    }
    let length = usize::from(u16::from_le_bytes([page[slot], page[slot + 1]]));
    let position = usize::from(u16::from_le_bytes([page[slot + 2], page[slot + 3]]));
    if length < BLOCK_HEADER || position < PAGE_HEADER || position + length > PAGE_SIZE {
        return None;
    }
    let segment = &page[position..position + length];
    Some(Block {
        extend: segment[0] != 0,
        next_page: u32::from_le_bytes([segment[1], segment[2], segment[3], segment[4]]),
        next_index: segment[5],
        data: segment[BLOCK_HEADER..].to_vec(),
    })
}

fn block_order(blocks: &BTreeMap<(u32, u8), Block>) -> Vec<(u32, u8)> {
    blocks.keys().copied().collect()
}

fn assemble(blocks: &BTreeMap<(u32, u8), Block>, page: u32, index: u8) -> Vec<u8> {
    let mut out = Vec::new();
    let mut page = page;
    let mut index = index;
    let mut seen = BTreeSet::new();
    while seen.insert((page, index)) {
        let Some(block) = blocks.get(&(page, index)) else {
            break;
        };
        if out.len() + block.data.len() > 2_000_000 {
            break;
        }
        out.extend_from_slice(&block.data);
        if block.next_page == u32::MAX {
            break;
        }
        page = block.next_page;
        index = block.next_index;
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
            let value = Bson::DateTime(read_i64(bytes, cursor)?);
            cursor += 8;
            value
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
    if text.is_empty() || !text.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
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

    fn data_page(page_id: u32, blocks: &[(&[u8], bool, u32, u8)]) -> Vec<u8> {
        let mut page = vec![0_u8; PAGE_SIZE];
        page[..4].copy_from_slice(&page_id.to_le_bytes());
        page[4] = DATA_PAGE;
        page[23] = u8::try_from(blocks.len()).unwrap();
        page[30] = u8::try_from(blocks.len() - 1).unwrap();
        let mut position = u16::try_from(PAGE_HEADER).unwrap();
        for (index, (data, extend, next_page, next_index)) in blocks.iter().enumerate() {
            let length = BLOCK_HEADER + data.len();
            let at = usize::from(position);
            page[at] = u8::from(*extend);
            page[at + 1..at + 5].copy_from_slice(&next_page.to_le_bytes());
            page[at + 5] = *next_index;
            page[at + BLOCK_HEADER..at + length].copy_from_slice(data);
            let slot = PAGE_SIZE - (index + 1) * 4;
            page[slot..slot + 2].copy_from_slice(&u16::try_from(length).unwrap().to_le_bytes());
            page[slot + 2..slot + 4].copy_from_slice(&position.to_le_bytes());
            position += u16::try_from(length).unwrap();
        }
        page
    }

    #[test]
    fn reads_a_document_and_follows_a_second_block() {
        let mut elements = element_string("Name", "Hades");
        elements.extend(element_i64("Playtime", 5400));
        elements.extend(element_bool("Favorite", true));
        let doc = document(&elements);
        let split = 20;
        let file = data_page(
            7,
            &[
                (&doc[..split], false, 7, 1),
                (&doc[split..], true, u32::MAX, u8::MAX),
            ],
        );
        let docs = documents(&file);
        assert_eq!(docs.len(), 1);
        assert_eq!(docs[0].get("Name"), Some(&Bson::String("Hades".into())));
        assert_eq!(docs[0].get("Playtime"), Some(&Bson::Int(5400)));
        assert_eq!(docs[0].get("Favorite"), Some(&Bson::Bool(true)));
    }

    #[test]
    fn ignores_pages_that_are_not_data() {
        let mut header = vec![0_u8; PAGE_SIZE];
        header[4] = 1;
        assert_eq!(documents(&header), Vec::new());
    }
}
