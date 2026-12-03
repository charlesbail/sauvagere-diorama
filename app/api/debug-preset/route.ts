import { writeFile } from 'node:fs/promises'
import path from 'node:path'

/*
 * Sandbox debug panel: Save writes the tuning values to src/demo/debug-preset.json, which the
 * panel loads as its defaults. Development only (`next dev`); elsewhere a 404 and no disk access.
 */

export const dynamic = 'force-dynamic'

const FILE = path.join(process.cwd(), 'src', 'demo', 'debug-preset.json')
const isDev = process.env.NODE_ENV === 'development'

export async function POST(req: Request) {
  if (!isDev) return Response.json({ error: 'The debug preset route only runs in development.' }, { status: 404 })
  let values: Record<string, unknown>
  try {
    values = (await req.json()).values
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Expected { values: {...} }')
    for (const [k, v] of Object.entries(values)) {
      if (!['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`Bad value for ${k}`)
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 })
  }
  const text = JSON.stringify({ app: 'sauvagere-diorama', version: 1, values }, null, 2) + '\n'
  await writeFile(FILE, text, 'utf8')
  return Response.json({ written: true })
}
