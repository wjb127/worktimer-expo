// 광고 제거 상태 — 스토어 확인 실패가 구매자에게 광고를 되살리지 않는지
const store: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => store[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    store[k] = v;
  }),
}));
const hasAdFree = jest.fn();
jest.mock('./purchases', () => ({ hasAdFree: () => hasAdFree() }));
jest.mock('react', () => ({ useEffect: jest.fn(), useState: jest.fn() }));

describe('광고 제거 상태', () => {
  beforeEach(() => {
    jest.resetModules();
    for (const k of Object.keys(store)) delete store[k];
    hasAdFree.mockReset();
  });

  it('스토어 확인이 실패하면(null) 저장된 구매 상태를 유지', async () => {
    store['filltime.adFree.v1'] = '1';
    hasAdFree.mockResolvedValue(null);
    const m = await import('./adFree');
    await m.refreshAdFree();
    expect(store['filltime.adFree.v1']).toBe('1');
  });

  it('스토어가 구매 없음(false)이라 하면 광고를 다시 보여 준다', async () => {
    store['filltime.adFree.v1'] = '1';
    hasAdFree.mockResolvedValue(false);
    const m = await import('./adFree');
    await m.refreshAdFree();
    expect(store['filltime.adFree.v1']).toBe('0');
  });

  it('구매하면 바로 저장', async () => {
    const m = await import('./adFree');
    m.setAdFree(true);
    await Promise.resolve();
    expect(store['filltime.adFree.v1']).toBe('1');
  });
});
