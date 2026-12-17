import Foundation
@testable import PayvoCheckout
import Testing

/// The cases every Payvo SDK runs (sdks/protocol/vectors.json).
nonisolated(unsafe) private let vectors: [String: Any] = { // read-only after load
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../protocol/vectors.json").standardized
    return try! JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: Any]
}()

private func objects(_ key: String) -> [[String: Any]] { vectors[key] as! [[String: Any]] }

@Suite("Protocol vectors")
struct ProtocolVectorsTests {
    @Test func sessionIds() {
        let ids = vectors["sessionIds"] as! [String: [String]]
        for id in ids["valid"]! { #expect(CheckoutProtocol.isSessionId(id), "\(id)") }
        for id in ids["invalid"]! { #expect(!CheckoutProtocol.isSessionId(id), "\(id)") }
    }

    @Test func checkoutBases() {
        let bases = vectors["checkoutBases"] as! [String: Any]
        for v in bases["valid"] as! [[String: String]] { #expect(CheckoutProtocol.normalizeBase(v["input"]!) == v["normalized"], "\(v)") }
        for input in bases["invalid"] as! [String] { #expect(CheckoutProtocol.normalizeBase(input) == nil, "\(input)") }
    }

    @Test func urls() {
        for v in objects("checkoutUrls") where v["origin"] == nil {
            let url = CheckoutProtocol.checkoutURL(base: v["base"] as! String, sessionId: v["sessionId"] as! String, platform: v["platform"] as! String)
            #expect(url.absoluteString == v["expected"] as? String)
        }
        for v in objects("resultUrls") {
            #expect(CheckoutProtocol.resultURL(base: v["base"] as! String, sessionId: v["sessionId"] as! String).absoluteString == v["expected"] as? String)
        }
    }

    @Test func navigation() {
        for v in objects("navigation") {
            let url = v["url"] as! String
            #expect(CheckoutProtocol.decide(base: v["base"] as! String, url: url).rawValue == v["decision"] as? String, "\(url)")
        }
    }

    @Test func results() {
        for v in objects("results") {
            let expected = v["expected"] as! [String: String]
            let wire = CheckoutProtocol.result(sessionId: v["sessionId"] as! String, body: v["response"]).dictionary
            #expect(wire["status"] == expected["status"], "\(expected)")
            #expect(wire["sessionId"] == expected["sessionId"])
            if let payment = expected["paymentId"] { #expect(wire["paymentId"] == payment) }
            if let code = expected["errorCode"] { #expect(wire["errorCode"] == code) }
        }
    }

    @Test func subframesMayOnlyLoadHttpsOrAbout() {
        #expect(CheckoutProtocol.allowSubframe("https://js.stripe.com/v3/elements"))
        #expect(CheckoutProtocol.allowSubframe("about:srcdoc"))
        #expect(!CheckoutProtocol.allowSubframe("http://js.stripe.com/"))
        #expect(!CheckoutProtocol.allowSubframe("javascript:alert(1)"))
    }

    @Test func wireForm() {
        #expect(CheckoutResult.completed(sessionId: "cs_1", paymentId: "pay_1").dictionary == ["status": "completed", "sessionId": "cs_1", "paymentId": "pay_1"])
        #expect(
            CheckoutResult.failed(sessionId: nil, error: CheckoutError(.networkError, "Offline")).dictionary
                == ["status": "failed", "errorCode": "network_error", "errorMessage": "Offline"]
        )
    }
}
