"""Record the bounded spike gate; stop at the first failed check."""
import json
import os
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'evidence/transport-spike'
OUT.mkdir(parents=True, exist_ok=True)
scratch = ROOT / '.test-tmp'
scratch.mkdir(exist_ok=True)
env = dict(os.environ, TMPDIR=str(scratch), NO_COLOR='1')
checks = [
    ('fmt', ROOT, ['cargo', 'fmt', '--all', '--check']),
    ('rust-tests', ROOT, ['cargo', 'test', '--workspace', '--locked']),
    ('clippy', ROOT, ['cargo', 'clippy', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings']),
    ('frontend-check', ROOT / 'app', ['npm', 'run', 'check']),
    ('browser-tests', ROOT / 'app', ['npm', 'run', 'test:browser']),
    ('desktop-tests', ROOT / 'app', ['npm', 'run', 'test:desktop']),
    ('browser-build', ROOT / 'app', ['npm', 'run', 'build:browser']),
    ('desktop-build', ROOT / 'app', ['npm', 'run', 'build:desktop']),
    ('python-regression', ROOT, ['python3', '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py', '-v']),
    ('launcher-regression', ROOT, ['node', '--test', 'tests/launcher.test.js']),
    ('ui-tests', ROOT / 'app', ['npm', 'run', 'test:ui']),
]
results = []
for name, cwd, command in checks:
    started = time.monotonic()
    with (OUT / f'{name}.log').open('w') as log:
        run = subprocess.run(command, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT)
    results.append({'name': name, 'cwd': str(cwd.relative_to(ROOT)), 'command': command,
                    'exit_code': run.returncode, 'seconds': round(time.monotonic() - started, 3), 'log': f'{name}.log'})
    (OUT / 'checks.json').write_text(json.dumps({'scope':'fixture-only shared package and transport spike', 'checks':results},indent=2)+'\n')
    print(f'{name}: {run.returncode} ({results[-1]["seconds"]}s)', flush=True)
    if run.returncode:
        print((OUT / f'{name}.log').read_text()[-5000:])
        raise SystemExit(run.returncode)
