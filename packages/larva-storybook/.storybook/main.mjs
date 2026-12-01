import larva from '../generated/config.js';

// In dev, each brand's render server is proxied under `/__brands/<id>` so
// pattern documents are same-origin with the preview (the token and
// theme-style controls read their stylesheets). The render server prefixes
// its own URLs with the header's value.
const proxy = Object.fromEntries(
	larva.brands
		.filter( ( brand ) => brand.renderServerUrl )
		.map( ( brand ) => [
			brand.base,
			{
				target: brand.renderServerUrl,
				rewrite: ( url ) => url.slice( brand.base.length ) || '/',
				headers: { 'x-larva-storybook-prefix': brand.base },
			},
		] )
);

/** @type { import('@storybook/html-vite').StorybookConfig } */
const config = {
	framework: { name: '@storybook/html-vite', options: {} },
	stories: [
		'./introduction.mdx',
		'./guides/*.mdx',
		'../generated/stories/*.stories.js',
	],
	addons: [ '@storybook/addon-docs' ],
	core: { disableTelemetry: true },
	features: { sidebarOnboardingChecklist: false },
	viteFinal: ( viteConfig ) => ( {
		...viteConfig,
		server: {
			...viteConfig.server,
			proxy: { ...viteConfig.server?.proxy, ...proxy },
		},
	} ),
};

export default config;
