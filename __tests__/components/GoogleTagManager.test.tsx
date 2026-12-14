import React from 'react'
import { renderToString } from 'react-dom/server'
import { GoogleTagManagerNoScript } from '../../src/components/google-tag-manager'
import { GTM_ID } from '../../src/lib/analytics.config'

// React suppresses <noscript> children in client-side renders (jsdom).
// We use server-side renderToString to verify the noscript markup.

describe('GoogleTagManagerNoScript component', () => {
  const html = renderToString(<GoogleTagManagerNoScript />)

  it('should render a noscript element', () => {
    expect(html).toContain('<noscript>')
  })

  it('should contain an iframe pointing to GTM', () => {
    expect(html).toContain('googletagmanager.com/ns.html')
    // This site has no container of its own yet (the template's FFC id was removed).
    expect(html).toContain(`ns.html?id=${GTM_ID}`)
  })

  it('should have the iframe hidden', () => {
    expect(html).toContain('height="0"')
    expect(html).toContain('width="0"')
  })

  it('should have an accessible title on the iframe', () => {
    expect(html).toContain('title="Google Tag Manager"')
  })
})
