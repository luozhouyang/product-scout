import { Button } from '@product-intelligence/ui/components/button';
import { Separator } from '@product-intelligence/ui/components/separator';
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@product-intelligence/ui/components/sidebar';
import { TooltipProvider } from '@product-intelligence/ui/components/tooltip';
import { Moon, Monitor, Sun } from 'lucide-react';
import { useEffect, useLayoutEffect, type ReactNode } from 'react';

import { AppSidebar, findNavItem } from '../components/app-sidebar';
import { applyTheme, cycleTheme, resolveTheme, useTheme } from '../stores/ui-store';

function ThemeToggle() {
  const theme = useTheme();
  const resolved = resolveTheme(theme);
  const next = resolved === 'dark' ? 'light' : 'dark';
  const Icon = theme === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Switch to ${next} theme`}
      title={`Theme: ${theme} (click for ${next})`}
      onClick={cycleTheme}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

interface RootLayoutProps {
  path: string;
  children: ReactNode;
}

/**
 * Application shell: sidebar navigation, top bar and the routed content area.
 * Theme preference is read from `localStorage.pi-theme` and defaults to the OS
 * setting; the `.dark` class is toggled on `<html>`.
 */
export function RootLayout({ path, children }: RootLayoutProps) {
  const theme = useTheme();
  const current = findNavItem(path);

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (theme !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme('system');
    };
    media.addEventListener?.('change', onChange);
    return () => {
      media.removeEventListener?.('change', onChange);
    };
  }, [theme]);

  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar path={path} />
        <SidebarInset>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
            <SidebarTrigger aria-label="Toggle sidebar" />
            <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
            <span className="truncate text-sm font-medium text-foreground">
              {current?.title ?? 'Product Intelligence'}
            </span>
            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle />
            </div>
          </header>
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
