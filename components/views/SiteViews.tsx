'use client'

import { Eye } from 'lucide-react'
import { Tx } from '@/components/i18n/Tx'
import { useViews } from './ViewsProvider'

export function SiteViews() {
  const { total, ready } = useViews()

  if (!ready || total <= 0) return null

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Portfolio views">
      <Eye size={12} aria-hidden="true" />
      <Tx en={`${total} views`} id={`${total} kali dilihat`} />
    </span>
  )
}
