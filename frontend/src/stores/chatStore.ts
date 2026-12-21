import { create } from 'zustand';
import type { ChatMessage } from '@/types/protocol';
import { chatTripPlan } from '@/services/api';
import { ApiRequestError } from '@/services/http';
import { useTripStore } from './tripStore';

export interface UiChatMessage extends ChatMessage {
  id: string;
  createdAt: string;
  updatedPlan?: boolean;
}

export interface ChatStoreState {
  messages: UiChatMessage[];
  isSending: boolean;
  chatError: string | null;

  sendMessage: (content: string) => Promise<void>;
  cancelSending: () => void;
  clearChat: () => void;
}

let chatAbortController: AbortController | null = null;

export const useChatStore = create<ChatStoreState>((set, get) => ({
  messages: [
    {
      id: 'welcome_msg',
      role: 'assistant',
      content:
        '你好！生成行程后，你可以随时对我说“把第1天下午换成室内博物馆”、“把选中的这站删掉”或“第2天改成全程打车”，我会同步更新路线与预算。',
      createdAt: new Date().toISOString(),
    },
  ],
  isSending: false,
  chatError: null,

  sendMessage: async (content) => {
    const trimmed = content.trim();
    if (!trimmed || get().isSending) return;

    const tripState = useTripStore.getState();
    if (!tripState.tripPlan) {
      set({ chatError: '请先生成一份初始行程，再进行对话微调' });
      return;
    }

    const userMsg: UiChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const historyForApi: ChatMessage[] = get()
      .messages.filter((m) => m.id !== 'welcome_msg')
      .slice(-10)
      .map(({ role, content: c }) => ({ role, content: c }));

    const controller = new AbortController();
    chatAbortController = controller;

    set((s) => ({
      messages: [...s.messages, userMsg],
      isSending: true,
      chatError: null,
    }));

    try {
      const activeDay =
        typeof tripState.activeDayIndex === 'number'
          ? tripState.activeDayIndex
          : undefined;

      const res = await chatTripPlan(
        {
          message: trimmed,
          trip_plan: tripState.tripPlan,
          history: historyForApi,
          active_day_index: activeDay,
          selected_stop_id: tripState.selectedStopId ?? undefined,
        },
        controller.signal
      );

      if (res.updated && res.trip_plan) {
        useTripStore.getState().applyAiUpdatedPlan(res.trip_plan, activeDay);
      }

      const assistantMsg: UiChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply || (res.updated ? '已为你更新行程与地图路线。' : '已收到。'),
        createdAt: new Date().toISOString(),
        updatedPlan: res.updated,
      };

      set((s) => ({
        messages: [...s.messages, assistantMsg],
        isSending: false,
      }));
    } catch (err) {
      if (err instanceof ApiRequestError && err.isCancelled) {
        set({ isSending: false });
        return;
      }
      const msg = err instanceof Error ? err.message : '对话请求失败';
      set({ isSending: false, chatError: msg });
    } finally {
      if (chatAbortController === controller) {
        chatAbortController = null;
      }
    }
  },

  cancelSending: () => {
    if (chatAbortController) {
      chatAbortController.abort();
      chatAbortController = null;
    }
    set({ isSending: false });
  },

  clearChat: () =>
    set({
      chatError: null,
      messages: [
        {
          id: 'welcome_msg',
          role: 'assistant',
          content: '对话记录已清空，你可以继续用自然语言微调当前行程。',
          createdAt: new Date().toISOString(),
        },
      ],
    }),
}));
