/**
 * Modèle du formulaire de réalisation STAR.
 */
import { z } from 'zod';
import type { CareerStory, StoryCreate } from '../../api/types';

const part = (message: string) =>
  z.string().trim().min(1, message).max(4000, '4 000 caractères au maximum.');

export const storySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Donnez un titre à cette réalisation.')
    .max(200, '200 caractères au maximum.'),
  situation: part('Décrivez la situation de départ.'),
  task: part('Décrivez la tâche qui vous revenait.'),
  action: part('Décrivez ce que vous avez fait.'),
  result: part('Décrivez le résultat obtenu.'),
  skills: z.array(z.string()),
});

export type StoryFormValues = z.infer<typeof storySchema>;

export const STORY_FIELDS = Object.keys(storySchema.shape) as (keyof StoryFormValues)[];

export function toStoryFormValues(story?: CareerStory | null): StoryFormValues {
  return {
    title: story?.title ?? '',
    situation: story?.situation ?? '',
    task: story?.task ?? '',
    action: story?.action ?? '',
    result: story?.result ?? '',
    skills: story?.skills ?? [],
  };
}

export function toStoryBody(values: StoryFormValues): StoryCreate {
  return {
    title: values.title.trim(),
    situation: values.situation.trim(),
    task: values.task.trim(),
    action: values.action.trim(),
    result: values.result.trim(),
    skills: values.skills,
  };
}

/** Les quatre temps du format STAR, dans l'ordre. */
export const STAR_PARTS = [
  { key: 'situation', label: 'Situation', hint: 'Le contexte : où, quand, quel problème.' },
  { key: 'task', label: 'Tâche', hint: 'Ce qui vous revenait, votre objectif.' },
  { key: 'action', label: 'Action', hint: 'Ce que vous avez fait, vous, concrètement.' },
  { key: 'result', label: 'Résultat', hint: 'Ce qui a changé, avec un chiffre si possible.' },
] as const;
