import { describe, expect, it } from 'vitest';
import { sanitizeSvg } from '../../../src/helpers/svg.helper.js';

/** The SVG allow-list (ADR-096): what an uploaded badge keeps and what it loses. */

const clean = (svg: string): string => sanitizeSvg(Buffer.from(svg))?.toString('utf8') ?? '';

describe('sanitizeSvg', () => {
  it('keeps the drawing, with the case XML needs', () => {
    const out = clean(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><path d="M0 0h10" fill="url(#g)"/></svg>'
    );

    expect(out).toContain('viewBox="0 0 10 10"');
    expect(out).toContain('<linearGradient id="g">');
    expect(out).toContain('fill="url(#g)"');
  });

  it('drops scripts, event handlers, links out and embedded HTML', () => {
    const out = clean(
      '<svg onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect width="1" height="1"/></a><use href="https://evil.example/x.svg#a"/><foreignObject><p>hi</p></foreignObject><image href="https://evil.example/t.png"/></svg>'
    );

    expect(out).not.toMatch(/alert|javascript|evil|foreignObject|<p>|<a |<image/);
    expect(out).toContain('<rect');
  });

  it('cuts off the prolog, so a doctype cannot declare entities', () => {
    const out = clean(
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "boom">]><!-- note --><svg><title>&x;</title></svg>'
    );

    expect(out.startsWith('<svg')).toBe(true);
    expect(out).not.toMatch(/ENTITY|boom|note/);
  });

  it('keeps class styles but not what loads from elsewhere', () => {
    const out = clean(
      '<svg><style><![CDATA[@import url(https://evil.example/a.css); .a{fill:red;background:url(https://evil.example/t.png)}]]></style><rect class="a" style="fill:url(https://evil.example/x)"/></svg>'
    );

    expect(out).toContain('.a{fill:red');
    expect(out).not.toContain('evil');
  });

  it('returns null for something that is not an SVG', () => {
    expect(sanitizeSvg(Buffer.from('<html><body>hi</body></html>'))).toBeNull();
  });
});
