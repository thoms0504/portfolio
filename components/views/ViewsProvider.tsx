'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

interface ViewsState {
  total: number
  projects: Record<string, number>
}

interface ViewsContextValue extends ViewsState {
  ready: boolean
  recordProjectView: (slug: string) => void
}

const VISITOR_KEY = 'portfolio-visitor-id'
const SITE_SENT_KEY = 'portfolio-site-view-sent'

const ViewsContext = createContext<ViewsContextValue>({
  total: 0,
  projects: {},
  ready: false,
  recordProjectView: () => {},
})

function getVisitorId(): string {
  try {
    const saved = localStorage.getItem(VISITOR_KEY)
    if (saved) return saved
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    localStorage.setItem(VISITOR_KEY, id)
    return id
  } catch {
    return `anon-${Date.now()}-${Math.random().toString(36).slice(2)}`
  }
}

export function ViewsProvider({ children }: { children: React.ReactNode }) {
  const [views, setViews] = useState<ViewsState>({ total: 0, projects: {} })
  const [ready, setReady] = useState(false)
  const visitorRef = useRef('')

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/views', { cache: 'no-store' })
      if (!response.ok) return
      const data = (await response.json()) as Partial<ViewsState>
      setViews({
        total: Number(data.total ?? 0) || 0,
        projects:
          data.projects && typeof data.projects === 'object'
            ? Object.fromEntries(
                Object.entries(data.projects).map(([slug, value]) => [slug, Number(value) || 0])
              )
            : {},
      })
    } catch {
      /* analytics must never break the portfolio */
    }
  }, [])

  const send = useCallback(
    async (slug?: string) => {
      const visitorId = visitorRef.current
      if (!visitorId) return
      try {
        const response = await fetch('/api/views', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visitorId, slug }),
        })
        if (response.ok) await refresh()
      } catch {
        /* analytics must never break the portfolio */
      }
    },
    [refresh]
  )

  useEffect(() => {
    visitorRef.current = getVisitorId()

    let alreadySent = false
    let canStore = false
    try {
      alreadySent = sessionStorage.getItem(SITE_SENT_KEY) === '1'
      canStore = true
    } catch {
      /* storage may be blocked */
    }

    if (alreadySent) {
      void refresh()
    } else {
      if (canStore) {
        try {
          sessionStorage.setItem(SITE_SENT_KEY, '1')
        } catch {
          /* ignore */
        }
      }
      void send()
    }

    setReady(true)
  }, [refresh, send])

  const recordProjectView = useCallback((slug: string) => void send(slug), [send])

  const value = useMemo<ViewsContextValue>(
    () => ({ ...views, ready, recordProjectView }),
    [views, ready, recordProjectView]
  )

  return <ViewsContext.Provider value={value}>{children}</ViewsContext.Provider>
}

export function useViews(): ViewsContextValue {
  return useContext(ViewsContext)
}
