DROP INDEX `idx_evidence_source_type`;--> statement-breakpoint
DROP INDEX `ux_opportunity_scores_opportunity_dimension`;--> statement-breakpoint
DROP INDEX `idx_opportunity_scores_opportunity`;--> statement-breakpoint
CREATE INDEX `idx_opportunity_scores_opportunity_dimension_time` ON `opportunity_scores` (`opportunity_id`,`dimension`,`created_at`);--> statement-breakpoint
DROP INDEX `idx_platform_listings_platform`;