import AsyncStorage from '@react-native-async-storage/async-storage';
import { DevSettings, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { applyTheme, ThemeName } from './colors';

const KEY = 'filltime.theme';

// 앱 시작 때: 저장된 테마를 읽어 색 토큰에 적용한다. 실패하면 기본 테마.
export async function bootTheme(): Promise<ThemeName> {
  let name: ThemeName = 'basic';
  try {
    const v = await AsyncStorage.getItem(KEY);
    if (v === 'glass' || v === 'basic' || v === 'neon') name = v;
  } catch {
    // 저장소를 못 읽어도 기본 테마로 계속
  }
  applyTheme(name);
  return name;
}

// 설정에서 테마를 바꾸면 저장 후 앱을 다시 불러온다(모든 화면 스타일을 새 색으로 다시 만들기 위해).
export async function setThemeAndReload(name: ThemeName) {
  await AsyncStorage.setItem(KEY, name);
  if (Platform.OS === 'web') {
    window.location.reload();
    return;
  }
  if (__DEV__) {
    DevSettings.reload();
    return;
  }
  await Updates.reloadAsync();
}
