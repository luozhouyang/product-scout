CREATE TABLE `research_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`research_id` text NOT NULL,
	`kind` text NOT NULL,
	`scope_json` text DEFAULT '{}' NOT NULL,
	`output_json` text DEFAULT '{}' NOT NULL,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`unknowns_json` text DEFAULT '[]' NOT NULL,
	`input_hash` text NOT NULL,
	`status` text DEFAULT 'fresh' NOT NULL,
	`computed_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_research_artifacts_run` ON `research_artifacts` (`research_id`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_research_artifacts_run_hash` ON `research_artifacts` (`research_id`,`kind`,`input_hash`);--> statement-breakpoint
CREATE TABLE `research_events` (
	`id` text PRIMARY KEY NOT NULL,
	`research_id` text NOT NULL,
	`tool` text NOT NULL,
	`input_hash` text NOT NULL,
	`outcome` text NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_research_events_run` ON `research_events` (`research_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `research_run_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`research_id` text NOT NULL,
	`kind` text NOT NULL,
	`content` text NOT NULL,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_research_run_notes_run` ON `research_run_notes` (`research_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text,
	`objective` text NOT NULL,
	`markets_json` text DEFAULT '[]' NOT NULL,
	`platforms_json` text DEFAULT '[]' NOT NULL,
	`constraints_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `research_runs_session_id_unique` ON `research_runs` (`session_id`);--> statement-breakpoint
CREATE INDEX `idx_research_runs_status` ON `research_runs` (`status`);--> statement-breakpoint
ALTER TABLE `research_reports` ADD `run_id` text;--> statement-breakpoint
ALTER TABLE `research_tasks` ADD `run_id` text;