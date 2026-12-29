import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { apiJson } from '../lib/api/client';
import { useAuth } from '../lib/auth/AuthContext';
import { track } from '../lib/analytics';
import { colors } from '../theme/colors';
import LoginScreen from './LoginScreen';

// 첫 설치 — 온보딩 뒤 로그인 벽 없이 게스트로 바로 시작한다.
// 기록은 설정에서 구글·애플 계정으로 옮겨 지킬 수 있다(/auth/link).
// 게스트 생성이 실패하면(오프라인 등) 평소 로그인 화면으로 떨어진다.
export default function AutoGuestStart() {
  const { signInWithTokens } = useAuth();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const pair = await apiJson<{ accessToken: string; refreshToken: string }>('/auth/guest', {
          method: 'POST',
          body: JSON.stringify({}),
        });
        track('guest_auto_start');
        await signInWithTokens(pair.accessToken, pair.refreshToken);
      } catch {
        setFailed(true);
      }
    })();
  }, [signInWithTokens]);

  if (failed) return <LoginScreen />;
  return (
    <View style={styles.wrap}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.text}>필타임을 준비하고 있어요</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: colors.surface },
  text: { fontSize: 15, color: colors.inkSub },
});
