import { RoutePlaceholder } from '../../components/page-shell';

/**
 * Task 1.6 keeps this route as a placeholder because no research-task query is
 * exposed yet. Integration point: once `research.get`/progress data is wired,
 * render `<TaskDiagnostics task={...} />` above the live step list so every
 * §18.3 field is visible.
 */
export function RunningResearchPage() {
  return (
    <RoutePlaceholder
      title="Running Tasks"
      description="Follow live research steps, data sources and per-step progress."
    />
  );
}
