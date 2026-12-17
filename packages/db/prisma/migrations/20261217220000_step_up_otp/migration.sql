-- Step-up: a fresh email code before sensitive actions (docs/SECURITY.md, S2).
ALTER TYPE "OtpPurpose" ADD VALUE 'STEP_UP';
