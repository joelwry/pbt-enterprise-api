import dotenv from 'dotenv';

dotenv.config();

export const config = {
  // Server
  PORT: parseInt(process.env.PORT || '5000', 10),
  NODE_ENV: process.env.NODE_ENV || 'development',
  API_VERSION: 'v1',

  // Database
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/pbt',

  // JWT
  JWT_SECRET: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'your-refresh-secret-change-in-production',
  JWT_EXPIRY: process.env.JWT_EXPIRY || '15m',
  JWT_REFRESH_EXPIRY: process.env.JWT_REFRESH_EXPIRY || '7d',

  // Email provider: smtp (Gmail/other SMTP) or resend (HTTPS API)
  EMAIL_PROVIDER: (process.env.EMAIL_PROVIDER || 'smtp').toLowerCase(),
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  EMAIL_FROM: process.env.EMAIL_FROM || process.env.SMTP_FROM || 'noreply@pbt.com',
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'noreply@pbt.com',
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || 'PBT',

  // Frontend (used to build links inside emails, e.g. password/account setup)
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',

  // Storage provider: local (default), cloudinary, or bunny
  STORAGE_PROVIDER: (process.env.STORAGE_PROVIDER || 'local').toLowerCase(),

  // Bunny Storage / CDN
  BUNNY_STORAGE_ZONE: process.env.BUNNY_STORAGE_ZONE || '',
  BUNNY_STORAGE_API_KEY: process.env.BUNNY_STORAGE_API_KEY || '',
  BUNNY_STORAGE_HOST: process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com',
  BUNNY_CDN_HOSTNAME: process.env.BUNNY_CDN_HOSTNAME || '',
  BUNNY_CDN_TOKEN_KEY: process.env.BUNNY_CDN_TOKEN_KEY || '',
  BUNNY_STREAM_TOKEN_AUTH_KEY: process.env.BUNNY_STREAM_TOKEN_AUTH_KEY || '',
  BUNNY_STREAM_LIBRARY_ID: process.env.BUNNY_STREAM_LIBRARY_ID || '',
  BUNNY_STREAM_API_KEY: process.env.BUNNY_STREAM_API_KEY || '',

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',

  // Stripe -- Price ids are no longer stored here; they live in the
  // TierPricing collection (see modules/pricing), seeded/managed via
  // PricingService so admin-set pricing overrides don't require a redeploy.
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || '',
  STRIPE_AUTOMATIC_TAX: (process.env.STRIPE_AUTOMATIC_TAX || 'false').toLowerCase(),

  // CORS
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:3000',

  // Security
  ENABLE_HELMET: process.env.ENABLE_HELMET || 'true',

  // Rate Limiting
  RATE_LIMIT_WINDOW: parseInt(process.env.RATE_LIMIT_WINDOW || '900000', 10), // 15 minutes
  RATE_LIMIT_MAX_REQUESTS: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),

  // Validation
  MAX_FILE_SIZE: parseInt(process.env.MAX_FILE_SIZE || '10485760', 10), // 10MB
  ALLOWED_FILE_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
};

export function validateConfig(): void {
  const requiredVars = [
    'JWT_SECRET',
    'JWT_REFRESH_SECRET',
    'MONGODB_URI',
  ];

  const missing = requiredVars.filter(key => !process.env[key]);

  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
}

/** Whether the selected email provider has the credentials it needs. */
export function isEmailProviderConfigured(): boolean {
  if (config.EMAIL_PROVIDER === 'resend') return Boolean(config.RESEND_API_KEY && (process.env.EMAIL_FROM || process.env.SMTP_FROM));
  if (config.EMAIL_PROVIDER === 'smtp') return Boolean(config.SMTP_USER && config.SMTP_PASS && config.EMAIL_FROM);
  return false;
}
