import { useEffect, useState, type MouseEvent } from 'react';
import {
  closestCenter,
  DndContext,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import type { MenuAction } from '../../shared/ui/ActionsMenu';
import { silentDrag } from '../../shared/ui/drag';
import MethodLabel from '../../shared/ui/MethodLabel';
import { DURATION } from '../../shared/ui/motion';
import { visuallyHidden } from '../../shared/ui/tones';
import { useContextMenu } from '../../shared/ui/useContextMenu';
import { useSlidingIndicator } from '../../shared/ui/useSlidingIndicator';
import { isDirty, type RequestTab } from './workspaceSlice';

type Props = {
  tabs: RequestTab[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (tab: RequestTab) => void;
  onCreate: () => void;
  onMove: (tabId: string, overId: string) => void;
  actions: (tab: RequestTab) => MenuAction[];
};

export default function RequestTabs(props: Props) {
  const { tabs, activeId, onSelect, onClose, onCreate, onMove, actions } = props;
  const { t } = useTranslation();
  const { openMenu, menu } = useContextMenu();
  const [dragging, setDragging] = useState(false);
  const order = tabs.map((tab) => tab.id);
  const { containerRef, indicator } = useSlidingIndicator(`${activeId} ${order.join()}`, {
    border: '1px solid',
    borderColor: 'divider',
    bgcolor: 'background.default',
  });
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  useEffect(() => {
    containerRef.current
      ?.querySelector('[data-active]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, containerRef]);

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDragging(false);
    if (over && over.id !== active.id) onMove(String(active.id), String(over.id));
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[({ transform }) => ({ ...transform, y: 0 })]}
      accessibility={silentDrag}
      onDragStart={() => setDragging(true)}
      onDragCancel={() => setDragging(false)}
      onDragEnd={handleDragEnd}
    >
      <Stack
        component="nav"
        direction="row"
        ref={containerRef}
        aria-label={t('requests.tabs')}
        sx={{
          position: 'relative',
          alignItems: 'stretch',
          gap: 0.25,
          minWidth: 0,
          overflowX: 'auto',
          scrollbarWidth: 'thin',
        }}
      >
        {!dragging && indicator}
        <SortableContext items={order} strategy={horizontalListSortingStrategy}>
          {tabs.map((tab) => (
            <TabItem
              key={tab.id}
              tab={tab}
              active={tab.id === activeId}
              dragging={dragging}
              onSelect={() => onSelect(tab.id)}
              onClose={() => onClose(tab)}
              onMenu={(event, label) => openMenu(event, label, actions(tab))}
            />
          ))}
        </SortableContext>
        <IconButton
          aria-label={t('collections.new_request')}
          onClick={onCreate}
          sx={{ alignSelf: 'center', mx: 0.5 }}
          size="small"
        >
          <AddRoundedIcon />
        </IconButton>
      </Stack>
      {menu}
    </DndContext>
  );
}

type TabItemProps = {
  tab: RequestTab;
  active: boolean;
  dragging: boolean;
  onSelect: () => void;
  onClose: () => void;
  onMenu: (event: MouseEvent<HTMLElement>, label: string) => void;
};

function TabItem({ tab, active, dragging, onSelect, onClose, onMenu }: TabItemProps) {
  const { t } = useTranslation();
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: tab.id });
  const name = tab.name || t('requests.untitled');
  return (
    <Stack
      ref={setNodeRef}
      {...listeners}
      data-active={active || undefined}
      direction="row"
      onContextMenu={(event) => onMenu(event, `${t('common.actions')}: ${name}`)}
      onAuxClick={(event) => event.button === 1 && onClose()}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      sx={{
        position: 'relative',
        zIndex: isDragging ? 1 : undefined,
        alignItems: 'center',
        flexShrink: 0,
        pr: 0.5,
        borderRadius: 1,
        border: '1px solid transparent',
        bgcolor: isDragging || (dragging && active) ? 'background.default' : undefined,
        color: active ? 'text.primary' : 'text.secondary',
        '&:hover': { color: 'text.primary' },
      }}
    >
      <ButtonBase
        aria-current={active || undefined}
        title={name}
        onClick={onSelect}
        sx={{
          gap: 1,
          pl: 1.5,
          pr: 0.5,
          height: 32,
          fontSize: 14,
          transition: `color ${DURATION}ms`,
        }}
      >
        <MethodLabel method={tab.draft.method} />
        <Box
          component="span"
          sx={{
            maxWidth: 180,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {name}
        </Box>
        {isDirty(tab) && (
          <>
            <Box
              aria-hidden
              component="span"
              sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'primary.main' }}
            />
            <Box component="span" sx={visuallyHidden}>
              {t('requests.unsaved')}
            </Box>
          </>
        )}
      </ButtonBase>
      <IconButton
        size="small"
        aria-label={t('requests.close_tab', { name })}
        onClick={onClose}
        sx={{ width: 26, height: 26 }}
      >
        <CloseRoundedIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Stack>
  );
}
