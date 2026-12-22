import { z } from 'zod';

/** Topics (ADR-155). */

export const topicBody = z.object({ name: z.string().trim().min(1).max(80) }).strict();

export type TopicBody = z.infer<typeof topicBody>;
