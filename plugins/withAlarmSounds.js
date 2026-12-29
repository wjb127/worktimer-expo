// 필타임 알람음(assets/sounds 전부)을 네이티브 프로젝트에 넣는다. 로컬 android·ios 폴더가 낡았으면 prebuild 하거나 직접 복사한다.
//  - iOS: assets/sounds/*.caf → 앱 번들 리소스(AlarmKit .named(), 로컬 알림 sound 가 이름으로 찾는다)
//  - Android: assets/sounds/*.m4a → res/raw(AlarmService 가 res/raw 이름으로 재생)
// 파일 이름은 소리 id 와 같다(ft_sunny 등). JS 목록은 src/lib/alarmSounds.ts.
const fs = require('fs');
const path = require('path');
const { withXcodeProject, withDangerousMod, IOSConfig } = require('expo/config-plugins');

const DIR = 'assets/sounds';

function list(root, ext) {
  const dir = path.join(root, DIR);
  return fs.readdirSync(dir).filter((f) => f.endsWith(ext));
}

const withIos = (config) =>
  withXcodeProject(config, (cfg) => {
    const root = cfg.modRequest.projectRoot;
    const name = cfg.modRequest.projectName;
    const srcRoot = IOSConfig.Paths.getSourceRoot(root);
    let project = cfg.modResults;
    for (const f of list(root, '.caf')) {
      fs.copyFileSync(path.join(root, DIR, f), path.join(srcRoot, f));
      if (!project.hasFile(`${name}/${f}`)) {
        project = IOSConfig.XcodeUtils.addResourceFileToGroup({
          filepath: `${name}/${f}`,
          groupName: name,
          isBuildFile: true,
          project,
        });
      }
    }
    cfg.modResults = project;
    return cfg;
  });

const withAndroid = (config) =>
  withDangerousMod(config, [
    'android',
    (cfg) => {
      const root = cfg.modRequest.projectRoot;
      const raw = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/raw');
      fs.mkdirSync(raw, { recursive: true });
      for (const f of list(root, '.m4a')) fs.copyFileSync(path.join(root, DIR, f), path.join(raw, f));
      return cfg;
    },
  ]);

module.exports = (config) => withAndroid(withIos(config));
