// /app/api/faculty/syllabus/route.ts — Teacher self-service CRUD for syllabus_topics
import { NextRequest, NextResponse } from 'next/server';
import { embedText768 } from '@/lib/embeddings';
import { z } from 'zod';
import { requireFaculty } from '@/lib/faculty-auth';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

const TopicInputSchema = z.object({
  year:          z.number().int().min(1).max(4),
  semester:      z.number().int().min(1).max(8),
  subject:       z.string().min(1).max(120).optional(),
  subject_label: z.string().min(2).max(120),
  topic:         z.string().min(2).max(200),
  topic_slug:    z.string().min(2).max(120).optional(),
  description:   z.string().max(1000).optional().default(''),
  prerequisites: z.array(z.string()).optional().default([]),
  keywords:      z.array(z.string()).optional().default([]),
  complexity:    z.number().int().min(1).max(10).default(5),
  co_po_mapping: z.array(z.string()).optional().default([]),
});

function toSnakeSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

async function tryEmbedTopic(topic: string, description: string, keywords: string[]): Promise<number[] | null> {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const input = `${topic}. ${description}. Keywords: ${keywords.join(', ')}.`;
    return (await embedText768(input)) ?? null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  const { data, error } = await supabase
    .from('syllabus_topics')
    .select('id, year, semester, subject, subject_label, topic, topic_slug, description, prerequisites, keywords, complexity, co_po_mapping, created_at')
    .order('year', { ascending: true })
    .order('semester', { ascending: true })
    .order('topic', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ topics: data ?? [] });
}

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = TopicInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const v = parsed.data;
  const topicSlug = toSnakeSlug(v.topic_slug || v.topic);
  const subjectSlug = toSnakeSlug(v.subject || v.subject_label);
  const embedding = await tryEmbedTopic(v.topic, v.description, v.keywords);

  const rowPayload: Record<string, unknown> = {
    year:          v.year,
    semester:      v.semester,
    subject:       subjectSlug,
    subject_label: v.subject_label.trim(),
    topic:         v.topic.trim(),
    topic_slug:    topicSlug,
    description:   v.description.trim(),
    prerequisites: v.prerequisites,
    keywords:      v.keywords,
    complexity:    v.complexity,
    co_po_mapping: v.co_po_mapping,
    updated_by:    auth.dbUserId,
    updated_at:    new Date().toISOString(),
  };
  if (embedding) rowPayload.embedding = embedding;

  const { data, error } = await supabase
    .from('syllabus_topics')
    .upsert(rowPayload, { onConflict: 'topic_slug' })
    .select('id, year, semester, subject, subject_label, topic, topic_slug, description, prerequisites, keywords, complexity, co_po_mapping')
    .single();

  if (error) {
    logger.failure(requestId, 'faculty_syllabus_create', error, { topic_slug: topicSlug });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  logger.success(requestId, 'faculty_syllabus_create', { topic_slug: topicSlug, embedded: Boolean(embedding) });
  return NextResponse.json({ topic: data, embedded: Boolean(embedding) }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const PatchSchema = TopicInputSchema.extend({
    topic_slug: z.string().min(2).max(120),
  });
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const v = parsed.data;
  const subjectSlug = toSnakeSlug(v.subject || v.subject_label);
  const embedding = await tryEmbedTopic(v.topic, v.description, v.keywords);

  const updates: Record<string, unknown> = {
    year:          v.year,
    semester:      v.semester,
    subject:       subjectSlug,
    subject_label: v.subject_label.trim(),
    topic:         v.topic.trim(),
    description:   v.description.trim(),
    prerequisites: v.prerequisites,
    keywords:      v.keywords,
    complexity:    v.complexity,
    co_po_mapping: v.co_po_mapping,
    updated_by:    auth.dbUserId,
    updated_at:    new Date().toISOString(),
  };
  if (embedding) updates.embedding = embedding;

  const { data, error } = await supabase
    .from('syllabus_topics')
    .update(updates)
    .eq('topic_slug', v.topic_slug)
    .select('id, year, semester, subject, subject_label, topic, topic_slug, description, prerequisites, keywords, complexity, co_po_mapping')
    .maybeSingle();

  if (error) {
    logger.failure(requestId, 'faculty_syllabus_update', error, { topic_slug: v.topic_slug });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: 'Topic not found in database. Sync default topics first.' }, { status: 404 });
  }

  logger.success(requestId, 'faculty_syllabus_update', { topic_slug: v.topic_slug, embedded: Boolean(embedding) });
  return NextResponse.json({ topic: data, embedded: Boolean(embedding) });
}

export async function DELETE(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const slug = searchParams.get('topic_slug');
  if (!slug) {
    return NextResponse.json({ error: 'topic_slug query param required' }, { status: 400 });
  }

  const { error } = await supabase
    .from('syllabus_topics')
    .delete()
    .eq('topic_slug', slug);

  if (error) {
    logger.failure(requestId, 'faculty_syllabus_delete', error, { topic_slug: slug });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  logger.success(requestId, 'faculty_syllabus_delete', { topic_slug: slug });
  return NextResponse.json({ deleted: slug });
}
