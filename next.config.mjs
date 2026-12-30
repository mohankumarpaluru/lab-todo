/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Content-Security-Policy-Report-Only',
    value: [
      "default-src 'self'",
      "img-src 'self' data: blob: https:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
]

const noStoreHeaders = [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }]

/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: '/todo',
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      // Paths here are relative to basePath (/todo) unless marked otherwise.
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/manifest.webmanifest',
        headers: [
          { key: 'Content-Type', value: 'application/manifest+json; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
        ],
      },
      { source: '/', headers: noStoreHeaders },
      { source: '/today', headers: noStoreHeaders },
      { source: '/login', headers: noStoreHeaders },
      { source: '/boards/:path*', headers: noStoreHeaders },
      { source: '/admin/:path*', headers: noStoreHeaders },
    ]
  },
  async redirects() {
    return [{ source: '/', destination: '/todo', permanent: false, basePath: false }]
  },
}

export default nextConfig
