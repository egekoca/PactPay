import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Ids } from '../../application/ports.ts'

export const systemIds: Ids = {
  newId: () => randomUUID(),
  // The raw code never leaves the creating response; only its digest is stored.
  newInviteCode: () => randomBytes(24).toString('base64url'),
  digest: (value: string) => createHash('sha256').update(value, 'utf8').digest('hex'),
}
