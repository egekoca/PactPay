import { logLine } from '../adapters/system/log.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { createContainer } from './container.ts'
import { startWorker } from './worker.ts'

const write = (line: string) => process.stdout.write(`${line}\n`)

export async function buildServer() {
  const config = readConfig(process.env)
  const container = await createContainer(config)
  const { app } = createApp(container)
  const worker = startWorker(container, 2_000, write)
  app.addHook('onClose', async () => {
    worker.stop()
    await container.sql.close()
  })
  return { app, container, config, worker }
}

export async function main(): Promise<void> {
  const { app, config } = await buildServer()
  await app.listen({ port: config.port, host: '0.0.0.0' })
  write(
    logLine('info', {
      event: 'listening',
      network: config.stellar.network,
      status: String(config.port),
    }),
  )
}

if (process.argv[1]?.endsWith('server.ts')) {
  main().catch((error: Error) => {
    write(logLine('error', { event: 'startup', reason: error.message }))
    process.exitCode = 1
  })
}
