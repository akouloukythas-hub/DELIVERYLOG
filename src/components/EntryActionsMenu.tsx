import { DotsThreeVertical, PencilSimple, Trash } from '@phosphor-icons/react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

export function EntryActionsMenu({
  onOpen,
  onDelete,
}: {
  onOpen: () => void
  onDelete: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        aria-label="Ενέργειες"
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-transform duration-200 ease-out hover:bg-[var(--bg-subtle)] motion-reduce:transition-none data-open:rotate-90 data-[state=open]:rotate-90"
      >
        <DotsThreeVertical weight="bold" size={18} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onOpen}>
          <PencilSimple weight="regular" size={16} aria-hidden />
          Επεξεργασία
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onDelete} className="text-[var(--negative)]">
          <Trash weight="regular" size={16} aria-hidden />
          Διαγραφή
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
