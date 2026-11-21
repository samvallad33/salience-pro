//! Packs full WordNet 3.1 (4 POS), ConceptNet 5.7, Roget 1911, Resnik Corpus IC,
//! hypernym/troponym parents, and top-16 sparse PPMI bridges into `stara-lexicon-v2.bin`.

use fst::MapBuilder;
use salience_core::lexicon_fst::{encode_lexicon_v2, LexSynset, LexTerm, LexiconCompileInput, PpmiEdge};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let data_dir = PathBuf::from(
        args.get(1).map(String::as_str).unwrap_or(
            "C:/Users/Sam/.gemini/antigravity/worktrees/vestige/check_connection/crates/vestige-core/data",
        ),
    );
    let out_path = PathBuf::from(
        args.get(2)
            .map(String::as_str)
            .unwrap_or("app/public/data/stara-lexicon-v2.bin"),
    );

    println!("Reading WordNet 3.1 + ConceptNet 5.7 + Roget 1911 from {:?}", data_dir);

    let mut synsets_map: BTreeMap<(u8, u32), u32> = BTreeMap::new();
    let mut synset_parents_raw: Vec<Vec<(u8, u32)>> = Vec::new();
    let mut synset_pos_raw: Vec<u8> = Vec::new();
    let mut synset_lemmas: Vec<Vec<String>> = Vec::new();
    let mut term_synsets_map: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    let mut ppmi_accum: HashMap<String, HashMap<String, u32>> = HashMap::new();

    let pos_files = [
        (0u8, "wordnet-3.1/data.noun"),
        (1u8, "wordnet-3.1/data.verb"),
        (2u8, "wordnet-3.1/data.adj"),
        (3u8, "wordnet-3.1/data.adv"),
    ];

    for (pos, rel_path) in pos_files {
        let content = fs::read_to_string(data_dir.join(rel_path))
            .unwrap_or_else(|e| panic!("Failed to read {rel_path}: {e}"));
        for line in content.lines() {
            if !line.as_bytes().first().is_some_and(u8::is_ascii_digit) {
                continue;
            }
            let head = line.split(" | ").next().unwrap_or(line);
            let f: Vec<&str> = head.split_ascii_whitespace().collect();
            let Some(own) = f.first().and_then(|s| s.parse::<u32>().ok()) else {
                continue;
            };
            let Some(w_cnt) = f.get(3).and_then(|s| usize::from_str_radix(s, 16).ok()) else {
                continue;
            };
            let p_at = 4 + 2 * w_cnt;
            let Some(p_cnt) = f.get(p_at).and_then(|s| s.parse::<usize>().ok()) else {
                continue;
            };

            let sid = synsets_map.len() as u32;
            synsets_map.insert((pos, own), sid);
            synset_pos_raw.push(pos);

            let mut parents = Vec::new();
            for k in 0..p_cnt {
                let b = p_at + 1 + 4 * k;
                let (Some(&sym), Some(&off), Some(&p_pos)) = (f.get(b), f.get(b + 1), f.get(b + 2)) else {
                    break;
                };
                if sym == "@" || sym == "@i" || sym == "#p" || sym == "#m" {
                    if let Ok(o) = off.parse::<u32>() {
                        let target_pos = match p_pos {
                            "n" => 0u8,
                            "v" => 1u8,
                            "a" | "s" => 2u8,
                            "r" => 3u8,
                            _ => pos,
                        };
                        parents.push((target_pos, o));
                    }
                }
            }
            synset_parents_raw.push(parents);

            let mut lemmas = Vec::new();
            for i in 0..w_cnt {
                let Some(&raw_lemma) = f.get(4 + 2 * i) else {
                    break;
                };
                let clean = raw_lemma
                    .split('(')
                    .next()
                    .unwrap_or(raw_lemma)
                    .replace('_', " ")
                    .trim()
                    .to_lowercase();
                if clean.len() >= 2 && clean.len() <= 32 && !clean.contains(' ') && clean.is_ascii() {
                    term_synsets_map.entry(clean.clone()).or_default().push(sid);
                    lemmas.push(clean);
                }
            }
            // Add co-synset synonym PPMI edges
            if lemmas.len() > 1 && lemmas.len() <= 16 {
                for i in 0..lemmas.len() {
                    for j in 0..lemmas.len() {
                        if i != j {
                            *ppmi_accum
                                .entry(lemmas[i].clone())
                                .or_default()
                                .entry(lemmas[j].clone())
                                .or_default() += 80;
                        }
                    }
                }
            }
            synset_lemmas.push(lemmas);
        }
    }

    // Read ConceptNet 5.7.0 4-rel
    if let Ok(cn) = fs::read_to_string(data_dir.join("conceptnet-5.7-4rel.tsv")) {
        for line in cn.lines() {
            let mut it = line.split('\t');
            let (Some(src), Some(_rel), Some(dst), Some(w_str)) =
                (it.next(), it.next(), it.next(), it.next())
            else {
                continue;
            };
            let w: u32 = w_str.parse().unwrap_or(100);
            let s = src.trim().to_lowercase();
            let d = dst.trim().to_lowercase();
            if s.len() >= 2 && d.len() >= 2 && s != d && s.is_ascii() && d.is_ascii() {
                term_synsets_map.entry(s.clone()).or_default();
                term_synsets_map.entry(d.clone()).or_default();
                *ppmi_accum.entry(s.clone()).or_default().entry(d.clone()).or_default() += w.min(500);
                *ppmi_accum.entry(d).or_default().entry(s).or_default() += (w / 2).min(250);
            }
        }
    }

    // Read Roget's 1911 semicolon clusters
    if let Ok(roget_bytes) = fs::read(data_dir.join("roget/10681-body.txt")) {
        let roget_text = String::from_utf8_lossy(&roget_bytes);
        for line in roget_text.lines() {
            for seg in line.split(';') {
                let words: Vec<String> = seg
                    .split(|c: char| !c.is_ascii_alphabetic())
                    .map(|w| w.to_lowercase())
                    .filter(|w| w.len() >= 3 && w.len() <= 20)
                    .take(8)
                    .collect();
                if words.len() >= 2 {
                    for i in 0..words.len() {
                        term_synsets_map.entry(words[i].clone()).or_default();
                        for j in 0..words.len() {
                            if i != j {
                                *ppmi_accum
                                    .entry(words[i].clone())
                                    .or_default()
                                    .entry(words[j].clone())
                                    .or_default() += 45;
                            }
                        }
                    }
                }
            }
        }
    }

    let synset_count = synsets_map.len();
    // Compute child counts for Resnik IC = -ln P(c)
    let mut children: Vec<Vec<u32>> = vec![Vec::new(); synset_count];
    let mut resolved_parents: Vec<Vec<u32>> = vec![Vec::new(); synset_count];
    for (sid, parents) in synset_parents_raw.iter().enumerate() {
        for &(p_pos, p_off) in parents {
            if let Some(&pid) = synsets_map.get(&(p_pos, p_off)) {
                resolved_parents[sid].push(pid);
                children[pid as usize].push(sid as u32);
            }
        }
    }

    // Approximate descendant + lemma weight per synset via 3-pass bottom-up accumulation
    let mut desc_weight: Vec<u32> = synset_lemmas.iter().map(|l| l.len().max(1) as u32).collect();
    for _ in 0..4 {
        let prev = desc_weight.clone();
        for (pid, ch) in children.iter().enumerate() {
            let sum: u32 = ch.iter().map(|&c| prev[c as usize]).sum();
            desc_weight[pid] = (synset_lemmas[pid].len().max(1) as u32).saturating_add(sum);
        }
    }
    let max_weight = desc_weight.iter().copied().max().unwrap_or(1).max(1) as f64;

    let mut synsets = Vec::with_capacity(synset_count);
    let mut synset_parents = Vec::new();
    for sid in 0..synset_count {
        let p_c = (desc_weight[sid].max(1) as f64) / max_weight;
        let ic = (-p_c.ln()).clamp(0.2, 12.0);
        let ic_u16 = (ic * 1000.0).round() as u16;
        let p_start = synset_parents.len() as u32;
        let parents = &resolved_parents[sid];
        synset_parents.extend_from_slice(parents);
        synsets.push(LexSynset {
            pos: synset_pos_raw[sid],
            ic_u16,
            parent_start: p_start,
            parent_len: parents.len().min(u16::MAX as usize) as u16,
        });
    }

    // Assign sorted term indices and build FST + CSR arrays
    let term_names: Vec<String> = term_synsets_map.keys().cloned().collect();
    let term_to_idx: HashMap<&str, u32> = term_names
        .iter()
        .enumerate()
        .map(|(i, s)| (s.as_str(), i as u32))
        .collect();

    let mut map_builder = MapBuilder::memory();
    let mut terms = Vec::with_capacity(term_names.len());
    let mut term_synsets = Vec::new();
    let mut ppmi_edges = Vec::new();
    let mut term_str_offsets = Vec::with_capacity(term_names.len() + 1);
    let mut term_str_pool = Vec::new();

    for (idx, name) in term_names.iter().enumerate() {
        map_builder
            .insert(name.as_bytes(), idx as u64)
            .expect("sorted insert");
        term_str_offsets.push(term_str_pool.len() as u32);
        term_str_pool.extend_from_slice(name.as_bytes());

        let sids = &term_synsets_map[name];
        let mut unique_sids: Vec<u32> = Vec::new();
        let mut seen = HashSet::new();
        for &sid in sids {
            if seen.insert(sid) {
                unique_sids.push(sid);
            }
        }
        let max_ic = unique_sids
            .iter()
            .map(|&sid| synsets[sid as usize].ic_u16)
            .max()
            .unwrap_or(3500);
        // Slightly discount polysemous words
        let poly_discount = ((unique_sids.len().max(1) as f32).ln() * 350.0) as u16;
        let ic_u16 = max_ic.saturating_sub(poly_discount).max(500);

        let syn_start = term_synsets.len() as u32;
        let syn_len = unique_sids.len().min(16);
        term_synsets.extend_from_slice(&unique_sids[..syn_len]);

        let ppmi_start = ppmi_edges.len() as u32;
        let mut neighbors: Vec<(u32, u16)> = ppmi_accum
            .get(name)
            .map(|m| {
                m.iter()
                    .filter_map(|(k, &w)| {
                        term_to_idx
                            .get(k.as_str())
                            .map(|&tidx| (tidx, w.min(u16::MAX as u32) as u16))
                    })
                    .collect()
            })
            .unwrap_or_default();
        neighbors.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        neighbors.truncate(16);
        let ppmi_len = neighbors.len() as u16;
        for (target_term_idx, weight_u16) in neighbors {
            ppmi_edges.push(PpmiEdge {
                target_term_idx,
                weight_u16,
            });
        }

        terms.push(LexTerm {
            ic_u16,
            synset_len: syn_len as u16,
            synset_start: syn_start,
            ppmi_start,
            ppmi_len,
        });
    }
    term_str_offsets.push(term_str_pool.len() as u32);
    let fst_bytes = map_builder.into_inner().expect("fst build");

    let packed = encode_lexicon_v2(&LexiconCompileInput {
        fst_bytes: &fst_bytes,
        terms: &terms,
        term_synsets: &term_synsets,
        ppmi_edges: &ppmi_edges,
        synsets: &synsets,
        synset_parents: &synset_parents,
        term_str_offsets: &term_str_offsets,
        term_str_pool: &term_str_pool,
    });

    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).ok();
    }
    fs::write(&out_path, &packed).expect("write packed lexicon");

    println!(
        "Packed {} terms, {} synsets, {} PPMI edges into {:?} ({} bytes = {:.2} MB raw)",
        terms.len(),
        synsets.len(),
        ppmi_edges.len(),
        out_path,
        packed.len(),
        (packed.len() as f64) / (1024.0 * 1024.0)
    );
}
