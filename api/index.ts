import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from '../src/bootstrap/app.ts'
import { readConfig } from '../src/bootstrap/config.ts'
import { createContainer } from '../src/bootstrap/container.ts'

// One warm instance may serve many requests, so the app is built once and reused. A cold start
// builds it again; nothing is kept in process memory that a later request depends on.
let ready: Promise<ReturnType<typeof createApp>> | undefined

async function boot() {
  const config = readConfig(process.env)
  const container = await createContainer(config)
  const built = createApp(container)
  await built.app.ready()
  return built
}

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  ready ??= boot().catch((error: unknown) => {
    // A failed start, such as a sleeping database, must not outlive the request that met it.
    ready = undefined
    throw error
  })
  const { app } = await ready
  app.server.emit('request', request, response)
}
