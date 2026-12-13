# Product overview
**Payvo**: one API in front of regional payment vendors. Merchants (SMBs doing ~$10K–$500K/month) never integrate vendors directly.

## Plans (flat subscription)
| Plan | Price/mo | Notes |
|---|---|---|
| Starter | $99 | |
| Growth | $299 | |
| Business | $799 | |
| Enterprise | custom | merchant submits requirements text; sales follows up |
Annual billing = monthly x 10. Admins can create custom plans (Subscriptions screen: "+ Add Custom Plan").

## Countries and vendors
SG Stripe · IN Razorpay · MY Curlec · ID Xendit · TH Omise · PH Dragonpay · VN PayOS.
Methods include: cards, UPI, PayNow, eGIRO, NACH, FPX, Net Banking, 3DS.
Routing: the Mapper maps (country, method, currency) to a vendor with fallback; Risk Rules can block/flag.

## Roles
Admin panel roles (5): Super Admin, plus four lower roles (see rolePerms in admin prototype / docs/03). Merchants have their own users on merchant.payvo.io.
