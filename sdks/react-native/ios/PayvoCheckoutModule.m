#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PayvoCheckoutModule, NSObject)

RCT_EXTERN_METHOD(open:(NSString *)sessionId
                  checkoutUrl:(nullable NSString *)checkoutUrl
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)

@end
