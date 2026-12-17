/** Card field formatting for the checkout. The test cards themselves are in @payvo/schemas (TEST_CARDS). */

/** "4242424242424242" -> "4242  4242  4242  4242" (prototype spacing). */
export const formatCardNumber = (raw: string) =>
  raw
    .replace(/\D/g, '')
    .slice(0, 16)
    .replace(/(.{4})/g, '$1  ')
    .trim();

export const formatExpiry = (raw: string) => {
  const v = raw.replace(/\D/g, '').slice(0, 4);
  return v.length >= 2 ? `${v.slice(0, 2)} / ${v.slice(2)}` : v;
};
