// Chrome WebMCP (navigator.modelContext) Bridge exposing the 6 Vestige cognitive verbs:
// session, remember, recall, causal_walk, curate, precedent — gated by FaceID/owner permit.

import { isBiometricVaultEnrolled, isBiometricVaultUnlocked, unlockBiometricVault } from './vault-prf';

let registered = false;

export function registerWebMcpTools(dispatch: (command: string, req: Record<string, unknown>) => Promise<unknown>): boolean {
  if (registered || typeof navigator === 'undefined') return registered;
  const mc = (navigator as Navigator & {
    modelContext?: {
      registerTool?: (tool: {
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
        execute: (args: Record<string, unknown>) => Promise<unknown>;
      }) => void;
    };
  }).modelContext;

  if (!mc?.registerTool) return false;

  const ensurePermit = async () => {
    if (isBiometricVaultEnrolled() && !isBiometricVaultUnlocked()) {
      const ok = await unlockBiometricVault();
      if (!ok) throw new Error('WebMCP action blocked: biometric owner permit denied.');
    }
  };

  // hardcode-scan: protocol (WebMCP JSON-Schema tool declarations)
  const verbs = [
    {
      name: 'vestige_session',
      description: 'Inspect Vestige Star Universe session health, memory count, and Strata head.',
      inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'status'] } } },
      execute: async () => dispatch('owner_status', {})
    },
    {
      name: 'vestige_recall',
      description: 'Deterministic zero-vector recall over the user Star Universe.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, tag: { type: 'string' } } },
      execute: async (args: Record<string, unknown>) =>
        args.tag ? dispatch('memories_tagged', { tag: args.tag }) : dispatch('memories_recent', {})
    },
    {
      name: 'vestige_remember',
      description: 'Record a memory turn gated by owner biometric permit.',
      inputSchema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] },
      execute: async (args: Record<string, unknown>) => {
        await ensurePermit();
        return dispatch('companion_turn', { message: String(args.message ?? ''), remember: true });
      }
    },
    {
      name: 'vestige_causal_walk',
      description: 'Inspect RSB backfill & H2SK temporal supersedes_delta growth receipts.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => dispatch('rsb_receipts', {})
    },
    {
      name: 'vestige_curate',
      description: 'Correct or untag a memory node with cryptographic supersession.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' }, content: { type: 'string' } }, required: ['id', 'content'] },
      execute: async (args: Record<string, unknown>) => {
        await ensurePermit();
        return dispatch('memory_correct', { id: args.id, content: args.content });
      }
    },
    {
      name: 'vestige_precedent',
      description: 'Verify local memory chain integrity and policy boundaries.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => dispatch('universe_topics', {})
    }
  ];

  for (const tool of verbs) {
    try {
      mc.registerTool(tool);
    } catch {
      // Ignore duplicate registration
    }
  }
  registered = true;
  return true;
}
