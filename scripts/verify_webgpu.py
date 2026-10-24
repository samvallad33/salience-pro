"""Checkpoint verification; preserve every result including inherited incompatibilities."""
import json
import os
from pathlib import Path
import subprocess
import time
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'evidence/webgpu-checkpoint'
OUT.mkdir(parents=True,exist_ok=True)
(ROOT/'.test-tmp').mkdir(exist_ok=True)
env=dict(os.environ,TMPDIR=str(ROOT/'.test-tmp'),NO_COLOR='1')
checks=[
 ('supplier',ROOT,['python3','scripts/import_dashboard.py','../vestige-release-v5.0.1']),
 ('supplier-tools',ROOT,['node','scripts/link_supplier_tools.mjs']),
 ('fmt',ROOT,['cargo','fmt','--all','--check']),
 ('rust-tests',ROOT,['cargo','test','--workspace','--locked']),
 ('clippy',ROOT,['cargo','clippy','--workspace','--all-targets','--locked','--','-D','warnings']),
 ('typecheck',ROOT/'app',['npm','run','check']),
 ('browser-unit',ROOT/'app',['npm','run','test:browser']),
 ('desktop-unit',ROOT/'app',['npm','run','test:desktop']),
 ('browser-build',ROOT/'app',['npm','run','build:browser']),
 ('desktop-build',ROOT/'app',['npm','run','build:desktop']),
 ('python',ROOT,['python3','-m','unittest','discover','-s','tests','-p','test_*.py','-v']),
 ('launcher',ROOT,['node','--test','tests/launcher.test.js']),
 ('chrome',ROOT/'app',['npm','run','test:ui']),
]
results=[]
for name,cwd,command in checks:
 started=time.monotonic()
 with (OUT/f'{name}.log').open('w') as f:
  run=subprocess.run(command,cwd=cwd,env=env,stdout=f,stderr=subprocess.STDOUT)
 results.append({'name':name,'command':command,'exit_code':run.returncode,'seconds':round(time.monotonic()-started,3),'log':f'{name}.log'})
 (OUT/'checks.json').write_text(json.dumps({'scope':'real immutable WebGPU fixture host; desktop JS adapter is mocked, Rust IPC tested separately; no native window', 'complete':len(results)==len(checks),'passed':len(results)==len(checks) and all(r['exit_code']==0 for r in results),'checks':results},indent=2)+'\n')
 print(f'{name}: {run.returncode}',flush=True)
 # Browser specs are last. Earlier unexpected failures require repair first.
 if run.returncode:raise SystemExit(run.returncode)
