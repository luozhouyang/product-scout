/**
 * Minimal local typings for jsdom. The repository depends on `jsdom` for the
 * test environment but does not install `@types/jsdom`, so fixture tests that
 * construct a document directly still need a declaration to type-check.
 */
declare module 'jsdom' {
  export interface JSDOMOptions {
    url?: string;
    contentType?: string;
  }

  export class JSDOM {
    constructor(html?: string, options?: JSDOMOptions);
    readonly window: { document: Document };
  }
}
