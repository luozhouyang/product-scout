import { getCollection } from "astro:content";

export type DocsCollection = "docs" | "docs-en";

export function isDocsCollection(value: string | undefined): value is DocsCollection {
  return value === "docs" || value === "docs-en";
}

export function targetCollection(collection: DocsCollection): DocsCollection {
  return collection === "docs-en" ? "docs" : "docs-en";
}

/**
 * The counterpart's unbased logical path with the document trailing slash,
 * or undefined when no translated page exists.
 */
export async function counterpartPath(
  collection: string | undefined,
  entryId: string | undefined,
): Promise<string | undefined> {
  if (!isDocsCollection(collection) || !entryId) return undefined;
  const entries = await getCollection(targetCollection(collection));
  const counterpart = entries.find(
    (entry) => entry.id === entryId && entry.data.draft !== true,
  );
  if (!counterpart) return undefined;
  const slug = counterpart.id.replace(/(^|\/)index$/, "");
  const prefix = collection === "docs-en" ? "/" : "/en/";
  return `${prefix}${slug}`.replace(/\/+$/, "") + "/";
}
