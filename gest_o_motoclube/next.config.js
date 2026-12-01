/** @type {import('next').NextConfig} */
const nextConfig = {
	allowedDevOrigins: ["127.0.0.1", "localhost"],
	turbopack: {},
	webpack: (config, { dev }) => {
		if (dev) {
			// Evita falhas intermitentes de cache (.next/dev/cache) no Windows.
			config.cache = false;
		}
		return config;
	},
};

module.exports = nextConfig;