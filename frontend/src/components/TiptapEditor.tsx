import { useEffect, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import Image from '@tiptap/extension-image'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Bold, Code, Italic, List, ListOrdered } from 'lucide-react'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'

// Keep embedded Markdown images editable without fetching a remote URL on page load.
const MarkdownImage = Image.extend({
  renderHTML({ node }) {
    return ['span', { class: 'text-muted-foreground' }, node.attrs.alt || 'Bild']
  },
}).configure({ inline: true })
const extensions = [
  MarkdownImage,
  StarterKit.configure({ link: { openOnClick: false } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit,
  Markdown,
]

export type MarkdownEditorProps = {
  id: string
  label: string
  value: string
  onChange: (markdown: string) => void
}
export default function TiptapEditor({ id, label, value, onChange }: MarkdownEditorProps) {
  const [source, setSource] = useState(false)
  const editor = useEditor({
    extensions,
    content: value,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        id,
        role: 'textbox',
        'aria-label': label,
        'aria-multiline': 'true',
        class: 'task-markdown min-h-24 p-3 text-sm focus:outline-none',
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown()),
  })
  const active = useEditorState({
    editor,
    selector: ({ editor }) =>
      ['bold', 'italic', 'bulletList', 'orderedList'].map((mark) => editor?.isActive(mark) ?? false),
  })
  useEffect(() => {
    if (editor && !source && editor.getMarkdown() !== value) {
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false })
    }
  }, [editor, source, value])
  const formats = [
    { label: 'Fett', icon: Bold, apply: () => editor?.chain().focus().toggleBold().run() },
    { label: 'Kursiv', icon: Italic, apply: () => editor?.chain().focus().toggleItalic().run() },
    { label: 'Aufzählung', icon: List, apply: () => editor?.chain().focus().toggleBulletList().run() },
    {
      label: 'Nummerierte Liste',
      icon: ListOrdered,
      apply: () => editor?.chain().focus().toggleOrderedList().run(),
    },
  ]
  return (
    <div className="min-w-0 rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
      <div
        role="group"
        aria-label={'Formatierung für ' + label}
        className="flex flex-wrap items-center gap-1 border-b p-1"
      >
        {!source &&
          formats.map(({ label, icon: Icon, apply }, i) => (
            <Button
              key={label}
              type="button"
              size="icon-sm"
              variant={active?.[i] ? 'secondary' : 'ghost'}
              aria-label={label}
              title={label}
              aria-pressed={active?.[i] ?? false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={apply}
            >
              <Icon />
            </Button>
          ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto"
          aria-pressed={source}
          onClick={() => setSource(!source)}
        >
          <Code />
          Markdown
        </Button>
      </div>
      {source ? (
        <Textarea
          aria-label={label}
          id={id}
          className="border-0 font-mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  )
}
