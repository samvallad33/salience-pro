# Local desktop preview

This is a private development preview, not a customer release. No public source was
changed. The native backend exposes the same four read commands as the transport
spike. Start without `--fixture` for disconnected onboarding, or explicitly use
`--fixture` for the recorded Maya and synthetic Operator views.

From `app/`, build the current Mac without signing or publishing:

```sh
./node_modules/.bin/tauri build --debug --features native --bundles app,dmg --no-sign --ci
```

Outputs are under `target/debug/bundle/macos/` and `target/debug/bundle/dmg/`.
They are debug artifacts, contain no paid license check, and are not approved for
distribution. The font atlas is deliberately absent. Packaged previews use the
2D fallback; the original WebGPU components run in local development using the
hash-checked atlas from the protected public source.

For local native development with WebGPU, run from `app/` with an isolated data root:

```sh
SALIENCE_APP_ROOT="$PWD/../.test-tmp/native-app" \
  ./node_modules/.bin/tauri dev --features native --no-watch -- -- --fixture
```

The development server is restricted to `127.0.0.1:4174`. The packaged runtime has
no loopback navigation exception. Native WebKit capability is measured separately
from Chrome. New windows are denied. App state directories share
`$LOCALDATA/com.salience.pro` unless the native launch environment supplies an
absolute `SALIENCE_APP_ROOT`. Webviews use private sessions and a directory beneath
that root. No renderer command can select a file, process, URL, or data root.

The fixed native menu opens views in the existing main window, preserving its
capability boundary. Operator status says unknown when disconnected. Fixture stops
are explicitly synthetic, with unverified digests; no pending-permit count or
cryptographic proof is inferred from them. No code executes `operator-gate`.

## Updates remain disabled

There is no updater plugin, permission, request, endpoint, or signing key in the
application. `createUpdaterArtifacts` is false. A future example endpoint is
`https://updates.salience.invalid/stable/{{target}}/{{arch}}/{{current_version}}`;
it is documentation only and must never be treated as a working update service.

Later, the owner can generate updater keys using the pinned CLI's
`tauri signer generate` command in an owner-controlled secret location. Review
`tauri signer generate --help` at that time. Never commit or embed the private key;
the app receives only the public verification key. Updater signatures do not
replace platform signing. Rotation must ship the next trust key through an already
trusted release; retain a recovery and rollback procedure before activation.

## Customer distribution gates

- Clear the exact font atlas and complete artifact-specific dependency notices.
- Complete authenticated owner reads, binary version/identity validation, concurrent
  client and lease-shutdown tests on isolated stores. The current app does not
  connect to a live Vestige owner; the path resolver alone is not a connection.
- Complete real Operator receipt reading, timestamp/rotation handling and pending
  state reconciliation without granting write authority.
- macOS: owner-managed Apple Developer membership (published annual fee $99),
  Developer ID Application identity, entitlements/hardened runtime, notarization,
  stapling, clean-Mac and offline launch acceptance. No purchase, signing identity,
  notarization, or credential operation was performed here.
- Windows: an owner-selected Authenticode certificate or managed signing service,
  protected key custody, timestamping and native x64 acceptance. Select an offline
  WebView2 installer if offline setup is required. Signing does not guarantee
  immediate SmartScreen reputation.
- Linux: choose native distribution baselines; test WebKitGTK, tray support and
  Canvas2D. Native `wgpu` remains a separate rendering experiment, not an implemented
  or automatically selected fallback.
- Actual Claude Desktop consent/install/restart/update/rollback in a dedicated
  test profile, before claiming one-click installation is proven.

No production deployment, live billing, update activation, or public distribution
is authorized by these local build instructions. Source rollback is by local commit;
stop only this app and remove only its isolated state. Never roll back Strata data.
