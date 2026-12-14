#!/usr/bin/env node
/**
 * Make the cloned WordPress pages work under a GitHub Pages subpath, and give
 * the site a 404 page in its own design.
 *
 * Why: the clone has root-absolute URLs (`/_ffc-assets/...` in srcset,
 * `/wp-content/...` in a few posts, `/cookie-policy/` in the footer). At the
 * custom domain they resolve, but on the github.io preview
 * (`/FFC-EX-<domain>/`) they point at freeforcharity.github.io/ itself and
 * 404, so most photos and every footer policy link are broken on the preview
 * that the parity review is done on. Page-relative URLs work at both.
 *
 * The template's Next.js 404 page is FFC-branded (FFC header, footer and
 * contacts), not the charity's. It is rebuilt here from the clone's home page
 * shell. GitHub Pages serves 404.html at any depth, so it carries a <base>
 * pointing at the site root (NEXT_PUBLIC_BASE_PATH at build time).
 *
 * Runs after ffc-wrap-policy-pages.mjs:
 *   node scripts/ffc-relativize-clone.mjs [outDir]       (default: out)
 */
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const URL_ATTRS = /(\s(?:src|href|poster|data-src|data-bg|data-lazy-src)=)(["'])([^"']*)\2/gi
const SRCSET_ATTRS = /(\s(?:srcset|data-srcset|data-lazy-srcset|imagesrcset)=)(["'])([^"']*)\2/gi

function isNextBuilt(html) {
  return /<script\b[^>]*\ssrc=["'][^"']*\/_next\/static\//i.test(html)
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) {
      if (name === '_next' || name === 'wp-json') continue
      walk(p, acc)
    } else if (name.endsWith('.html')) acc.push(p)
  }
  return acc
}

/** Rewrite `/x/y` to a page-relative URL when out/x exists; leave everything else. */
export function relativizeHtml(html, up, exists) {
  const fix = (url) => {
    const u = url.trim()
    if (!u.startsWith('/') || u.startsWith('//')) return url
    const first = u.slice(1).split(/[/?#]/)[0]
    if (!first || !exists(first)) return url
    return (up || './') + u.slice(1)
  }
  return html
    .replace(URL_ATTRS, (m, a, q, v) => `${a}${q}${fix(v)}${q}`)
    .replace(
      SRCSET_ATTRS,
      (m, a, q, v) =>
        `${a}${q}${v
          .split(',')
          .map((c) => c.replace(/^(\s*)(\S+)/, (x, sp, url) => sp + fix(url)))
          .join(',')}${q}`
    )
    .replace(
      /(url\(\s*)(["']|&quot;|&#039;|&#39;)?(\/[^"')&]+)/gi,
      (m, a, q = '', v) => a + q + fix(v)
    )
}

function unmarkCurrent(html) {
  return html
    .replace(/\s+aria-current=(["'])page\1/gi, '')
    .replace(/(class=["'][^"']*?)\s*\bcurrent-menu-item\b/gi, '$1')
}

function notFoundPage(shell, basePath) {
  const main = /<main(?=[\s>])[^>]*>/i.exec(shell)
  if (!main) return null
  const close = shell.lastIndexOf('</main>')
  if (close < main.index) return null
  const body =
    '<div style="max-width:860px;margin:60px auto;padding:0 20px;text-align:center;line-height:1.7">' +
    '<h1>Page not found</h1>' +
    '<p>Sorry, the page you were looking for is not here. It may have moved.</p>' +
    '<p><a href="./">Go to the home page</a></p></div>'
  let out = unmarkCurrent(shell.slice(0, main.index + main[0].length) + body + shell.slice(close))
  out = out.replace(/<head([^>]*)>/i, (m) => `${m}<base href="${basePath}/">`)
  out = out.replace(/<title[^>]*>[\s\S]*?<\/title>/i, (t) =>
    t.replace(
      />[\s\S]*?</,
      (x) =>
        `>Page not found – ${x
          .slice(1, -1)
          .split(/\s[–|-]\s/)
          .pop()}<`
    )
  )
  out = out.replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '')
  out = out.replace(/<meta\b[^>]*name=["']description["'][^>]*>/gi, '')
  out = out.replace(/<head([^>]*)>/i, (m) => `${m}<meta name="robots" content="noindex">`)
  return out
}

export function relativizeOut(outDir, basePath = '') {
  const exists = (seg) => existsSync(join(outDir, seg))
  let changed = 0
  for (const file of walk(outDir)) {
    const rel = relative(outDir, file)
    if (rel === '404.html') continue
    const html = readFileSync(file, 'utf8')
    if (isNextBuilt(html)) continue
    const depth = rel.split(sep).length - 1
    let next = relativizeHtml(html, '../'.repeat(depth), exists)
    // WordPress <head> discovery links (RSS feeds, oEmbed, REST, XML-RPC)
    // point at endpoints a static copy does not have; they only 404.
    next = next.replace(
      /<link\b[^>]*\brel=["'](?:alternate|EditURI|https:\/\/api\.w\.org\/)["'][^>]*\bhref=["'][^"']*(?:\/feed\/|\/wp-json\/|xmlrpc\.php)[^"']*["'][^>]*>\s*/gi,
      ''
    )
    // Policy pages reuse the home page's importmap, whose "./wp-content/..."
    // is right for the home page only. Without it the block theme's
    // interactivity module (the phone menu) never loads on those pages.
    // Policy pages are built from the home page, so Home stays marked as the
    // current menu item there; un-mark it.
    if (next.includes('id="ffc-policy-content"')) next = unmarkCurrent(next)
    if (depth > 0) {
      next = next.replace(
        /(<script\b[^>]*type=["']importmap["'][^>]*>)([\s\S]*?)(<\/script>)/gi,
        (m, a, json, z) =>
          a +
          json.replace(/"\.\/([^"?#]+)([^"]*)"/g, (q, p, rest) =>
            existsSync(join(outDir, rel, '..', p)) || !existsSync(join(outDir, p))
              ? q
              : `"${'../'.repeat(depth)}${p}${rest}"`
          ) +
          z
      )
    }
    if (next !== html) {
      writeFileSync(file, next)
      changed++
    }
  }
  const shell = readFileSync(join(outDir, 'index.html'), 'utf8')
  const nf = notFoundPage(shell, basePath.replace(/\/$/, ''))
  if (nf) {
    writeFileSync(join(outDir, '404.html'), nf)
    // Next also exports its not-found page as /404/ and /_not-found/; GitHub
    // Pages would serve those as 200 pages, so drop them (404.html covers both).
    for (const extra of ['404', '_not-found']) {
      rmSync(join(outDir, extra), { recursive: true, force: true })
    }
  }
  return { changed, notFound: Boolean(nf) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(process.argv[2] || 'out')
  const r = relativizeOut(outDir, process.env.NEXT_PUBLIC_BASE_PATH || '')
  console.log(
    `[ffc-relativize-clone] ${r.changed} pages made subpath-safe; 404 page ${r.notFound ? 'rebuilt in the site design' : 'left as is'}`
  )
}
