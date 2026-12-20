import type { LedgerPort } from '../../application/ports.ts'
import type { StellarConfig } from './config.ts'
import { lookup, readCredits, readReadiness, readStatus, submit } from './horizon.ts'
import { buildPlans } from './plans.ts'
import { assemble, bodyHashOf, verifyApproval } from './signatures.ts'

export function createLedger(config: StellarConfig): LedgerPort {
  return {
    network: config.network,
    networkPassphrase: config.networkPassphrase,
    channelAddress: config.channelAddress,
    status: () => readStatus(config),
    buildPlans: async (request) => buildPlans(request, config),
    verifyApproval: async (probe) => verifyApproval(probe, config),
    assemble: async (unsignedXdr, signatures) => assemble(unsignedXdr, signatures, config),
    bodyHash: async (unsignedXdr) => bodyHashOf(unsignedXdr, config),
    submit: (signedXdr) => submit(signedXdr, config),
    lookup: (transactionHash) => lookup(transactionHash, config),
    credits: (transactionHash) => readCredits(transactionHash, config),
    readiness: (probe) => readReadiness(probe, config),
  }
}
