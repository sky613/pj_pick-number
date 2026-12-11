import type { NextConfig } from 'next';
const config: NextConfig = { poweredByHeader: false, serverExternalPackages: ['sharp'], experimental: { serverActions: { bodySizeLimit: '6mb' } } };
export default config;

