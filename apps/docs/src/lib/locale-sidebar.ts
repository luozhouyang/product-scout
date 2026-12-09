import type { SidebarItem } from "@cloudflare/nimbus-docs/types";

export const ENGLISH_SIDEBAR_LABEL = "English docs";

/**
 * Both locales are mounted in the structural tree; each route selects its own.
 * The English group's landing page (`/en/`) is lifted out of `indexHref` into
 * a leading leaf so the English rail has the same home link as the Chinese one.
 */
export function selectLocaleSidebar(
  tree: SidebarItem[],
  isEnglish: boolean,
  currentSlug: string,
): SidebarItem[] {
  const englishGroup = tree.find(
    (item): item is Extract<SidebarItem, { type: "group" }> =>
      item.type === "group" && item.label === ENGLISH_SIDEBAR_LABEL,
  );

  if (isEnglish) {
    if (!englishGroup) return tree;
    const home: SidebarItem = {
      type: "link",
      label: englishGroup._indexLabel ?? "Introduction",
      href: englishGroup.indexHref ?? "/en/",
      isCurrent: currentSlug === "/en",
      order: -1,
    };
    return [home, ...englishGroup.children];
  }

  return tree.filter((item) => item !== englishGroup);
}
