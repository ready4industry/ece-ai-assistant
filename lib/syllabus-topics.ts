// /lib/syllabus-topics.ts — Load one year's topics (DB first, so faculty edits apply)
import { supabase } from './supabase';
import { SYLLABUS } from './syllabus-data';
import type { ScopeTopic } from './syllabus-scope';

export async function getYearTopics(year: number): Promise<ScopeTopic[]> {
  try {
    const { data, error } = await supabase
      .from('syllabus_topics')
      .select('topic, topic_slug, subject_label, keywords')
      .eq('year', year);

    if (!error && data && data.length > 0) return data;
  } catch {
    // fall through to the bundled syllabus
  }
  return SYLLABUS.filter(t => t.year === year);
}
