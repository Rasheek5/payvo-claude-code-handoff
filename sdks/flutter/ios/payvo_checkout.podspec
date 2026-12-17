Pod::Spec.new do |s|
  s.name             = 'payvo_checkout'
  s.version          = '1.0.0'
  s.summary          = 'Payvo hosted checkout for Flutter, on the native Payvo iOS SDK.'
  s.homepage         = 'https://docs.payvo.io/sdks/flutter'
  s.license          = { :type => 'MIT' }
  s.author           = { 'Payvo' => 'developers@payvo.io' }
  s.source           = { :path => '.' }
  # The plugin, plus the Payvo iOS SDK's sources, copied in before publishing
  # (tool/vendor_ios.sh) so the plugin needs no other pod.
  s.source_files     = 'Classes/**/*.swift'
  s.dependency 'Flutter'
  s.platform         = :ios, '15.0'
  s.swift_version    = '5.9'
  s.frameworks       = 'UIKit', 'WebKit'
end
