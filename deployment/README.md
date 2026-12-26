# Uprevix Database Deployment

## Requirements

- MySQL 8 compatible database server
- A newly created empty database
- A dedicated application database account

## Import order

1. Import schema.sql into the empty database.
2. Import skills.sql into the same database once.
3. Configure backend environment variables separately.

## Included

- 15 database tables
- 26 foreign keys
- 8 check constraints
- 2 generated columns
- 27 public catalog skills

## Privacy and Security

No personal user records, passwords, demo accounts,
environment secrets or original database backups are included.

Use a least-privileged application database account.
Never commit real environment credentials.

Full production runtime verification remains pending.
