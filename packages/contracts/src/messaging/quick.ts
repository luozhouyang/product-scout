import { z } from 'zod';

const MAX_URL_LENGTH = 2048;

export interface MarketplaceListingRef {
  platform: 'etsy' | 'temu';
  externalId: string;
  canonicalUrl: string;
}

function normalizedHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/u, '');
}

function isPlatformHost(host: string, platform: 'etsy' | 'temu'): boolean {
  const apex = platform === 'etsy' ? 'etsy.com' : 'temu.com';
  return host === apex || host.endsWith(`.${apex}`);
}

function parseUrl(raw: string): URL | undefined {
  if (raw.length === 0 || raw.length > MAX_URL_LENGTH) {
    return undefined;
  }
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      /^https:\/\/[^/]*@/u.test(url.href) ||
      url.hostname.endsWith('.')
    ) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function parseListingId(url: URL): { platform: 'etsy' | 'temu'; externalId: string } | undefined {
  const host = normalizedHost(url.hostname);

  if (isPlatformHost(host, 'etsy')) {
    const match = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/(\d+)(?:\/|$)/u);
    return match?.[1] === undefined ? undefined : { platform: 'etsy', externalId: match[1] };
  }

  if (isPlatformHost(host, 'temu')) {
    const fromQuery =
      url.searchParams.get('goods_id') ??
      url.searchParams.get('goodsId') ??
      url.searchParams.get('product_id');
    const fromPath =
      url.pathname.match(/\/(?:goods|product)\/([^/?#]+)/iu)?.[1] ??
      url.pathname.match(/-g-([^/?#]+)\.html$/iu)?.[1];
    const rawId = fromQuery ?? fromPath?.replace(/\.html?$/iu, '');
    if (rawId === undefined || !/^[A-Za-z0-9_-]{1,128}$/u.test(rawId)) {
      return undefined;
    }
    return { platform: 'temu', externalId: rawId };
  }

  return undefined;
}

export function parseMarketplaceListing(raw: string): MarketplaceListingRef | undefined {
  const url = parseUrl(raw);
  if (url === undefined) {
    return undefined;
  }
  const parsed = parseListingId(url);
  if (parsed === undefined) {
    return undefined;
  }
  return {
    platform: parsed.platform,
    externalId: parsed.externalId,
    canonicalUrl:
      parsed.platform === 'etsy'
        ? `https://www.etsy.com/listing/${parsed.externalId}`
        : `https://www.temu.com/goods.html?goods_id=${encodeURIComponent(parsed.externalId)}`,
  };
}

export const MarketplaceUrlSchema = z
  .string()
  .max(MAX_URL_LENGTH)
  .superRefine((value, ctx) => {
    const url = parseUrl(value);
    if (url === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Expected an https marketplace URL without userinfo',
      });
      return;
    }
    const host = normalizedHost(url.hostname);
    if (!isPlatformHost(host, 'etsy') && !isPlatformHost(host, 'temu')) {
      ctx.addIssue({ code: 'custom', message: 'Expected an Etsy or Temu host' });
    }
  });

export const ListingUrlSchema = MarketplaceUrlSchema.superRefine((value, ctx) => {
  if (parseMarketplaceListing(value) === undefined) {
    ctx.addIssue({ code: 'custom', message: 'Expected an Etsy or Temu listing URL' });
  }
});
