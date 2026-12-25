# Uprevix

Uprevix is a full-stack skill-sharing and learning
workspace designed to help users discover skills,
organize their learning and explore skill exchanges.

## Technology Stack

- HTML5
- CSS3
- JavaScript
- Node.js
- Express.js
- MySQL
- Socket.IO
- JWT-based authentication

## Features

- User registration and authentication
- Personal profiles
- Skills management
- Skill discovery and catalog
- Dashboard
- Skill matching
- Exchange management
- Session scheduling
- Messaging
- Notifications
- Settings and privacy
- Administrative backend

## Development Status

This repository contains an initial development prototype.

Authentication, profile access, skill catalog and
frontend API integration have been implemented.

Matching, exchanges, sessions, messaging, notifications,
and settings remain restricted to authorized local
demo accounts. Some write actions are intentionally
disabled pending further testing.

This version is not intended for production deployment.

## Project Structure

    Uprevix/
    ├── frontend/
    │   ├── assets/
    │   ├── css/
    │   ├── js/
    │   └── HTML pages
    ├── backend/
    │   ├── controllers/
    │   ├── middleware/
    │   ├── routes/
    │   ├── services/
    │   ├── tests/
    │   └── scripts/
    ├── README.md
    └── .gitignore

## Local Development

Requirements:

- Node.js
- npm
- MySQL
- Configured local development environment

Install backend dependencies:

    cd backend
    npm ci

Start the backend after configuring the local
database and environment variables:

    node server.js

From the project root, serve only the frontend
directory on port 5500:

    python3 -m http.server 5500 --bind 127.0.0.1 --directory frontend

Open:

    http://127.0.0.1:5500/index.html

Local environment files, database data and private
security artifacts are excluded from this repository.

Sanitized database setup instructions will be added
in a future update.

## Verification Status

Latest local smoke and security verification:

- 15 HTML pages served successfully
- 371 local references verified
- 22 protected API endpoints verified
- 17 database permission checks passed
- 19 administrative security fingerprints verified
- 21 previous file fingerprints verified
- Zero unexpected fingerprint changes

The earlier backend regression milestone recorded
439 combined tests and 119 separate controller tests
passing. A fresh complete regression run remains pending
in an isolated test environment.

## Future Development

- Complete authorized write-operation testing
- Expand skill exchange functionality
- Complete messaging and notification workflows
- Extend moderation and privacy controls
- Production deployment and security review

## Author

Ganesh Ganguly

Uprevix - Learn. Exchange. Elevate.

## Pending credential review

Two security test files and the local concurrency fixture
are temporarily excluded pending credential and data review.
The complete regression suite is not yet reproducible
from this repository alone.
