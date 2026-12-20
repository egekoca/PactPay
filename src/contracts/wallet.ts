export type WalletConnection = Readonly<{ address: string; networkPassphrase: string }>
export type SignedEnvelope = Readonly<{ signedXdr: string; signerAddress: string }>
export type WalletFailure = Readonly<{
  kind: 'missing' | 'rejected' | 'network' | 'failed'
  message: string
}>
export type WalletResult<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: WalletFailure }>

// The browser never receives a seed. The page hands an unsigned body to the extension and takes
// back only the signature envelope the user approved.
export type WalletSigner = Readonly<{
  name: string
  connect: () => Promise<WalletResult<WalletConnection>>
  sign: (unsignedXdr: string, connection: WalletConnection) => Promise<WalletResult<SignedEnvelope>>
}>
