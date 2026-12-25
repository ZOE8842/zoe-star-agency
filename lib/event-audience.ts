// Kategorie aus dem Onboarding (0008). Die Event-Kategorie ist davon unabhängig.
export function matchesAudience(
  event: { target_categories: string[] | null; target_languages: string[] | null },
  profile: { creator_category?: string | null; language?: string | null },
) {
  const matches = (choices: string[] | null, value?: string | null) =>
    choices == null || (Array.isArray(choices) && (!choices.length || (!!value && choices.includes(value))));
  return matches(event.target_categories, profile.creator_category) && matches(event.target_languages, profile.language);
}
