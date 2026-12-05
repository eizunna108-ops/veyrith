export type SupportedChainId = 'stellar';

export interface WalletVerificationPayload {
  address: string;
  challenge: string;
  signature: string;
}

export interface NormalizedOnchainEvidence {
  chain: SupportedChainId;
  externalRef: string;
  observedAtIso: string;
  summary: string;
}

export interface ChainAdapter {
  readonly chain: SupportedChainId;
  verifyWalletOwnership(payload: WalletVerificationPayload): Promise<boolean>;
  fetchEvidence(address: string): Promise<NormalizedOnchainEvidence[]>;
}
