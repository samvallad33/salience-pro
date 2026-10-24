# Transport spike provenance

The approved supplier is a seven-file source slice from public Vestige v5.0.1,
commit `ef95ca71da60fa8e9ddb93d6c580ade84d58274a`. The importer reads Git objects,
checks a clean pinned checkout, checks surviving author attribution, and records
each original byte digest. Imported components are not edited in this repository.
Sam's express authorization covers reuse of his work. This is not an executed
CLA inventory or a legal opinion about exclusive ownership.

The independent private host excludes `src/app.html`, `src/routes/+layout.svelte`,
all generated upstream bundles, and the unresolved MSDF font atlas. No Three.js,
mediabunny, copied global stylesheet, external font, or public route tree is used.

`licenses/npm-inventory.json` freezes installed artifact identities and
`licenses/npm-notices.txt` preserves the actual license/notice evidence. Svelte
and Tauri JS ship MIT / Apache notices. Build/test dependencies include MPL-2.0
Lightning CSS; they are not silently relicensed as proprietary runtime code.
The native Rolldown binding declares MIT and its matching parent ships the MIT
and bundled third-party notices. `is-reference` and `locate-character` declare
MIT in their shipped README and package metadata but supply no standalone full
license file. `stackback` declares MIT and includes a separate V8 BSD notice in
`formatstack.js`; both declarations are preserved. These three build/test tools
are permitted for this local spike under their declared grants, but redistribution
of their artifacts needs a final notice review. No package is published here.

`licenses/rust-inventory.json` records all 358 locked Cargo artifacts and their
declared licenses; `rust-notices.txt` preserves available top-level notices.
Nineteen crates do not ship top-level notice files. This includes platform and
optional crates, so the inventory is broader than the tested Mac artifact.
Neither metadata nor this local build resolves every distribution obligation.
Distribution, other-platform optional artifacts,
and the complete product dependency/notice bundle remain a later release gate.
This source slice does not establish full dashboard parity or blanket legal clearance.
