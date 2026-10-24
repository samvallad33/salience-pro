<script lang="ts">
 import type {MemoryDetail,Receipt,ShellStatus} from './lib/contract';
 let {view,memory,receipt,shell}:{view:string;memory:MemoryDetail|null;receipt:Receipt|null;shell:ShellStatus|null}=$props();
</script>
<main class="shell-screen">
 {#if view==='setup' || shell?.mode==='disconnected'}
  <p class="eyebrow">SALIENCE PRO · LOCAL MEMORY</p><h1>Your memories have a home.</h1>
  <p class="lead">Connect your local Vestige install to see what your AI remembers, and why it matters.</p>
  <section><h2>Set up Vestige</h2><p>If Vestige is missing, run this in your own terminal:</p><pre>npx @vestige/init</pre><p>This preview has no verified owner connection. It does not open or change your memory store. Installing Vestige will not connect this preview automatically.</p></section>
  <p class="note">Local preview · updates disabled · no account or network service</p>
 {:else if view==='memory-review'}
  <p class="eyebrow">MEMORY REVIEW · RECORDED MAYA FIXTURE</p><h1>See what became important.</h1>
  <p class="lead">A new fact can change how an older memory matters. Every change has a reason.</p>
  {#if memory && receipt}<article aria-label="Memory Review adjustment">
   <p class="pill">RAISED · READ ONLY</p><h2>{memory.content}</h2>
   <div class="review-scores"><span>{receipt.old_score.toFixed(8)}</span><span>→</span><strong>{receipt.new_score.toFixed(8)}</strong></div>
   <p>{receipt.reason}</p><dl><dt>Shared entity</dt><dd>{receipt.shared_entity}</dd><dt>Trigger</dt><dd>{receipt.trigger_id}</dd><dt>Receipt</dt><dd>{receipt.receipt_id}</dd><dt>Recorded at</dt><dd>{receipt.timestamp}</dd></dl>
   <button disabled>Undo · next milestone</button><p class="note">Undo will append a reversing receipt. This preview cannot write to Strata.</p>
  </article>{/if}
 {:else if view==='permits'}
  <p class="eyebrow">OPERATOR · READ ONLY</p><h1>Review before authority.</h1>
  <p class="lead">Recorded stops are evidence. Only Operator's owner flow can grant a one-use permit.</p>
  {#each shell?.stops??[] as stop}<article aria-label="Recorded stop review"><p class="pill">SYNTHETIC FIXTURE · PERMIT STATUS UNKNOWN</p><h2>Recorded command preview</h2><pre>{stop.action_preview}</pre><dl><dt>Working directory</dt><dd>{stop.cwd}</dd><dt>Rule</dt><dd>{stop.rule}</dd><dt>Timestamp</dt><dd>{stop.ts}</dd><dt>Stop receipt</dt><dd>{stop.digest}</dd></dl><p>This synthetic digest is not verified audit evidence. A receipt preview may be redacted or truncated; review the original in Operator.</p><p class="note">Approval stays in your owner terminal with ALLOW ONCE. This app has no approval, creation, or extension command.</p></article>{:else}<section><h2>No Operator source connected</h2><p>Pending permit status is unknown.</p></section>{/each}
 {/if}
</main>
<style>
 .shell-screen{position:absolute;inset:55px 0 35px;overflow:auto;padding:5vh max(7vw,28px);color:#d9e8e3;background:radial-gradient(ellipse at 75% 20%,#14362f66,transparent 60%),#070c0d;font:15px/1.6 system-ui,sans-serif}
 .eyebrow{font:11px monospace;letter-spacing:.16em;color:#83d7b9}h1{font-size:clamp(32px,4vw,58px);letter-spacing:-.04em;line-height:1.1;margin:18px 0}.lead{font-size:19px;max-width:720px;color:#9eb8af;margin-bottom:32px}section,article{padding:28px;border:1px solid #2b5146;border-radius:18px;background:#0e1919;max-width:850px}h2{font-size:23px;line-height:1.3;margin:12px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#030908;border-radius:8px;padding:18px;color:#a9efc7;font-size:16px}.note{font-size:12px;color:#86a39a;margin-top:18px}.pill{font:10px monospace;color:#b2ef88}.review-scores{display:flex;gap:28px;font:clamp(20px,3vw,38px) monospace;margin:28px 0}.review-scores strong{color:#b2ef88}dl{display:grid;grid-template-columns:135px 1fr;gap:8px;font:12px monospace;margin:24px 0}dt{color:#86a39a}dd{overflow-wrap:anywhere}button{border:1px solid #416256;border-radius:9px;padding:12px 20px;color:#86a39a;background:#152522;cursor:not-allowed}
</style>
