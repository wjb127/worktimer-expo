// 웹(PWA)에는 광고를 붙이지 않는다 — 네이티브 SDK 전용.
export function bannerUnitId(): string | null {
  return null;
}
export function initAds(): Promise<boolean> {
  return Promise.resolve(false);
}
export function needsPrivacyOptions(): Promise<boolean> {
  return Promise.resolve(false);
}
export async function showPrivacyOptions(): Promise<void> {}
