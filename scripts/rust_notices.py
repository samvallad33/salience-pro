"""Freeze Cargo artifact license evidence without persisting machine-specific paths."""
import hashlib
import json
from pathlib import Path
import subprocess
import tomllib

root = Path(__file__).resolve().parents[1]
metadata = json.loads(subprocess.check_output(['cargo', 'metadata', '--locked', '--all-features', '--format-version', '1'], cwd=root))
lock = tomllib.loads((root / 'Cargo.lock').read_text())
checksums = {(p['name'], p['version']): p.get('checksum') for p in lock['package']}
packages, notices = [], []
for package in sorted(metadata['packages'], key=lambda p: (p['name'], p['version'])):
    if not package['source']:
        continue
    crate = Path(package['manifest_path']).parent
    files = sorted(p for p in crate.iterdir() if p.is_file() and p.name.lower().startswith(('license', 'copying', 'notice', 'copyright')))
    evidence = []
    for file in files:
        data = file.read_bytes()
        evidence.append({'path': file.name, 'sha256': hashlib.sha256(data).hexdigest()})
        notices.append(f'\n===== {package["name"]}@{package["version"]}: {file.name} =====\n' + data.decode('utf-8', errors='replace'))
    packages.append({'name': package['name'], 'version': package['version'], 'license': package['license'],
                     'checksum': checksums.get((package['name'], package['version'])), 'notices': evidence})
out = root / 'docs/licenses'
out.mkdir(exist_ok=True, parents=True)
(out / 'rust-inventory.json').write_text(json.dumps({'scope': 'Cargo lock closure, including optional and other-platform crates; not a shipped-artifact claim', 'packages': packages}, indent=2)+'\n')
(out / 'rust-notices.txt').write_text('\n'.join(notices))
print(f'Inventoried {len(packages)} Cargo artifacts; {sum(not p["license"] for p in packages)} missing license declarations; {sum(not p["notices"] for p in packages)} without top-level notice files.')
