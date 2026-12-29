import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

/** Live turns localhost off, so only the dashboard may refresh (ADR-163). */

vi.mock('../../../src/config/env.js', () => ({
  config: { ADMIN_ALLOW_LOCALHOST: false, ADMIN_DASHBOARD_URL: 'https://admin.example.com' },
}));

const { requireTrustedOrigin } =
  await import('../../../src/middlewares/trusted-origin.middleware.js');

const verdict = (origin: string): unknown => {
  const next = vi.fn();
  const req = { get: () => origin } as unknown as Request;
  requireTrustedOrigin(req, {} as Response, next as NextFunction);
  return next.mock.calls[0]?.[0];
};

describe('requireTrustedOrigin with localhost off', () => {
  it('refuses localhost and accepts only the dashboard', () => {
    expect(verdict('http://localhost:3000')).toBeInstanceOf(Error);
    expect(verdict('https://admin.example.com')).toBeUndefined();
  });
});
