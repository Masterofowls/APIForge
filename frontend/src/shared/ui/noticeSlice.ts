import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

type Notice = { id: number; text: string; severity: 'success' | 'info' | 'error' };

const noticeSlice = createSlice({
  name: 'notice',
  initialState: { current: null as Notice | null, nextId: 1 },
  reducers: {
    noticeShown(state, { payload }: PayloadAction<Omit<Notice, 'id'>>) {
      state.current = { ...payload, id: state.nextId };
      state.nextId += 1;
    },
    noticeClosed(state) {
      state.current = null;
    },
  },
});

export const { noticeShown, noticeClosed } = noticeSlice.actions;
export default noticeSlice.reducer;
