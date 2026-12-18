// /app/api/faculty/probes/route.ts — Teacher self-service CRUD for custom Socratic probes
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireFaculty } from '@/lib/faculty-auth';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';

const CreateProbeSchema = z.object({
  topic_slug:    z.string().min(2).max(120),
  intent:        z.string().min(2).max(40).default('any'),
  probe_text:    z.string().min(5).max(800),
  attempt_stage: z.number().int().min(0).max(2).default(0),
  is_active:     z.boolean().optional().default(true),
});

const PatchProbeSchema = z.object({
  id:            z.string().uuid(),
  probe_text:    z.string().min(5).max(800).optional(),
  intent:        z.string().min(2).max(40).optional(),
  attempt_stage: z.number().int().min(0).max(2).optional(),
  is_active:     z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const topicSlug = searchParams.get('topic_slug');

  let query = supabase
    .from('teacher_probes')
    .select('id, topic_slug, intent, probe_text, attempt_stage, is_active, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(100);

  if (topicSlug) {
    query = query.eq('topic_slug', topicSlug);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ probes: data ?? [] });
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

  const parsed = CreateProbeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const v = parsed.data;
  const { data, error } = await supabase
    .from('teacher_probes')
    .insert({
      topic_slug:    v.topic_slug,
      intent:        v.intent,
      probe_text:    v.probe_text.trim(),
      attempt_stage: v.attempt_stage,
      is_active:     v.is_active,
      created_by:    auth.dbUserId,
    })
    .select('id, topic_slug, intent, probe_text, attempt_stage, is_active, created_at, updated_at')
    .single();

  if (error) {
    logger.failure(requestId, 'faculty_probe_create', error, { topic_slug: v.topic_slug });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  logger.success(requestId, 'faculty_probe_create', { id: data?.id, topic_slug: v.topic_slug });
  return NextResponse.json({ probe: data }, { status: 201 });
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

  const parsed = PatchProbeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { id, ...fields } = parsed.data;
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (fields.probe_text !== undefined) updates.probe_text = fields.probe_text.trim();
  if (fields.intent !== undefined) updates.intent = fields.intent;
  if (fields.attempt_stage !== undefined) updates.attempt_stage = fields.attempt_stage;
  if (fields.is_active !== undefined) updates.is_active = fields.is_active;

  const { data, error } = await supabase
    .from('teacher_probes')
    .update(updates)
    .eq('id', id)
    .select('id, topic_slug, intent, probe_text, attempt_stage, is_active, created_at, updated_at')
    .single();

  if (error) {
    logger.failure(requestId, 'faculty_probe_update', error, { id });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  logger.success(requestId, 'faculty_probe_update', { id });
  return NextResponse.json({ probe: data });
}

export async function DELETE(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const auth = await requireFaculty(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'id query param required' }, { status: 400 });
  }

  const { error } = await supabase
    .from('teacher_probes')
    .delete()
    .eq('id', id);

  if (error) {
    logger.failure(requestId, 'faculty_probe_delete', error, { id });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  logger.success(requestId, 'faculty_probe_delete', { id });
  return NextResponse.json({ deleted: id });
}
