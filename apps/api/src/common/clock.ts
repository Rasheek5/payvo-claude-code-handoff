/** Injectable time source so OTP/token expiry can be tested deterministically. */
export abstract class Clock {
  abstract now(): Date;
}

export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}
