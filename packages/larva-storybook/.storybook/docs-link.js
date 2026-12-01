import React from 'react';

// Docs render inside iframe.html. Relative links must open the manager at the
// same nested hosting prefix, retaining the latest experiment/brand globals.
export function DocsLink( { page, brand, children } ) {
	const href = `./?path=${ encodeURIComponent( page ) }${
		brand ? `&globals=larvaBrand:${ brand }` : ''
	}`;

	return React.createElement(
		'a',
		{
			href,
			target: '_top',
			onClick: ( event ) => {
				const url = new URL( './', window.location.href );
				const current = new URL( window.parent.location.href );
				const globals = current.searchParams.get( 'globals' );
				url.searchParams.set( 'path', page );

				if ( globals ) {
					url.searchParams.set( 'globals', globals );
				}

				if ( brand ) {
					const values = ( globals || '' )
						.split( ';' )
						.filter(
							( value ) =>
								value && ! value.startsWith( 'larvaBrand:' )
						);
					values.push( `larvaBrand:${ brand }` );
					url.searchParams.set( 'globals', values.join( ';' ) );
				}

				event.currentTarget.href = url.href;
			},
		},
		children
	);
}
