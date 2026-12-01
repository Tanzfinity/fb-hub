import { z } from "zod";

export const courseSchema = z.object({
  title: z.string().trim().min(2, "title").max(160, "title"),
  description: z.string().trim().max(1000).default(""),
  validMonths: z.union([z.literal(""), z.coerce.number().int().min(1).max(120)]).default(""),
  passMark: z.coerce.number().int().min(0).max(100).default(80),
  linkedSopId: z.union([z.uuid(), z.literal("")]).default(""),
  assignOnSopPublish: z.boolean().default(false),
  lessons: z
    .array(
      z.object({
        title: z.string().trim().min(1, "lessonTitle").max(160, "lessonTitle"),
        body: z.string().max(50000).default(""),
      }),
    )
    .min(1, "lessons")
    .max(50, "lessons"),
  questions: z
    .array(
      z
        .object({
          prompt: z.string().trim().min(2, "prompt").max(500, "prompt"),
          options: z
            .array(z.string().trim().min(1, "option").max(200, "option"))
            .min(2, "options")
            .max(6, "options"),
          correct: z.number().int().min(0),
        })
        .refine((q) => q.correct < q.options.length, { message: "correct" }),
    )
    .max(50, "questions"),
});

export type CourseInput = z.infer<typeof courseSchema>;
