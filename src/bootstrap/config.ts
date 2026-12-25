import { Keypair } from '@stellar/stellar-sdk'
import { horizonUrlFor, passphraseFor, type StellarConfig } from '../adapters/stellar/config.ts'
import type { StellarNetwork } from '../domain/asset.ts'

export type AppConfig = Readonly<{
  stellar: StellarConfig
  databaseUrl: string | undefined
  // Undefined closes the house sign-in. Open Testnet sessions do not need it.
  merchantKey: string | undefined
  merchantId: string
  port: number
  signingEnabled: boolean
  quoteToleranceBps: number
  sessionSecret: string | undefined
  demoOrderId: string | undefined
  trustProxy: boolean
}>

const demoMerchantId = '00000000-0000-4000-a000-000000000001'

const developmentKey = 'pactpay-dev-merchant'

// The development key is published with the source, so it opens only a server that cannot publish.
function readMerchantKey(value: string | undefined, exposed: boolean): string | undefined {
  const key = value || developmentKey
  return exposed && key === developmentKey ? undefined : key
}

function readNetwork(value: string | undefined): StellarNetwork {
  if (value === 'PUBLIC') return 'PUBLIC'
  if (value === 'LOCAL') return 'LOCAL'
  return 'TESTNET'
}

function channelFrom(secret: string | undefined): Readonly<{ address: string; secret: string }> {
  if (!secret) return { address: '', secret: '' }
  const keypair = Keypair.fromSecret(secret)
  return { address: keypair.publicKey(), secret }
}

export function readConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  const network = readNetwork(env.PACTPAY_NETWORK)
  const channel = channelFrom(env.PACTPAY_CHANNEL_SECRET)
  const horizonUrl = env.PACTPAY_HORIZON_URL ?? horizonUrlFor(network) ?? 'http://localhost:8000'
  return {
    stellar: {
      network,
      networkPassphrase: passphraseFor(network, env.PACTPAY_NETWORK_PASSPHRASE ?? 'Local Lab'),
      horizonUrl,
      baseFeeStroops: env.PACTPAY_BASE_FEE ?? '10000',
      channelAddress: channel.address,
      channelSecret: channel.secret,
    },
    // A managed Postgres add-on supplies POSTGRES_URL. Either name selects the real database;
    // with neither, the server falls back to an in-memory one that does not survive a restart.
    databaseUrl: env.PACTPAY_DATABASE_URL ?? env.POSTGRES_URL,
    merchantKey: readMerchantKey(
      env.PACTPAY_MERCHANT_KEY,
      network === 'PUBLIC' || channel.secret !== '',
    ),
    merchantId: env.PACTPAY_MERCHANT_ID ?? demoMerchantId,
    port: Number(env.PORT ?? 8787),
    signingEnabled: channel.secret !== '',
    // Team decision, not a protocol rule. Three percent drift against the live reference.
    quoteToleranceBps: Number(env.PACTPAY_QUOTE_TOLERANCE_BPS ?? 300),
    // Without a shared secret every instance signs cookies with its own random key, which is fine
    // for one process and breaks the moment a second instance answers the next request.
    sessionSecret: env.PACTPAY_SESSION_SECRET || undefined,
    // One settled order is readable without a session so a visitor can see real screens and a
    // real receipt. Observers never receive an invite code, a plan body or a signature.
    demoOrderId: env.PACTPAY_DEMO_ORDER_ID,
    // Vercel overwrites X-Forwarded-For itself. Elsewhere a caller could forge it.
    trustProxy: env.VERCEL === '1',
  }
}
