import { StrKey } from '@stellar/stellar-sdk'
import type { LedgerPort } from '../../application/ports.ts'
import { orderChannel } from './channels.ts'
import type { StellarConfig } from './config.ts'
import {
  canReceive,
  createServer,
  lookup,
  readCredits,
  readQuote,
  readReadiness,
  readStatus,
  submit,
} from './horizon.ts'
import { buildPlans, buildRefundBody } from './plans.ts'
import { assemble, bodyHashOf, verifyApproval, verifyRefund } from './signatures.ts'

export function createLedger(config: StellarConfig): LedgerPort {
  return {
    network: config.network,
    networkPassphrase: config.networkPassphrase,
    channelAddress: config.channelAddress,
    orderChannel: (orderId) => orderChannel(orderId, config),
    validAddress: (address) => StrKey.isValidEd25519PublicKey(address),
    status: (channel) => readStatus(channel, config),
    buildPlans: async (request) => buildPlans(request, config),
    verifyApproval: async (probe) => verifyApproval(probe, config),
    assemble: async (unsignedXdr, signatures, orderId) =>
      assemble(unsignedXdr, signatures, orderId, config),
    bodyHash: async (unsignedXdr) => bodyHashOf(unsignedXdr, config),
    submit: (signedXdr) => submit(signedXdr, config),
    lookup: (transactionHash) => lookup(transactionHash, config),
    credits: (transactionHash) => readCredits(transactionHash, config),
    readiness: (probe) => readReadiness(probe, config),
    quote: (probe) => readQuote(probe, config),
    canReceive: (address, asset) => canReceive(address, asset, config),
    verifyRefund: async (signedXdr, merchant) => verifyRefund(signedXdr, merchant, config),
    buildRefund: async (request) => {
      const account = await createServer(config).loadAccount(request.merchant)
      // The refund is a brand new transaction from the merchant account, with its own sequence.
      return buildRefundBody(request, config, (BigInt(account.sequenceNumber()) + 1n).toString())
    },
  }
}
