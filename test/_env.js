// Imported first by every test: isolated, credential-free configuration.
process.env.NODE_ENV = "test";
process.env.SWASTAM_SKIP_ENV_FILE = "1";
process.env.MEDIA_DRIVER = "local";
process.env.JWT_ACCESS_SECRET = "test-access-secret-0123456789-abcdefghijklmnop";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-0123456789-abcdefghijklmno";
process.env.COOKIE_SECRET = "test-cookie-secret-0123456789-abcdefghijklmnopq";
process.env.ADMIN_URL = "http://admin.test";
process.env.CLIENT_URL = "http://site.test";
process.env.API_BASE_URL = "http://api.test";
process.env.SMTP_HOST = "";
process.env.LEGACY_SHEET_URL = "";
process.env.DEPLOY_HOOK_URL = "";
