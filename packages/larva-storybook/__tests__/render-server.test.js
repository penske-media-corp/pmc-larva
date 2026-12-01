const { execFileSync } = require( 'child_process' );
const path = require( 'path' );

const {
	createRenderServer,
	tokensHref,
} = require( '../lib/render-server.cjs' );

// Under NODE_ENV=test, Larva's configuration loader reads the fixture
// project in packages/larva/__tests__/fixtures, which configures no brand.
describe( 'render server', () => {
	let server;
	let origin;

	beforeAll(
		() =>
			new Promise( ( resolve ) => {
				process.env.LARVA_STORYBOOK_BRAND = 'sheknows';
				server = createRenderServer().listen( 0, '127.0.0.1', () => {
					origin = `http://127.0.0.1:${ server.address().port }`;
					resolve();
				} );
			} )
	);

	afterAll(
		() =>
			new Promise( ( resolve ) => {
				delete process.env.LARVA_STORYBOOK_BRAND;
				server.closeAllConnections();
				server.close( resolve );
			} )
	);

	it( 'renders project fixture data through the shared Larva template', async () => {
		const response = await fetch(
			`${ origin }/__larva/render?source=project&type=components&name=c-tagline`
		);
		const html = await response.text();

		expect( response.status ).toBe( 200 );
		expect( html ).toMatch(
			/<p class="c-tagline[^"]*">overrode the larva pattern<\/p>/
		);
	} );

	// Jest's module registry is not Node's require cache, so this runs the
	// server in a plain Node process.
	it( 'renders fixture data as loaded fresh, not as left by earlier fixture code', () => {
		const script = `
			const { createRenderServer } = require( ${ JSON.stringify(
				require.resolve( '../lib/render-server.cjs' )
			) } );
			const server = createRenderServer().listen( 0, '127.0.0.1', async () => {
				const url = 'http://127.0.0.1:' + server.address().port +
					'/__larva/render?source=project&type=components&name=c-tagline';
				await fetch( url );
				require( ${ JSON.stringify(
					path.join(
						__dirname,
						'../../larva/__tests__/fixtures/src/patterns/components/c-tagline/c-tagline.prototype.js'
					)
				) } ).c_tagline_text = 'mutated by another fixture';
				process.stdout.write( await ( await fetch( url ) ).text() );
				server.close();
			} );
		`;
		const html = execFileSync( process.execPath, [ '-e', script ], {
			env: { ...process.env, NODE_ENV: 'test' },
		} ).toString();

		expect( html ).toContain( 'overrode the larva pattern' );
		expect( html ).not.toContain( 'mutated by another fixture' );
	} );

	it( 'applies preview fixture patches only to patched requests, in either order', () => {
		const script = `
			const { createRenderServer } = require( ${ JSON.stringify(
				require.resolve( '../lib/render-server.cjs' )
			) } );
			const fixture = 'components/c-tagline/c-tagline.prototype.js';
			const route = { source: 'project', type: 'components', name: 'c-tagline', variant: 'prototype' };
			const server = createRenderServer( { fixturePatches: [ {
				id: 'add-classes',
				fixture,
				variants: [ route ],
				apply( data ) {
					if ( undefined !== data.c_tagline_classes ) {
						return false;
					}
					data.c_tagline_classes = 'patched-class';
					return true;
				},
			} ] } ).listen( 0, '127.0.0.1', async () => {
				const base = 'http://127.0.0.1:' + server.address().port + '/__larva/render?source=project&type=';
				const get = async ( query ) => {
					const response = await fetch( base + query );
					return {
						status: response.status,
						patch: response.headers.get( 'x-larva-storybook-fixture-patch' ),
						html: await response.text(),
					};
				};
				const tagline = 'components&name=c-tagline';
				const results = [];
				for ( const query of [ tagline, tagline + '&fixtures=patched', tagline, tagline + '&fixtures=patched', 'modules&name=test-module&fixtures=patched' ] ) {
					results.push( await get( query ) );
				}
				process.stdout.write( JSON.stringify( results ) );
				server.close();
			} );
		`;
		const [ fresh, patched, afterPatched, patchedAgain, unlisted ] =
			JSON.parse(
				execFileSync( process.execPath, [ '-e', script ], {
					env: { ...process.env, NODE_ENV: 'test' },
				} ).toString()
			);

		expect( fresh.html ).toMatch(
			/<p class="c-tagline\s*">overrode the larva pattern<\/p>/
		);
		expect( fresh.patch ).toBeNull();
		expect( patched.html ).toMatch(
			/<p class="c-tagline\s+patched-class">overrode the larva pattern<\/p>/
		);
		expect( JSON.parse( patched.patch ) ).toEqual( [
			{
				id: 'add-classes',
				fixture: 'components/c-tagline/c-tagline.prototype.js',
				changed: true,
			},
		] );
		expect( afterPatched ).toEqual( fresh );
		expect( patchedAgain ).toEqual( patched );
		expect( unlisted.status ).toBe( 404 );
		expect( unlisted.html ).toBe( 'No fixture patch for this variant.' );
	} );

	it( 'removes the Spot.IM launcher only for patches that disable live comments', () => {
		const script = `
			const { createRenderServer } = require( ${ JSON.stringify(
				require.resolve( '../lib/render-server.cjs' )
			) } );
			const launcher = '<script async data-spotim-module="spotim-launcher" src="https://launcher.spot.im/spot/sp_test"></script>';
			const patch = ( disableLiveComments ) => ( {
				id: 'add-markup',
				fixture: 'components/c-tagline/c-tagline.prototype.js',
				variants: [ { source: 'project', type: 'components', name: 'c-tagline', variant: 'prototype' } ],
				disableLiveComments,
				apply( data ) {
					data.c_tagline_markup = launcher;
					return true;
				},
			} );
			const render = ( disableLiveComments ) => new Promise( ( resolve ) => {
				const server = createRenderServer( { fixturePatches: [ patch( disableLiveComments ) ] } ).listen( 0, '127.0.0.1', async () => {
					const response = await fetch( 'http://127.0.0.1:' + server.address().port + '/__larva/render?source=project&type=components&name=c-tagline&fixtures=patched' );
					resolve( {
						removed: response.headers.get( 'x-larva-storybook-live-comments-removed' ),
						html: await response.text(),
					} );
					server.close();
				} );
			} );
			( async () => {
				process.stdout.write( JSON.stringify( [ await render( true ), await render( false ) ] ) );
			} )();
		`;
		const [ disabled, kept ] = JSON.parse(
			execFileSync( process.execPath, [ '-e', script ], {
				env: { ...process.env, NODE_ENV: 'test' },
			} ).toString()
		);

		expect( disabled.removed ).toBe( '1' );
		expect( disabled.html ).not.toContain( 'launcher.spot.im' );
		expect( disabled.html ).toMatch(
			/<div class="c-tagline[^"]*">\s*<p data-larva-storybook-live-comments-disabled/
		);
		expect( kept.removed ).toBeNull();
		expect( kept.html ).toContain(
			'src="https://launcher.spot.im/spot/sp_test"'
		);
	} );

	it( 'serves theme build assets and the theme URI in theme-build mode', async () => {
		const response = await fetch(
			`${ origin }/__larva/render?source=project&type=components&name=c-tagline&assets=theme-build`
		);
		const html = await response.text();

		expect( html ).toContain( 'href="/__theme-build/build/css/larva.css"' );
		expect( html ).not.toContain( '"/assets/build/' );
		expect( html ).toContain( "current_theme_uri: '/__theme-build/theme'" );
	} );

	it( 'serves local placeholder images at the requested size', async () => {
		const image = await fetch(
			`${ origin }/__larva-storybook/image/630x420.svg?seed=1`
		);
		const unsupported = await fetch(
			`${ origin }/__larva-storybook/image/0x420.svg`
		);

		expect( image.headers.get( 'content-type' ) ).toMatch(
			/^image\/svg\+xml/
		);
		expect( await image.text() ).toContain( 'viewBox="0 0 630 420"' );
		expect( unsupported.status ).toBe( 404 );
	} );

	it( "serves the theme's installed Larva build for the base layer", async () => {
		const index = await fetch( `${ origin }/__larva/index.json` ).then(
			( response ) => response.json()
		);
		const tokens = await fetch(
			`${ origin }/__larva-storybook/larva-build/tokens/sheknows.custom-properties.css`
		);

		expect( index.brandId ).toBe( 'sheknows' );
		expect( tokens.status ).toBe( 200 );
		expect( await tokens.text() ).toContain( '--' );
	} );

	it( 'links brand tokens only where the theme or base layer provides them', () => {
		const larvaDir = path.dirname(
			require.resolve( '@penskemediacorp/larva/package.json' )
		);
		const href = ( options ) =>
			tokensHref( { brandId: 'sheknows', larvaDir, ...options } );

		expect( href( { tokens: 'variety', styles: 'theme' } ) ).toBe(
			'/assets/build/tokens/variety.custom-properties.css'
		);
		expect( href( { styles: 'base' } ) ).toBe(
			'/__larva-storybook/larva-build/tokens/sheknows.custom-properties.css'
		);
		expect( href( { styles: 'theme' } ) ).toBeNull();
		expect( href( { styles: 'base', brandId: 'not-a-brand' } ) ).toBeNull();
	} );

	it( 'prefixes served URLs for the brand proxy and static export, and nothing else', async () => {
		const render = ( prefix ) =>
			fetch(
				`${ origin }/__larva/render?source=project&type=components&name=c-tagline&assets=theme-build`,
				{ headers: { 'x-larva-storybook-prefix': prefix } }
			).then( ( response ) => response.text() );
		const proxied = await render( '/__brands/sheknows' );
		const exported = await render( '../..' );
		const unsafe = await render( '"><script>alert(1)</script>' );

		expect( proxied ).toContain(
			'href="/__brands/sheknows/__theme-build/build/css/larva.css"'
		);
		expect( exported ).toContain(
			'href="../../__theme-build/build/css/larva.css"'
		);
		expect( exported ).toContain(
			"current_theme_uri: '../../__theme-build/theme'"
		);
		expect( exported ).not.toMatch(
			/["'(\s,]\/(assets|__theme-build|__larva-storybook)\//
		);
		expect( unsafe ).toContain(
			'href="/__theme-build/build/css/larva.css"'
		);
		expect( unsafe ).not.toContain( '<script>alert' );
	} );

	it( 'only renders patterns from the inventory', async () => {
		const response = await fetch(
			`${ origin }/__larva/render?source=project&type=components&name=${ encodeURIComponent(
				'../../modules/test-module'
			) }`
		);

		expect( response.status ).toBe( 404 );
	} );
} );
