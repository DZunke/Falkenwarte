import { lazy, Suspense } from 'react'
import type { MarkdownEditorProps } from './TiptapEditor'

const TiptapEditor = lazy(() => import('./TiptapEditor'))

export default function MarkdownEditor(props: MarkdownEditorProps) {
  return (
    <Suspense fallback={<div className="min-h-24" aria-label="Editor wird geladen" />}>
      <TiptapEditor {...props} />
    </Suspense>
  )
}
