import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { apiJson } from '../api/client';

// 게스트 → 구글·애플 계정 연결(기록 그대로 승격) — 서버 POST /auth/link.
// 서버 응답:
//  upgraded       — 이 게스트 계정이 소셜 계정이 됨(새 토큰)
//  already_linked — 그 소셜 계정은 이미 다른 필타임 계정이 있음(전환은 사용자 선택)
//  already_social — 이미 소셜 계정(할 일 없음)

GoogleSignin.configure({
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
});

export type LinkProvider = 'google' | 'apple';

export type LinkOutcome =
  | { status: 'upgraded'; accessToken: string; refreshToken: string }
  | { status: 'already_linked'; provider: LinkProvider; credential: SocialCredential }
  | { status: 'already_social' }
  | { status: 'canceled' };

export interface SocialCredential {
  provider: LinkProvider;
  token: string; // 구글 idToken · 애플 identityToken
  authorizationCode?: string;
}

// 네이티브에서만 연결을 연다(웹 구글 로그인은 GIS 버튼 방식이라 이 흐름과 맞지 않는다)
export function linkProviders(): LinkProvider[] {
  if (Platform.OS === 'web') return [];
  return Platform.OS === 'ios' ? ['apple', 'google'] : ['google'];
}

function isCanceled(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === 'ERR_REQUEST_CANCELED' || code === 'SIGN_IN_CANCELLED' || code === '-5' || code === '12501';
}

export async function getSocialCredential(provider: LinkProvider): Promise<SocialCredential | null> {
  try {
    if (provider === 'google') {
      await GoogleSignin.hasPlayServices();
      const info = await GoogleSignin.signIn();
      const idToken = info.data?.idToken;
      if (!idToken) return null; // 사용자가 닫음
      return { provider, token: idToken };
    }
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!cred.identityToken) return null;
    return { provider, token: cred.identityToken, authorizationCode: cred.authorizationCode ?? undefined };
  } catch (e) {
    if (isCanceled(e)) return null;
    throw e;
  }
}

export async function linkGuest(provider: LinkProvider): Promise<LinkOutcome> {
  const credential = await getSocialCredential(provider);
  if (!credential) return { status: 'canceled' };
  const res = await apiJson<{ status: string; accessToken?: string; refreshToken?: string }>('/auth/link', {
    method: 'POST',
    body: JSON.stringify({
      provider,
      token: credential.token,
      authorizationCode: credential.authorizationCode,
    }),
  });
  if (res.status === 'upgraded' && res.accessToken && res.refreshToken) {
    return { status: 'upgraded', accessToken: res.accessToken, refreshToken: res.refreshToken };
  }
  if (res.status === 'already_linked') return { status: 'already_linked', provider, credential };
  return { status: 'already_social' };
}

// already_linked 일 때 사용자가 고르면 — 그 소셜 계정으로 로그인(지금 게스트 기록은 남지만 볼 수 없게 됨)
// 애플 인증 코드는 1회용(연결 시도 때 서버가 이미 썼을 수 있다) → 애플은 다시 로그인 창을 띄워 새로 받는다.
// 사용자가 닫으면 null.
export async function signInWithCredential(
  prev: SocialCredential,
): Promise<{ accessToken: string; refreshToken: string } | null> {
  const c = prev.provider === 'apple' ? await getSocialCredential('apple') : prev;
  if (!c) return null;
  if (c.provider === 'google') {
    return apiJson('/auth/google', { method: 'POST', body: JSON.stringify({ idToken: c.token }) });
  }
  return apiJson('/auth/apple', {
    method: 'POST',
    body: JSON.stringify({ identityToken: c.token, authorizationCode: c.authorizationCode }),
  });
}
