import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
} from '@product-intelligence/ui/components/sidebar';
import {
  Brain,
  Calculator,
  Compass,
  Database,
  FileBarChart,
  FlaskConical,
  LayoutDashboard,
  LineChart,
  ListChecks,
  PackageSearch,
  Plug,
  Settings2,
  Sparkles,
  Swords,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  title: string;
  to: string;
  icon: LucideIcon;
}

export interface NavSection {
  label: string;
  items: readonly NavItem[];
}

export const DASHBOARD_NAV_ITEM: NavItem = {
  title: 'Dashboard',
  to: '/dashboard',
  icon: LayoutDashboard,
};

/** Primary navigation, matching spec §15.1 exactly. */
export const NAV_SECTIONS: readonly NavSection[] = [
  {
    label: 'Product Discovery',
    items: [
      { title: 'Trending Products', to: '/discovery/trending', icon: TrendingUp },
      { title: 'Emerging Niches', to: '/discovery/niches', icon: Compass },
      { title: 'Opportunity Explorer', to: '/discovery/opportunities', icon: PackageSearch },
    ],
  },
  {
    label: 'Research Workspace',
    items: [
      { title: 'New Research', to: '/research/new', icon: FlaskConical },
      { title: 'Running Tasks', to: '/research/running', icon: ListChecks },
      { title: 'Research History', to: '/research/history', icon: FileBarChart },
    ],
  },
  {
    label: 'Market Intelligence',
    items: [
      { title: 'Market Overview', to: '/market/overview', icon: Compass },
      { title: 'Customer Analysis', to: '/market/customer', icon: Users },
      { title: 'Competition Analysis', to: '/market/competition', icon: Swords },
      { title: 'Trend Analysis', to: '/market/trend', icon: LineChart },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { title: 'Profit Calculator', to: '/profit', icon: Calculator },
      { title: 'Sourcing', to: '/sourcing', icon: PackageSearch },
      { title: 'Reports', to: '/reports', icon: FileBarChart },
    ],
  },
  {
    label: 'Settings',
    items: [
      { title: 'Platforms', to: '/settings/platforms', icon: Settings2 },
      { title: 'Data Sources', to: '/settings/data-sources', icon: Database },
      { title: 'Browser Extension', to: '/settings/extension', icon: Plug },
      { title: 'AI Providers', to: '/settings/ai-providers', icon: Brain },
      { title: 'Skills', to: '/settings/skills', icon: Sparkles },
      { title: 'Database', to: '/settings/database', icon: Database },
    ],
  },
];

const ALL_NAV_ITEMS: readonly NavItem[] = [
  DASHBOARD_NAV_ITEM,
  ...NAV_SECTIONS.flatMap((section) => section.items),
];

export function findNavItem(path: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => item.to === path);
}

/** Whether a nav target is the active leaf for the current hash path. */
export function isNavItemActive(item: NavItem, path: string): boolean {
  return path === item.to;
}

interface NavMenuProps {
  items: readonly NavItem[];
  path: string;
}

function NavMenu({ items, path }: NavMenuProps) {
  return (
    <SidebarMenu>
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = isNavItemActive(item, path);
        return (
          <SidebarMenuItem key={item.to}>
            <SidebarMenuButton
              isActive={isActive}
              tooltip={item.title}
              render={
                <a
                  href={`#${item.to}`}
                  aria-current={isActive ? 'page' : undefined}
                  data-active={isActive ? 'true' : undefined}
                />
              }
            >
              <Icon aria-hidden="true" />
              <span>{item.title}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

interface AppSidebarProps {
  path: string;
}

export function AppSidebar({ path }: AppSidebarProps) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-1 py-1">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
            PI
          </div>
          <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
            <span className="truncate text-sm font-semibold leading-tight">
              Product Intelligence
            </span>
            <span className="truncate text-xs text-muted-foreground">Opportunity research</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent role="navigation" aria-label="Primary">
        <SidebarGroup>
          <SidebarGroupContent>
            <NavMenu items={[DASHBOARD_NAV_ITEM]} path={path} />
          </SidebarGroupContent>
        </SidebarGroup>
        {NAV_SECTIONS.map((section) => (
          <SidebarGroup key={section.label}>
            <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <NavMenu items={section.items} path={path} />
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 py-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
          Local-first workspace
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
