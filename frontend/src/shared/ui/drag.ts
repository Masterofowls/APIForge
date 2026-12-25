import type { DndContextProps } from '@dnd-kit/core';

const silent = () => undefined;

/** Dragging is for a pointer; the keyboard moves items through the menu, so nothing is announced. */
export const silentDrag: DndContextProps['accessibility'] = {
  screenReaderInstructions: { draggable: '' },
  announcements: {
    onDragStart: silent,
    onDragOver: silent,
    onDragEnd: silent,
    onDragCancel: silent,
  },
};
