import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const REST_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN

const SITE_KEY = 'portfolio:views'
const PROJECT_KEY = 'portfolio:views:projects'
const DEDUPE_SECONDS = 60 * 60 * 24

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/
const VISITOR_RE = /^[a-zA-Z0-9_-]{8,80}$/

interface RedisResponse<T> {
  result?: T
  error?: string
}

async function redis<T>(command: (string | number)[]): Promise<T> {
  if (!REST_URL || !REST_TOKEN) throw new Error('Missing KV credentials')

  const response = await fetch(REST_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REST_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
  })

  if (!response.ok) throw new Error(`KV responded with ${response.status}`)

  const data = (await response.json()) as RedisResponse<T>
  if (data.error) throw new Error(data.error)
  if (data.result === undefined) throw new Error('Empty KV response')
  return data.result
}

/** Returns true only for the first request with this key inside the TTL window. */
async function firstTime(key: string): Promise<boolean> {
  const result = await redis<string | null>(['SET', key, '1', 'EX', DEDUPE_SECONDS, 'NX'])
  return result === 'OK'
}

function toCounts(values: Record<string, string>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(values ?? {}).map(([slug, value]) => [slug, Number(value) || 0])
  )
}

export async function GET() {
  if (!REST_URL || !REST_TOKEN) {
    return NextResponse.json({ total: 0, projects: {}, configured: false })
  }

  try {
    const [site, projects] = await Promise.all([
      redis<Record<string, string>>(['HGETALL', SITE_KEY]),
      redis<Record<string, string>>(['HGETALL', PROJECT_KEY]),
    ])

    return NextResponse.json({
      total: Number(site.total ?? 0) || 0,
      projects: toCounts(projects),
      configured: true,
    })
  } catch {
    return NextResponse.json(
      { total: 0, projects: {}, configured: true, error: true },
      { status: 502 }
    )
  }
}

export async function POST(request: Request) {
  if (!REST_URL || !REST_TOKEN) {
    return NextResponse.json({ ok: false, reason: 'not_configured' }, { status: 503 })
  }

  let body: { visitorId?: unknown; slug?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, reason: 'invalid_json' }, { status: 400 })
  }

  const visitorId = typeof body.visitorId === 'string' ? body.visitorId : ''
  const slug = typeof body.slug === 'string' ? body.slug : ''

  if (!VISITOR_RE.test(visitorId)) {
    return NextResponse.json({ ok: false, reason: 'invalid_visitor' }, { status: 400 })
  }
  if (slug && !SLUG_RE.test(slug)) {
    return NextResponse.json({ ok: false, reason: 'invalid_slug' }, { status: 400 })
  }

  try {
    let countedSite = false
    let countedProject = false

    if (await firstTime(`${SITE_KEY}:visitor:${visitorId}`)) {
      await redis<number>(['HINCRBY', SITE_KEY, 'total', 1])
      countedSite = true
    }

    if (slug && (await firstTime(`${PROJECT_KEY}:visitor:${visitorId}:${slug}`))) {
      await redis<number>(['HINCRBY', PROJECT_KEY, slug, 1])
      countedProject = true
    }

    return NextResponse.json({ ok: true, countedSite, countedProject })
  } catch {
    return NextResponse.json({ ok: false, reason: 'kv_error' }, { status: 502 })
  }
}
