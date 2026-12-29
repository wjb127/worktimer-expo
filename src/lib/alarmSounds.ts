// 필타임 알람음 — 리서치 사양(105 BPM, 1.3~2.6kHz, 멜로디형)으로 직접 합성한 4종.
// id 는 네이티브 파일 이름과 같다: iOS 번들 <id>.caf, Android res/raw/<id>.m4a (plugins/withAlarmSounds.js)
export type AlarmSoundId = 'ft_sunny' | 'ft_dawn' | 'ft_bell' | 'ft_tick' | 'ft_morning' | 'ft_sunrise' | 'ft_kalimba';

export const DEFAULT_ALARM_SOUND: AlarmSoundId = 'ft_sunny';

export const ALARM_SOUNDS: { id: AlarmSoundId; name: string; desc: string }[] = [
  { id: 'ft_sunny', name: '햇살 마림바', desc: '밝고 경쾌한 마림바 멜로디' },
  { id: 'ft_dawn', name: '새벽 비브라폰', desc: '부드럽게 깨우는 비브라폰' },
  { id: 'ft_bell', name: '맑은 벨', desc: '또렷한 종소리' },
  { id: 'ft_tick', name: '통통 우드블록', desc: '통통 튀는 리듬' },
  // 5~7: Stable Audio 2.5 로 생성(28초, 앞 3초 서서히 커짐)
  { id: 'ft_morning', name: '아침 마림바', desc: '마림바와 글로켄슈필, 처음부터 꽉 찬 멜로디' },
  { id: 'ft_sunrise', name: '해돋이 비브라폰', desc: '잔잔하게 시작해 점점 커지는 비브라폰' },
  { id: 'ft_kalimba', name: '칼림바 팝', desc: '칼림바·첼레스타의 촘촘한 리듬' },
];

// 저장된 값이 없거나 모르는 값이면 기본음(햇살 마림바)
export function resolveAlarmSound(id: string | undefined | null): AlarmSoundId {
  return ALARM_SOUNDS.some((s) => s.id === id) ? (id as AlarmSoundId) : DEFAULT_ALARM_SOUND;
}

export function alarmSoundName(id: string | undefined | null): string {
  const s = resolveAlarmSound(id);
  return ALARM_SOUNDS.find((x) => x.id === s)!.name;
}
