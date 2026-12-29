// 웹 전용: Skia 컴포넌트를 쓰기 전에 CanvasKit(wasm)을 불러온다.
// 실패하면 skiaAvailable=false 로 두고, 세계시계는 SVG 지구본으로 대체된다.
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

export let skiaAvailable = false;

const CANVASKIT_VERSION = '0.40.0'; // node_modules/canvaskit-wasm 버전과 맞춘다

export async function loadSkia(): Promise<boolean> {
  try {
    await LoadSkiaWeb({
      locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/canvaskit-wasm@${CANVASKIT_VERSION}/bin/full/${file}`,
    });
    skiaAvailable = true;
  } catch (e) {
    console.warn('[skia] CanvasKit 로드 실패, SVG 지구본으로 대체', e);
    skiaAvailable = false;
  }
  return skiaAvailable;
}
