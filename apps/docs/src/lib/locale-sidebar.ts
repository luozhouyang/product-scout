import type { SidebarItem } from "@cloudflare/nimbus-docs/types";

export const ENGLISH_SIDEBAR_LABEL = "English docs";

/** Both locales are mounted in the structural tree; each route selects its own. */
export function selectLocaleSidebar(
  tree: SidebarItem[],
  isEnglish: boolean,
): SidebarItem[] {
  const englishGroup = tree.find(
    (item): item is Extract<SidebarItem, { type: "group" }> =>
      item.type === "group" && item.label === ENGLISH_SIDEBAR_LABEL,
  );

  if (isEnglish) return englishGroup?.children ?? tree;
  return tree.filter((item) => item !== englishGroup);
}
