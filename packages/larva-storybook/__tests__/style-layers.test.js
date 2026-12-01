const postcss = require( 'postcss' );

const { toFontLayer } = require( '../lib/style-layers.cjs' );

describe( 'toFontLayer', () => {
	const themeStylesheets = `
		<style>
			@font-face { font-family: 'Brand Sans'; src: url('/assets/theme/public/brand.woff2'); }
			.theme-rule { color: red; }
			@media (min-width: 768px) { .theme-rule { color: blue; } }
		</style>
		<link rel="stylesheet" href="https://use.typekit.net/abc1234.css">
		<link rel="stylesheet" href="/assets/build/css/common.async.css">
		<script>window.pmc = {};</script>
	`;

	it( 'keeps font faces, font-kit links and scripts', () => {
		const { html } = toFontLayer( themeStylesheets, postcss );

		expect( html ).toContain( "font-family: 'Brand Sans'" );
		expect( html ).toContain( 'https://use.typekit.net/abc1234.css' );
		expect( html ).toContain( '<script>window.pmc = {};</script>' );
	} );

	it( 'removes theme rules and local stylesheets and reports them', () => {
		const { html, removed } = toFontLayer( themeStylesheets, postcss );

		expect( html ).not.toContain( '.theme-rule' );
		expect( html ).not.toContain( 'common.async.css' );
		expect( removed ).toEqual( {
			rules: 2,
			stylesheets: [ '/assets/build/css/common.async.css' ],
		} );
	} );
} );
