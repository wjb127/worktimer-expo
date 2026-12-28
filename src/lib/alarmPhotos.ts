import { Directory, File, Paths } from 'expo-file-system';

// 사진 미션 기준 사진 — 기기 안(문서 폴더)에만 둔다. 서버로 보내지 않는다.
// 파일 이름은 알람 id 와 같아서, 재알람(rootId)으로 울려도 같은 사진을 찾는다.

function dir(): Directory {
  const d = new Directory(Paths.document, 'alarm-photos');
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export function referencePhoto(alarmId: string): File {
  return new File(dir(), `${alarmId.toUpperCase()}.jpg`);
}

export function hasReferencePhoto(alarmId: string): boolean {
  try {
    return referencePhoto(alarmId).exists;
  } catch {
    return false;
  }
}

// 카메라가 준 임시 파일을 기준 사진 자리로 옮긴다(덮어쓰기)
export function saveReferencePhoto(alarmId: string, tempUri: string): string {
  const target = referencePhoto(alarmId);
  if (target.exists) target.delete();
  new File(tempUri).copy(target);
  return target.uri;
}

export function deleteReferencePhoto(alarmId: string): void {
  try {
    const f = referencePhoto(alarmId);
    if (f.exists) f.delete();
  } catch {
    // 없으면 그만
  }
}
