# Swastam API

The backend for [swastaminteriors.com](https://swastaminteriors.com) and **Swastam Studio** (the admin app). Node 22, Express 5, MongoDB Atlas (Mongoose), Cloudinary.

Related repositories: [swastham-frontend](https://github.com/auxxweb/swastham-frontend) (website) · [swastham-adminpanel](https://github.com/auxxweb/swastham-adminpanel) (Swastam Studio).

## Quick start

```bash
npm install
npm run dev:memory   # throwaway in-memory MongoDB, seeded with the website content; prints a dev sign-in
```

With a real database:

```bash
cp .env.example .env         # fill in MONGODB_URI (+ Cloudinary for uploads). Never commit .env
npm run check                # what is / isn't configured (never prints secrets)
npm run seed -- --dry-run    # validate the import, writes nothing
npm run seed                 # import website content into EMPTY collections only
npm run create-admin         # first Super Admin from INITIAL_ADMIN_* (once)
npm run dev                  # http://localhost:4000/api/v1/health
```

| Command | What it does |
|---|---|
| `npm start` | Production server |
| `npm test` | 46 tests (in-memory MongoDB): auth, content workflow, leads, fallback behaviour, security |

## Docs

[Architecture](docs/ARCHITECTURE.md) · [API](docs/API_DOCUMENTATION.md) · [Database schema](docs/DATABASE_SCHEMA.md) · [Deployment](docs/DEPLOYMENT.md) · [Fallback system](docs/FALLBACK_SYSTEM.md)

## Security

All secrets (MongoDB, Cloudinary, JWT, SMTP) live only in this server's environment. The API refuses to start in production with missing or weak secrets.

Other protections:
- bcrypt password hashes, 15-minute access tokens and rotating HttpOnly refresh cookies
- a custom admin header plus an allowed origin (CSRF protection)
- rate limits, helmet, strict CORS and sanitised input
- leads are never available through public endpoints

`seeders/data/fallback.json` is generated from the website's built-in content (`npm run export:fallback` in the website repo, with both repos side by side).
