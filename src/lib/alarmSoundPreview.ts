// 알람음 미리듣기(설정 화면 전용) — 순수 목록(alarmSounds.ts)과 나눠 테스트·대체 알림이 오디오 모듈을 안 물게 한다
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { AlarmSoundId } from './alarmSounds';

// 미리듣기 파일(m4a). 알람이 실제로 울릴 때는 네이티브 번들 파일을 쓴다
const FILES: Record<AlarmSoundId, number> = {
  ft_sunny: require('../../assets/sounds/ft_sunny.m4a'),
  ft_dawn: require('../../assets/sounds/ft_dawn.m4a'),
  ft_bell: require('../../assets/sounds/ft_bell.m4a'),
  ft_tick: require('../../assets/sounds/ft_tick.m4a'),
  ft_morning: require('../../assets/sounds/ft_morning.m4a'),
  ft_sunrise: require('../../assets/sounds/ft_sunrise.m4a'),
  ft_kalimba: require('../../assets/sounds/ft_kalimba.m4a'),
};

// 미리듣기 — 한 번에 하나만 재생한다
let player: AudioPlayer | null = null;
let playingId: AlarmSoundId | null = null;
let seq = 0;

export function stopAlarmPreview(): void {
  seq += 1;
  try {
    player?.remove();
  } catch {}
  player = null;
  playingId = null;
}

export async function playAlarmPreview(id: AlarmSoundId): Promise<void> {
  const same = playingId === id;
  stopAlarmPreview();
  if (same) return; // 같은 걸 다시 누르면 멈춤
  const file = FILES[id];
  if (!file) return;
  const mySeq = seq;
  try {
    await setAudioModeAsync({ playsInSilentMode: true });
    // 오디오 모드 전환 도중 다른 소리를 눌렀거나 편집창이 닫혔으면 재생하지 않는다
    if (mySeq !== seq) return;
    player = createAudioPlayer(file);
    playingId = id;
    player.play();
  } catch {
    if (mySeq === seq) stopAlarmPreview();
  }
}

export function previewingId(): AlarmSoundId | null {
  return playingId;
}
