const clonedeep = require( 'lodash.clonedeep' );

const {
	THEME_PATCHES,
	disableLiveComments,
} = require( '../lib/fixture-patches.cjs' );

describe( 'live comments in patched documents', () => {
	// As in SheKnows' `__tests__/fixtures/after-content.html`.
	const launcher = `<script async
				data-spotim-module="spotim-launcher"
				src="https://launcher.spot.im/spot/sp_OKrpvinq"
				data-post-id="1202700103"
				data-disqus-shortname="sheknows-prod"
		></script>`;
	const embed =
		'<script async src="https://platform.twitter.com/widgets.js"></script>';
	const html = `<h2 class="c-title">Comments</h2><div id="comments-anchor" class="spot-im-comments">${ launcher }</div>${ embed }`;

	it( 'replaces only the Spot.IM launcher with a visible notice', () => {
		const result = disableLiveComments( html );

		expect( result.removed ).toBe( 1 );
		expect( result.html ).not.toContain( 'launcher.spot.im' );
		expect( result.html ).toContain(
			'<h2 class="c-title">Comments</h2><div id="comments-anchor" class="spot-im-comments"><p data-larva-storybook-live-comments-disabled'
		);
		expect( result.html ).toContain(
			'Preview: live comments are disabled.'
		);
		expect( result.html ).toMatch(
			/<\/p><\/div><script async src="https:\/\/platform\.twitter\.com\/widgets\.js"><\/script>$/
		);
	} );
} );

describe( 'SheKnows buy-now preview fixture patch', () => {
	const [ buyNow ] = THEME_PATCHES[ 'pmc-sheknows-2020' ];

	// As in the theme's `__tests__/single/single.prototype.js`.
	const pageFixture = ( buyNowFixture ) => {
		const data = clonedeep( buyNowFixture );

		data.price_span.c_span_text = '$23.99';

		return data;
	};

	it( 'lets the page fixture set its price, which lands in the current price', () => {
		const fixture = { current_price: { c_span_text: '$29.99' } };

		expect( () => pageFixture( clonedeep( fixture ) ) ).toThrow();
		expect( buyNow.apply( fixture ) ).toBe( true );
		expect( pageFixture( fixture ).current_price.c_span_text ).toBe(
			'$23.99'
		);
	} );

	it( 'leaves fixtures that already have the data, or no price, unchanged', () => {
		const priceSpan = { c_span_text: '$10.00' };
		const withSpan = {
			price_span: priceSpan,
			current_price: { c_span_text: '$29.99' },
		};
		const withoutPrice = { current_price: null };

		expect( buyNow.apply( withSpan ) ).toBe( false );
		expect( withSpan.price_span ).toBe( priceSpan );
		expect( withSpan ).toEqual( {
			price_span: { c_span_text: '$10.00' },
			current_price: { c_span_text: '$29.99' },
		} );
		expect( buyNow.apply( withoutPrice ) ).toBe( false );
		expect( withoutPrice ).toEqual( { current_price: null } );
	} );
} );
