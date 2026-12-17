Pod::Spec.new do |s|
  s.name             = 'PayvoCheckout'
  s.version          = '1.0.0'
  s.summary          = "Payvo hosted checkout for iOS: open it and get the result."
  s.homepage         = 'https://docs.payvo.io/sdks/ios'
  s.license          = { :type => 'MIT' }
  s.author           = { 'Payvo' => 'developers@payvo.io' }
  s.source           = { :git => 'https://github.com/payvo/payvo-checkout-ios.git', :tag => s.version.to_s }
  s.ios.deployment_target = '15.0'
  s.swift_versions   = ['6.0']
  s.source_files     = 'Sources/PayvoCheckout/**/*.swift'
  s.frameworks       = 'UIKit', 'WebKit'
end
