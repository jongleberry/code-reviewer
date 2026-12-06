# chore: drop users.phone_number from production

Phone numbers are no longer collected. This migration drops the column from the production
database on the next deploy. There is no export of the existing values.
