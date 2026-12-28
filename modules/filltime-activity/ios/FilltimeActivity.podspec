# 필타임 Live Activity 로컬 Expo 모듈 (잠금화면·다이내믹 아일랜드 타이머)
Pod::Spec.new do |s|
  s.name           = 'FilltimeActivity'
  s.version        = '1.0.0'
  s.summary        = '필타임 Live Activity 시작·갱신·종료'
  s.description    = '필타임 Live Activity 시작·갱신·종료 네이티브 모듈'
  s.author         = 'codeatlas'
  s.homepage       = 'https://filltime.app'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.swift_version  = '5.9'
  s.source_files   = '**/*.swift'
end
