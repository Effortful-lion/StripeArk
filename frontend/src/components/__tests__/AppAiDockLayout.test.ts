// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { useTripStore } from '@/stores/tripStore';
import { useAuthStore } from '@/stores/authStore';
import { makeTestPlan } from '@/utils/__tests__/fixture';

vi.mock('@/components/MapCanvas', () => ({
  MapCanvas: () => React.createElement('div', { 'data-testid': 'map-canvas' }),
}));

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return {
    ...actual,
    checkHealth: vi.fn().mockResolvedValue({
      ok: true,
      llm_ready: true,
      amap_ready: true,
    }),
    getShortShare: vi.fn(),
    chatTripPlanStream: vi.fn(),
  };
});

describe('桌面端 AI 侧栏与地图收起布局', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null, profile: null, authModalOpen: false });
    useTripStore.setState({
      tripPlan: makeTestPlan(),
      savedPlans: [],
      undoStack: [],
      isFormModalOpen: false,
      mobileSheetSnap: 'half',
      isMobileChatOpen: false,
      desktopAiDock: false,
      desktopMapCollapsed: false,
      aiUpdatedDayIndex: null,
      healthStatus: { ok: true, llm_ready: true, amap_ready: true },
      healthChecking: false,
      healthError: null,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('点击「展开侧栏」后 AI 面板与行程规划同屏，收起后回到行内面板', async () => {
    await act(async () => {
      render(React.createElement(App));
      await Promise.resolve();
    });

    expect(screen.queryByTestId('desktop-ai-dock')).toBeNull();
    expect(screen.getByText('AI 路线微调助手')).not.toBeNull();

    const openBtn = screen.getByRole('button', { name: /展开侧栏/ });
    await act(async () => {
      fireEvent.click(openBtn);
    });

    expect(useTripStore.getState().desktopAiDock).toBe(true);
    expect(screen.getByTestId('desktop-ai-dock')).not.toBeNull();
    expect(screen.getByText('AI 行程助手')).not.toBeNull();
    // 行程工作台仍与侧栏并存，保证边改边看
    expect(screen.getByText('行程详情')).not.toBeNull();

    const closeBtn = screen.getByTitle('收起对话面板');
    await act(async () => {
      fireEvent.click(closeBtn);
    });

    expect(useTripStore.getState().desktopAiDock).toBe(false);
    expect(screen.queryByTestId('desktop-ai-dock')).toBeNull();
  });

  it('收起地图开关会更新状态，且行程工作台始终渲染', async () => {
    await act(async () => {
      render(React.createElement(App));
      await Promise.resolve();
    });

    const collapseBtn = screen.getByRole('button', { name: /收起地图/ });
    await act(async () => {
      fireEvent.click(collapseBtn);
    });

    expect(useTripStore.getState().desktopMapCollapsed).toBe(true);
    expect(screen.getByText('行程详情')).not.toBeNull();
  });
});
