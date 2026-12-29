// Skia 준비 상태 (iOS·Android). 네이티브는 앱에 Skia 가 들어 있어서 바로 쓸 수 있다.
// 웹은 skiaReady.web.ts 가 CanvasKit(wasm)을 먼저 불러온다.
export let skiaAvailable = true;

export function loadSkia(): Promise<boolean> {
  return Promise.resolve(skiaAvailable);
}
