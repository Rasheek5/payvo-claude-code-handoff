# Flows / state machines
## Auth
Admin or merchant is invited by email -> link with token -> set password (rules in design system) -> verify email OTP (10 min, resend after 30 s) -> [merchant only: profile step] -> done -> redirect to their app. Forgot password: email -> reset link (15 min) -> new password -> success. Login: email+password -> email OTP -> session.
## Merchant onboarding
Invited -> Email Opened -> In Progress (8 steps, autosave) -> Submit -> Pending Review (admin Confirmations queue) -> Approved (subscription billing starts) | Rejected (reason emailed, can resubmit).
## Checkout
select method -> method screen (upi | card -> 3ds | paynow | bank | egiro) -> processing -> success | failure | expired (QR timeout). Failure offers retry / change method.
