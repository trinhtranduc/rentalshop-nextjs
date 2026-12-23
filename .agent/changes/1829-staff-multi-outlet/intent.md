# Intent — Nhân viên làm việc ở nhiều chi nhánh

Issue: #1829 · Status: accepted

## Problem
`OUTLET_STAFF` and `OUTLET_INVENTORY` have one `outletId`. A staff member who works at two branches needs the owner to move them each time, or two accounts.

## Outcome
The merchant grants a staff user several branches (like #1763 does for `OUTLET_ADMIN`). On the web the staff user picks the branch they work in. Products, stock, orders, calendar, create-order follow the picked branch exactly as for a staff member of that branch.

## Different from #1763
#1763: the grant only lets an admin manage users. Here the grant is real work scope.

## Constraints
- Web only. Installed iOS/Android apps send nothing new and stay on the home branch.
- Additive API only (`api-compat-review`). Grant is read from the database on every request; a token never widens it.
- Staff price limits, cancelled-order rules, Vietnam civil days are untouched.
- Keep it simple (owner): one switcher, no new screens.

## Open questions (defaults in spec)
1. Roles: both `OUTLET_STAFF` and `OUTLET_INVENTORY`.
2. Attendance follows the picked branch.
3. Switching branch clears the web draft cart after asking.
