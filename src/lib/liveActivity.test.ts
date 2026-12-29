// 필타임 Live Activity JS 래퍼 테스트 — 네이티브 모듈(modules/filltime-activity)은 모킹
const mockStart = jest.fn();
const mockUpdate = jest.fn();
const mockEnd = jest.fn();
const mockSetPhase = jest.fn();
let mockRunning = false;
let mockNativePresent = true;
let mockPlatformOS = 'ios';

jest.mock('../../modules/filltime-activity', () => ({
  get FilltimeActivity() {
    if (!mockNativePresent) return null;
    return {
      isSupported: () => true,
      isRunning: () => mockRunning,
      start: (...args: unknown[]) => mockStart(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
      end: (...args: unknown[]) => mockEnd(...args),
      setPhase: (...args: unknown[]) => mockSetPhase(...args),
    };
  },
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

describe('liveActivity (자체 네이티브 모듈)', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockRunning = false;
    mockNativePresent = true;
    mockPlatformOS = 'ios';
    mockStart.mockImplementation(async () => {
      mockRunning = true;
      return 'activity-1';
    });
    mockUpdate.mockResolvedValue(true);
    mockEnd.mockImplementation(async () => {
      const was = mockRunning;
      mockRunning = false;
      return was;
    });
  });

  it('세션 시작 시각·오늘 누적·목표를 넘기고 오늘 몫은 세션 시작부터 센다', async () => {
    const { startLiveActivity } = load();
    const now = new Date();
    const start = new Date(now.getTime() - 60_000); // 1분 전 시작 (같은 날)
    if (start.getDate() !== now.getDate()) return; // 자정 직후 실행이면 건너뜀

    await expect(startLiveActivity(start, 3600, 4 * 3600)).resolves.toBe('activity-1');
    expect(mockStart).toHaveBeenCalledWith(start.getTime(), 3600, start.getTime(), 4 * 3600);
  });

  it('목표 미설정이면 8시간을 쓴다', async () => {
    const { startLiveActivity } = load();
    await startLiveActivity(new Date(), 0);
    expect(mockStart.mock.calls[0][3]).toBe(8 * 3600);
  });

  it('어제 시작한 세션은 오늘 몫을 오늘 0시부터 센다', async () => {
    const { startLiveActivity } = load();
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const yesterday = new Date(midnight.getTime() - 2 * 3600_000);

    await startLiveActivity(yesterday, 0);
    expect(mockStart.mock.calls[0][0]).toBe(yesterday.getTime());
    expect(mockStart.mock.calls[0][2]).toBe(midnight.getTime());
  });

  it('기준값이 그대로면 update 를 다시 부르지 않는다 (10초 주기 호출 대비)', async () => {
    const { startLiveActivity, updateLiveActivity } = load();
    await startLiveActivity(new Date(), 3600, 8 * 3600);

    await updateLiveActivity(10, 3600, 8 * 3600);
    await updateLiveActivity(20, 3600, 8 * 3600);
    expect(mockUpdate).not.toHaveBeenCalled();

    await updateLiveActivity(30, 3600, 6 * 3600); // 목표 변경
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.calls[0][2]).toBe(6 * 3600);
  });

  it('실행 중인 Activity 가 없으면 update 는 false', async () => {
    const { updateLiveActivity } = load();
    await expect(updateLiveActivity(10, 0)).resolves.toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('앱 재시작 뒤에도 OS 상태로 실행 여부를 판단하고 종료한다', async () => {
    const first = load();
    await first.startLiveActivity(new Date(), 0);

    jest.resetModules();
    const second = load();
    await expect(second.isLiveActivityRunning()).resolves.toBe(true);
    await expect(second.endLiveActivity()).resolves.toBe(true);
    await expect(second.isLiveActivityRunning()).resolves.toBe(false);
  });

  it('앱 재시작 뒤 startTime 없이 update 하면 기존 OS 값을 덮어쓰지 않고, startTime 이 오면 정확히 복원한다', async () => {
    const first = load();
    const start = new Date();
    start.setMinutes(Math.max(0, start.getMinutes() - 30));
    await first.startLiveActivity(start, 1800, 8 * 3600);

    jest.resetModules();
    mockUpdate.mockClear();
    const second = load();
    await expect(second.updateLiveActivity(1800, 1800, 8 * 3600)).resolves.toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();

    await expect(second.updateLiveActivity(1800, 1800, 8 * 3600, start)).resolves.toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith(1800, start.getTime(), 8 * 3600);
  });

  it('endLiveActivity 는 이전 뽀모도로 phase 도 비워 다음 일반 세션에 붙지 않게 한다', async () => {
    const { startLiveActivity, setLiveActivityPhase, endLiveActivity } = load();
    await setLiveActivityPhase('집중 2/4', Date.now() + 60_000);
    await endLiveActivity();
    mockSetPhase.mockClear();
    await startLiveActivity(new Date(), 0);
    expect(mockSetPhase).not.toHaveBeenCalled();
  });

  it('네이티브 모듈이 없는 구빌드에서는 조용히 no-op', async () => {
    mockNativePresent = false;
    const { startLiveActivity, updateLiveActivity, endLiveActivity, isLiveActivityRunning } = load();
    await expect(startLiveActivity(new Date(), 0)).resolves.toBeNull();
    await expect(updateLiveActivity(10, 0)).resolves.toBe(false);
    await expect(endLiveActivity()).resolves.toBe(false);
    await expect(isLiveActivityRunning()).resolves.toBe(false);
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('Android 에서는 네이티브를 호출하지 않는다', async () => {
    mockPlatformOS = 'android';
    const { startLiveActivity, updateLiveActivity, endLiveActivity } = load();
    await expect(startLiveActivity(new Date(), 0)).resolves.toBeNull();
    await expect(updateLiveActivity(10, 0)).resolves.toBe(false);
    await expect(endLiveActivity()).resolves.toBe(false);
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockEnd).not.toHaveBeenCalled();
  });
});
