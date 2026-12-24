import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@atom63/ui-react'
import { useI18n } from '../../i18n/context'
import type { ToolSession } from '../../hooks/useToolSession'

/** The tool switcher that reads as the page title in the top bar's breadcrumb. */
export function ToolCrumb({ session, onPick }: { session: ToolSession; onPick: (id: string) => void }) {
  const { t: tr } = useI18n()
  const { tool, tools } = session
  return (
    <Select items={tools.map((item) => ({ value: item.id, label: item.name }))} value={tool.id} onValueChange={(next) => next != null && onPick(String(next))}>
      <SelectTrigger id="tool" size="sm" variant="ghost" aria-label={`${tr('tool.picker')}: ${tool.name}`} className="tool-crumb">
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {tools.map((item) => (
          <SelectItem key={item.id} value={item.id} data-value={item.id}>
            {item.name}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}
