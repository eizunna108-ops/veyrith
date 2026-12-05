import type {
  ChainAdapter,
  NormalizedOnchainEvidence,
  WalletVerificationPayload,
} from '@veyrith/chain-adapter';

/**
 * Phase 0 stub adapter. Real Stellar SDK/RPC & Freighter signature verification
 * will be implemented and tested in Phase 5.
 */
export class StellarChainAdapter implements ChainAdapter {
  readonly chain = 'stellar' as const;

  async verifyWalletOwnership(_payload: WalletVerificationPayload): Promise<boolean> {
    throw new Error('StellarChainAdapter.verifyWalletOwnership is not implemented yet (Phase 5).');
  }

  async fetchEvidence(_address: string): Promise<NormalizedOnchainEvidence[]> {
    throw new Error('StellarChainAdapter.fetchEvidence is not implemented yet (Phase 5).');
  }
}
