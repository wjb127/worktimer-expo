const mockStartActivity = jest.fn();
const mockUpdateActivity = jest.fn();
const mockStopActivity = jest.fn();
const mockStorage = new Map<string, string>();
let mockPlatformOS = 'ios';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn((k: string) => Promise.resolve(mockStorage.get(k) ?? null)),
  setItem: jest.fn((k: string, v: string) => {
    mockStorage.set(k, v);
    return Promise.resolve();
  }),
  removeItem: jest.fn((k: string) => {
    mockStorage.delete(k);
    return Promise.resolve();
  }),
}));

jest.mock('expo-live-activity', () => ({
  startActivity: (...args: unknown[]) => mockStartActivity(...args),
  updateActivity: (...args: unknown[]) => mockUpdateActivity(...args),
  stopActivity: (...args: unknown[]) => mockStopActivity(...args),
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
  },
}));

function load() {
  return require('./liveActivity') as typeof import('./liveActivity');
}

const expectedBrandImages = {
  imageName: 'filltime-mark',
  dynamicIslandImageName: 'filltime-mark-island',
};

describe('liveActivity 브랜드 이미지', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockStorage.clear();
    mockPlatformOS = 'ios';
    mockStartActivity.mockReturnValue('activity-1');
  });

  it('시작 상태와 이미지 레이아웃 설정을 함께 전달한다', async () => {
    const { startLiveActivity } = load();

    await startLiveActivity(new Date(2026, 6, 18, 9, 30), 3600);

    expect(mockStartActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        ...expectedBrandImages,
        progressBar: { progress: 3600 / (8 * 3600) },
      }),
      expect.objectContaining({
        imagePosition: 'left',
        imageAlign: 'center',
        imageSize: { width: 36, height: 36 },
        contentFit: 'contain',
      })
    );
  });

  it('사용자 일일 목표(dailyGoalSeconds)를 진행률에 반영한다', async () => {
    const { startLiveActivity } = load();

    await startLiveActivity(new Date(2026, 6, 18, 9, 30), 7200, 4 * 3600);

    expect(mockStartActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        progressBar: { progress: 0.5 },
      }),
      expect.anything(),
    );
  });

  it('앱 재실행 후에도 저장된 activityId를 복원해 중복 생성 없이 종료한다', async () => {
    const first = load();
    await first.startLiveActivity(new Date(2026, 6, 18, 9, 30), 0);

    jest.resetModules();
    const second = load();
    await expect(second.isLiveActivityRunning()).resolves.toBe(true);
    await expect(second.endLiveActivity()).resolves.toBe(true);
    expect(mockStopActivity).toHaveBeenCalledWith(
      'activity-1',
      expect.objectContaining(expectedBrandImages),
    );
  });

  it('업데이트할 때 imageName을 빠뜨리지 않는다', async () => {
    const { startLiveActivity, updateLiveActivity } = load();
    await startLiveActivity(new Date(2026, 6, 18, 9, 30), 3600);

    await updateLiveActivity(10, 3600);

    expect(mockUpdateActivity).toHaveBeenCalledWith(
      'activity-1',
      expect.objectContaining(expectedBrandImages)
    );
  });

  it('종료 상태에도 브랜드 이미지를 유지한다', async () => {
    const { startLiveActivity, endLiveActivity } = load();
    await startLiveActivity(new Date(2026, 6, 18, 9, 30), 3600);

    await endLiveActivity();

    expect(mockStopActivity).toHaveBeenCalledWith(
      'activity-1',
      expect.objectContaining(expectedBrandImages)
    );
  });

  it('Android에서는 기존처럼 네이티브 모듈을 호출하지 않는다', async () => {
    mockPlatformOS = 'android';
    const { startLiveActivity, updateLiveActivity, endLiveActivity } = load();

    await expect(startLiveActivity(new Date(), 0)).resolves.toBeNull();
    await expect(updateLiveActivity(10, 0)).resolves.toBe(false);
    await expect(endLiveActivity()).resolves.toBe(false);
    expect(mockStartActivity).not.toHaveBeenCalled();
    expect(mockUpdateActivity).not.toHaveBeenCalled();
    expect(mockStopActivity).not.toHaveBeenCalled();
  });
});
