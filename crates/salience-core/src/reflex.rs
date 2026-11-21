//! Browser adaptation of Vestige v6.2's read-only memory packet.
//! `vestige_lexical.rs` is the tagged source, with only its node import adapted.
//! Store admission, receipts and consent remain the browser owner's job.
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Clone, Debug, Deserialize)]
pub struct Node {
    pub id: String,
    pub content: String,
    pub tags: Vec<String>,
    #[serde(default, alias = "createdAt")]
    pub created_at: String,
    #[serde(default)]
    pub importance: f64,
}
impl Node {
    #[cfg(test)]
    fn new(content: &str) -> Self {
        Self { id: String::new(), content: content.into(), tags: vec![], created_at: String::new(), importance: 0.0 }
    }
}
#[path = "vestige_lexical.rs"]
pub mod lexical;

#[derive(Deserialize)]
pub struct Request { pub message: String, pub records: Vec<Node> }
#[derive(Serialize)]
pub struct Bridge { pub id: String, pub path: [String; 3] }
#[derive(Serialize)]
pub struct Packet {
    pub candidates: Vec<String>,
    pub entities: BTreeSet<String>,
    pub bridges: Vec<Bridge>,
    pub source: &'static str,
}

/// Same exact-token ranking, literal person binding, safety reservation and
/// recorded-tag bridge traversal as the native hook packet. No model calls.
pub fn packet(request: &Request) -> Packet {
    let nodes = &request.records;
    let named = lexical::named_people(nodes, &request.message);
    let hits = lexical::rank(nodes, &request.message, |node| (node.importance * 1_000_000.0) as i128);
    let mut indexes: Vec<usize> = hits.iter().map(|hit| hit.index)
        .filter(|i| lexical::allows_person(&nodes[*i], &named)).collect();
    // Native memory_packet.rs reserves lasting facts about explicitly named
    // people even when the incoming message uses different situation words.
    for (i, node) in nodes.iter().enumerate() {
        if node.tags.iter().any(|tag| named.contains(tag)) && !indexes.contains(&i) {
            indexes.push(i);
        }
    }
    let guarded = |i: usize| nodes[i].tags.iter().any(|tag|
        ["allergy:", "health:", "condition:", "medication:", "avoid:", "fear:", "boundary:", "preference:", "dislike:"]
            .iter().any(|prefix| tag.starts_with(prefix))) && nodes[i].tags.iter().any(|tag| named.contains(tag));
    indexes.sort_by(|a,b| guarded(*b).cmp(&guarded(*a)));
    indexes.truncate(32);
    let bridges = lexical::bridges(nodes, &indexes, 2).into_iter()
        .map(|bridge| Bridge { id: nodes[bridge.index].id.clone(), path: bridge.path }).collect();
    Packet { candidates: indexes.iter().map(|i| nodes[*i].id.clone()).collect(), entities: named,
        bridges, source: "vestige-v6.2.0-lexical-packet" }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_are_literal_and_other_people_stay_out() {
        let request = Request { message: "Taking Mia to a haunted house".into(), records: vec![
            Node { id:"mia".into(), content:"Mia gets scared easily".into(), tags:vec!["person:Mia".into(),"fear:frightened".into()],created_at:String::new(), importance:1.0 },
            Node { id:"noah".into(), content:"Noah likes haunted houses".into(), tags:vec!["person:Noah".into()],created_at:String::new(), importance:9.0 },
        ]};
        assert_eq!(packet(&request).candidates, vec!["mia"]);
    }
}
