# #1708 Order rows: cut a long customer name in the middle

## What the owner wants
After the #1706 comparison picture (2026-12-02) the owner kept the phone on the name line (1 line) and asked that a
long name be cut in the middle (`aa…bbb`), with the phone always shown in full.

## Why
A Vietnamese name ends with the given name, the part staff call the customer by. Cutting the tail loses exactly that
part: `Nguyễn Thị Thanh Hư…` could be Hương, Hường or Hưng.

## Constraints
- Display only: no API, shared package, rule, Prisma or env change. Installed apps are unaffected.
- iOS is the reference; Android matches it.
- Keep the row one line and the same height (#893 lean rows).
