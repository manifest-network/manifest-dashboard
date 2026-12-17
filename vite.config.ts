import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

const proxyTarget = process.env.VITE_RPC_PROXY_TARGET || 'http://localhost:3000';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter(),
			// SvelteKit adds the response nonce to hydration and streamed data scripts.
			csp: {
				mode: 'nonce',
				directives: {
					'default-src': ['self'],
					'base-uri': ['self'],
					'object-src': ['none'],
					'frame-ancestors': ['none'],
					'form-action': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self', 'data:'],
					'connect-src': ['self']
				}
			},
			preprocess: vitePreprocess()
		})
	],
	ssr: {
		noExternal: process.env.NODE_ENV === 'production' ? ['layerchart'] : []
	},
	optimizeDeps: {
		include: ['layerchart']
	},
	server: {
		proxy: {
			'/rpc': proxyTarget
		}
	}
});
