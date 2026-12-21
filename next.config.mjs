/** @type {import('next').NextConfig} */
const api = process.env.API_URL || `http://127.0.0.1:${process.env.API_PORT || 4000}`;

const nextConfig = {
  poweredByHeader: false,
  async rewrites() {
    // Local dev only: `next dev` on :3000 forwards API requests to Fastify.
    // On Heroku the public gateway is Fastify itself, so /api never reaches Next.
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};
export default nextConfig;
