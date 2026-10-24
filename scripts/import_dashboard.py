"""Reproduce the reviewed, immutable supplier from the pinned read-only checkout."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PIN = 'ef95ca71da60fa8e9ddb93d6c580ade84d58274a'
SEED_FILES = (
    'src/lib/components/AmbientAwarenessStrip.svelte',
    'src/lib/components/awareness-helpers.ts',
    'src/lib/components/__tests__/AmbientAwarenessStrip.test.ts',
    'src/lib/components/MemoryAuditTrail.svelte',
    'src/lib/components/audit-trail-helpers.ts',
    'src/lib/components/__tests__/MemoryAuditTrail.test.ts',
    'src/lib/observatory/overlays/PickReceipt.svelte',
)
ROUTES = ('field', 'cinema', 'importance', 'explore', 'feed', 'blackbox', 'patterns', 'activation')


def supplier_files(source):
    """Reviewed visual library plus original route implementations and tests.

    Root host/layout/assets are intentionally never eligible. API implementations
    are source references only; the private host aliases all store imports.
    """
    names = git(source, 'ls-tree', '-r', '--name-only', PIN, 'apps/dashboard').decode().splitlines()
    selected = set(SEED_FILES)
    for full in names:
        name = full.removeprefix('apps/dashboard/')
        if name.startswith('src/lib/') or name == 'src/app.css':
            selected.add(name)
        if name in [f'src/routes/(app)/{route}/+page.svelte' for route in ROUTES]:
            selected.add(name)
        if name in ('src/routes/(app)/+layout.svelte', 'e2e/organ-feed.spec.ts',
                    'e2e/organ-activation.spec.ts', 'e2e/helpers/dashboard.ts'):
            selected.add(name)
    return sorted(selected)
EXCLUDED = ['src/app.html', 'src/routes/+layout.svelte', 'build/**', 'static/msdf/**']
SAM_EMAILS = {'<liverpool1.fan10@gmail.com>', '<143034159+samvallad33@users.noreply.github.com>',
              '<samvalladares21@gmail.com>'}


def git(source, *args):
    return subprocess.check_output(['git', '-C', str(source), *args])


def main():
    source = Path(sys.argv[1]).resolve()
    if git(source, 'rev-parse', 'HEAD').decode().strip() != PIN:
        raise SystemExit('Supplier HEAD must equal the reviewed pin')
    if git(source, 'status', '--porcelain'):
        raise SystemExit('Supplier checkout must be clean')
    package = ROOT / 'packages/vestige-dashboard'
    records = []
    staged = []
    for name in supplier_files(source):
        upstream = 'apps/dashboard/' + name
        data = git(source, 'show', f'{PIN}:{upstream}')
        blame = git(source, 'blame', '--line-porcelain', PIN, '--', upstream).decode()
        authors = sorted(set(line[12:] for line in blame.splitlines() if line.startswith('author-mail ')))
        if not authors or not set(authors).issubset(SAM_EMAILS):
            raise SystemExit(f'Unreviewed authors in {name}: {authors}')
        digest = hashlib.sha256(data).hexdigest()
        target = package / name
        if target.exists() and target.read_bytes() != data:
            raise SystemExit(f'Refusing to overwrite changed supplier: {name}')
        records.append({'path': name, 'upstream': upstream, 'sha256': digest, 'authors': authors})
        staged.append((target, data))
    for target, data in staged:
        target.parent.mkdir(parents=True, exist_ok=True)
        # Existing bytes were checked above. Preserve mtimes so verification
        # cannot restart an open development webview or interrupt a GPU test.
        if not target.exists():
            target.write_bytes(data)
    manifest = {'schema_version': 1, 'contract_version': 1, 'upstream_commit': PIN,
                'grant': 'Sam expressly authorized reuse of his own code in the approved PLAN.md; attribution is not a legal ownership opinion.',
                'excluded': EXCLUDED, 'files': records,
                'distribution_gates': ['MSDF font atlas: local development from pinned checkout only; never packaged'],
                'package_digest': hashlib.sha256(json.dumps(records, sort_keys=True).encode()).hexdigest()}
    manifest_path = package / 'provenance.json'
    manifest_text = json.dumps(manifest, indent=2) + '\n'
    if not manifest_path.exists() or manifest_path.read_text() != manifest_text:
        manifest_path.write_text(manifest_text)
    print(f'Imported {len(records)} byte-identical files; package digest {manifest["package_digest"]}')


if __name__ == '__main__':
    main()
