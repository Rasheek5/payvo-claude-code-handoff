# Design system (exact)
Fonts: Inter 400/500/600/700; JetBrains Mono for amounts, IDs, keys.
```
--violet:#6C47FF; --violet-soft:#EEF0FF; --violet-mid:#C7CAFF
--emerald:#059669; --coral:#DC2626; --amber:#D97706; --blue:#2563EB
--bg:#F7F7F8; --surface:#FFFFFF; --surface2:#F9F9FA
--border:#E5E7EB; --text:#111827; --text-2:#374151; --text-3:#6B7280; --text-4:#9CA3AF
--radius:8px; --radius-lg:12px
```
- Button `.btn`: padding .45rem .875rem, 13px, weight 500. Primary = violet fill.
- Admin layout: 240-ish px left sidebar (logo "Payvo" + "Admin" pill, grouped nav, user card at bottom), top bar with breadcrumb, search (⌘K), bell, avatar.
- Auth pages: violet left brand panel with grid overlay + white form panel; OTP = 6-column grid of boxes.
- Checkout responsive: <=640px bottom sheet (full width, 92vh); tablet 420px centered card; desktop 440px centered.
- Password rule: 12+ chars, upper-case, number, special char; strength meter.
Extract these into a shared tokens file / Tailwind config / CSS variables in the real app.
