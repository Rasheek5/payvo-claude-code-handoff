require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "payvo-react-native-checkout"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://docs.payvo.io/sdks/react-native"
  s.license      = package["license"]
  s.authors      = { "Payvo" => "developers@payvo.io" }
  s.platforms    = { :ios => "15.0" }
  s.source       = { :git => "https://github.com/payvo/payvo.git", :tag => "react-native-v#{s.version}" }

  # The bridge, plus the Payvo iOS SDK's sources, copied in at pack time (scripts/vendor-ios.mjs)
  # so the package needs no other pod.
  s.source_files = "ios/**/*.{m,swift}", "vendor/ios/**/*.swift"
  s.swift_version = "5.9"
  s.frameworks   = "UIKit", "WebKit"

  install_modules_dependencies(s)
end
