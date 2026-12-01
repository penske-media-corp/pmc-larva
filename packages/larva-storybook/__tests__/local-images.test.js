const { useLocalImages } = require( '../lib/local-images.cjs' );

const SEED = '\\?seed=[0-9a-f]{8}';

describe( 'useLocalImages', () => {
	it( 'replaces remote and lazy image sources with same-size local images', () => {
		const { html, count } = useLocalImages(
			'<img src="https://source.unsplash.com/random/630x420" ' +
				'data-lazy-src="https://farm5.staticflickr.com/4078/a_z.jpg" ' +
				'data-lazy-srcset="https://farm5.staticflickr.com/4078/a_m.jpg 240w,https://farm5.staticflickr.com/4078/a_b.jpg 1024w" ' +
				'height="" width="">' +
				'<img src="data:image/gif;base64,R0lGOD" data-lazy-src="https://farm5.staticflickr.com/4078/b_z.jpg">'
		);

		expect( count ).toBe( 2 );
		expect( html ).toMatch(
			new RegExp(
				`^<img data-larva-storybook-image="[0-9a-f]{8}" src="/__larva-storybook/image/630x420\\.svg${ SEED }" ` +
					`data-lazy-src="/__larva-storybook/image/630x420\\.svg${ SEED }" ` +
					`data-lazy-srcset="/__larva-storybook/image/240x160\\.svg${ SEED } 240w, /__larva-storybook/image/1024x683\\.svg${ SEED } 1024w" ` +
					`height="" width="">`
			)
		);
		expect( html ).toMatch(
			new RegExp(
				`<img data-larva-storybook-image="[0-9a-f]{8}" src="/__larva-storybook/image/630x420\\.svg${ SEED }" data-lazy-src="/__larva-storybook/image/630x420\\.svg${ SEED }">$`
			)
		);
	} );

	it( 'leaves local images, plain data images and embeds unchanged', () => {
		const input =
			'<img src="/assets/build/images/logo.png">' +
			'<img src="data:image/gif;base64,R0lGOD">' +
			'<iframe src="https://www.youtube.com/embed/abc"></iframe>';

		expect( useLocalImages( input ) ).toEqual( { html: input, count: 0 } );
	} );
} );
