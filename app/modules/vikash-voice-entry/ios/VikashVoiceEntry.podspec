Pod::Spec.new do |s|
  s.name = 'VikashVoiceEntry'
  s.version = '1.0.0'
  s.summary = 'ViKash Control Center voice entry'
  s.homepage = 'https://github.com/vla2005/vikash'
  s.license = 'MIT'
  s.author = 'ViKash'
  s.source = { :git => 'https://github.com/vla2005/vikash.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
end
