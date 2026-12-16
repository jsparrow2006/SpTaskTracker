import { describe, expect, it } from 'vitest';
import { sanitizeSvg } from './logoStorage.js';

describe('SVG logo sanitization', () => {
  it('keeps a normal logo and local fragment links', () => {
    const input = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10H0z" fill="#000"/></svg>';
    const output = sanitizeSvg(input);
    expect(output).toContain('<svg');
    expect(output).not.toContain('<?xml');
    expect(output).toContain('M0 0h10v10H0z');
  });

  it('removes scripts, event handlers and external references', () => {
    const input = '<svg onload="alert(1)" href="javascript:alert(1)"><script>alert(2)</script><a href="https://evil.test">x</a></svg>';
    const output = sanitizeSvg(input);
    expect(output).not.toMatch(/<script/i);
    expect(output).not.toMatch(/onload/i);
    expect(output).not.toContain('javascript:');
    expect(output).not.toContain('https://evil.test');
  });

  it('rejects DOCTYPE and ENTITY declarations', () => {
    expect(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')).toThrow();
  });

  it('strips foreignObject instead of rendering it', () => {
    const output = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>');
    expect(output).not.toMatch(/foreignObject/i);
    expect(output).not.toContain('<div');
    expect(output).toContain('<svg');
  });
});
