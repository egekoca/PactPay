import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const database = new PGlite()
const id = (suffix) => `00000000-0000-4000-a000-${String(suffix).padStart(12, '0')}`
const terms = JSON.stringify({ destination: 'demo', plans: [] })

const newOrder = (key, reference = key) =>
  database.query(
    `INSERT INTO orders (id,merchant_id,booking_ref,destination,target_code,target_issuer,
       total_units,terms,status,version,primary_hold_seconds,backup_hold_seconds)
     VALUES ($1,$2,$3,'demo','USDC','issuer',3000000000,$4,'OPEN',1,600,600)`,
    [id(key), id(8), `BOOK${reference}`, terms],
  )
const newAttempt = (key, order, channel, stage) =>
  database.query(
    `INSERT INTO attempts (id,order_id,revision,network,channel,tx_seq,start_a,end_a,start_b,end_b,stage)
     VALUES ($1,$2,$3,'TESTNET',$4,10,100,200,201,400,$5)`,
    [id(key), id(order), key, channel, stage],
  )
const newParticipant = (order, participantId, address) =>
  database.query('INSERT INTO participants VALUES ($1,$2,$3,$4)', [
    id(order),
    participantId,
    participantId,
    address,
  ])

const payer = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB'
let checks = 0
async function refuses(work, code) {
  await assert.rejects(work, (error) => error.code === code)
  checks++
}

try {
  await database.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  await newOrder(1)
  await newOrder(2)
  await refuses(newOrder(3, 1), '23505')

  await newParticipant(1, 'ege', payer)
  await refuses(newParticipant(1, 'emir', payer), '23505')
  await refuses(newParticipant(1, 'deniz', 'not-an-address'), '23514')

  await newAttempt(10, 1, 'demo-A', 'UNKNOWN')
  await refuses(newAttempt(11, 1, 'demo-B', 'COLLECTING'), '23505')
  await refuses(newAttempt(12, 2, 'demo-A', 'COLLECTING'), '23505')
  await refuses(
    database.query(
      `INSERT INTO attempts (id,order_id,revision,network,channel,tx_seq,start_a,end_a,start_b,end_b,stage)
       VALUES ($1,$2,9,'TESTNET','gap',10,100,200,250,400,'COLLECTING')`,
      [id(14), id(2)],
    ),
    '23514',
  )

  await database.query(
    `INSERT INTO plans VALUES ($1,'A',repeat('a',64),'xdr','[]','{}',100),
     ($1,'B',repeat('b',64),'xdr','[]','{}',200)`,
    [id(10)],
  )
  await database.query("INSERT INTO approvals VALUES ($1,'A',repeat('a',64),'ege',$2,'01',now())", [
    id(10),
    payer,
  ])
  await refuses(
    database.query("INSERT INTO approvals VALUES ($1,'B',repeat('a',64),'ege',$2,'01',now())", [
      id(10),
      payer,
    ]),
    '23503',
  )
  await refuses(
    database.query("INSERT INTO approvals VALUES ($1,'A',repeat('a',64),'emir',$2,'01',now())", [
      id(10),
      payer,
    ]),
    '23505',
  )

  await database.query("INSERT INTO publish_jobs VALUES ('k1',$1,$2,'A',NULL,now())", [
    id(10),
    id(1),
  ])
  await refuses(
    database.query("INSERT INTO publish_jobs VALUES ('k2',$1,$2,'B',NULL,now())", [id(10), id(1)]),
    '23505',
  )

  await database.query("UPDATE attempts SET stage='SETTLED' WHERE id=$1", [id(10)])
  await database.query(
    "INSERT INTO settlements VALUES ($1,$2,'A',repeat('a',64),100,3000000000,now())",
    [id(1), id(10)],
  )
  await refuses(
    database.query(
      "INSERT INTO settlements VALUES ($1,$2,'B',repeat('b',64),101,3000000000,now())",
      [id(1), id(10)],
    ),
    '23505',
  )
  await refuses(
    database.query(
      "INSERT INTO settlements VALUES ($1,$2,'A',repeat('c',64),102,3000000000,now())",
      [id(2), id(10)],
    ),
    '23503',
  )
  await refuses(newAttempt(13, 1, 'demo-B', 'SETTLED'), '23505')
  await refuses(
    database.query("INSERT INTO refunds VALUES ($1,NULL,'CONFIRMED')", [id(1)]),
    '23514',
  )

  assert.equal(checks, 13)
  process.stdout.write(`SQL negative cases passed ${checks}\n`)
} finally {
  await database.close()
}
