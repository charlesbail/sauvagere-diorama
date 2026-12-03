import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parse, serialise, validate } from '@/src/demo/scenery/format'

/*
 * Sandbox layout editor: reads and writes src/house/config/scenery.ts.
 * Development only (`next dev`); any other environment gets a 404 and nothing touches the disk.
 */

export const dynamic = 'force-dynamic'

const FILE = path.join(process.cwd(), 'src', 'house', 'config', 'scenery.ts')
const isDev = process.env.NODE_ENV === 'development'
const refuse = () => Response.json({ error: 'The scenery editor route only runs in development.' }, { status: 404 })

export async function GET() {
  if (!isDev) return refuse()
  const text = await readFile(FILE, 'utf8')
  return Response.json({ layout: parse(text) })
}

export async function POST(req: Request) {
  if (!isDev) return refuse()
  let layout
  try {
    layout = validate((await req.json()).layout)
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
  const current = await readFile(FILE, 'utf8')
  const next = serialise(layout, current)
  // Unchanged → no write, no hot reload.
  if (next !== current) await writeFile(FILE, next, 'utf8')
  return Response.json({ layout: parse(next), written: next !== current })
}
