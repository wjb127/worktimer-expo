import { ALARM_SOUNDS, DEFAULT_ALARM_SOUND, alarmSoundName, resolveAlarmSound } from './alarmSounds';

describe('alarmSounds', () => {
  it('기본음은 햇살 마림바', () => {
    expect(DEFAULT_ALARM_SOUND).toBe('ft_sunny');
    expect(alarmSoundName(undefined)).toBe('햇살 마림바');
  });
  it('모르는 값·빈 값은 기본음으로', () => {
    expect(resolveAlarmSound('nope')).toBe('ft_sunny');
    expect(resolveAlarmSound(null)).toBe('ft_sunny');
    expect(resolveAlarmSound('ft_bell')).toBe('ft_bell');
  });
  it('id 는 안드로이드 res/raw 이름 규칙(소문자·숫자·밑줄)을 지킨다', () => {
    for (const s of ALARM_SOUNDS) expect(s.id).toMatch(/^[a-z][a-z0-9_]*$/);
  });
});
