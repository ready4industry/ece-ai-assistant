// /lib/walkthrough-handler.ts — Connects the walkthrough to the model, database and API response
import { NextResponse } from 'next/server';
import { supabase }     from './supabase';
import { generate }     from './ai-router';
import { logger }       from './logger';
import { isInSyllabus, scopeInstruction, type ScopeTopic } from './syllabus-scope';
import {
  startWalkthrough, replyToWalkthrough, encodeState, decodeState, stepText,
  type AskModel, type WalkthroughState,
} from './walkthrough';

const secret = () => process.env.WALKTHROUGH_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY!;

export const readWalkthrough = (token: string, uid: string) => decodeState(token, secret(), uid);

function modelFor(year: number, topics: ScopeTopic[], requestId: string): AskModel {
  return async (system, user) =>
    (await generate('concept', system + scopeInstruction(year, topics), user, requestId, year)).text;
}

function stepResponse(state: WalkthroughState, text: string) {
  return NextResponse.json({
    type:           'probe',
    probe_question: text,
    walkthrough:    encodeState(state, secret()),
    query_id:       state.queryId,
  });
}

function failed(requestId: string, err: unknown) {
  logger.failure(requestId, 'ai_generation', err, { step: 'walkthrough_failed' });
  return NextResponse.json({ error: 'Could not prepare the next step. Please send that again.' }, { status: 503 });
}

// A faculty-written probe for the matched topic becomes step 1
async function teacherPromptFor(question: string, topics: ScopeTopic[]): Promise<string | undefined> {
  const slugs = topics.filter(t => isInSyllabus(question, [t])).map(t => t.topic_slug);
  if (slugs.length === 0) return undefined;
  const { data } = await supabase
    .from('teacher_probes')
    .select('probe_text')
    .in('topic_slug', slugs)
    .in('intent', ['definition', 'concept_explanation', 'derivation', 'any'])
    .eq('is_active', true)
    .order('attempt_stage', { ascending: true })
    .limit(1);
  return data?.[0]?.probe_text;
}

export async function beginWalkthrough(args: {
  uid: string; dbUserId: string | null; year: 1 | 2 | 3 | 4; question: string;
  topics: ScopeTopic[]; sessionId: string; requestId: string;
}) {
  const { uid, dbUserId, year, question, topics, sessionId, requestId } = args;
  try {
    const state = await startWalkthrough(
      { uid, year, question },
      modelFor(year, topics, requestId),
      await teacherPromptFor(question, topics),
    );
    const { data, error } = await supabase.from('queries').insert({
      user_id:          dbUserId,
      session_id:       sessionId,
      request_id:       requestId,
      query_text:       question,
      mode:             'concept',
      year_of_study:    year,
      subject:          '',
      topic_slug:       '',
      provider:         'groq',
      tokens_used:      0,
      release_level:    0,
      engagement_delta: 0,
    }).select('id').single();
    if (error) logger.failure(requestId, 'db_write', error, { table: 'queries' });

    state.queryId = data?.id ?? null;
    return stepResponse(state, `${state.scenario}\n\n${stepText(state)}`);
  } catch (err) {
    return failed(requestId, err);
  }
}

export async function continueWalkthrough(
  state: WalkthroughState, answer: string, topics: ScopeTopic[], requestId: string,
) {
  try {
    const result = await replyToWalkthrough(state, answer, modelFor(state.year, topics, requestId));
    if (!result.done) return stepResponse(result.state, result.text);

    if (state.queryId) {
      const { error } = await supabase.from('queries')
        .update({ response_text: result.text })
        .eq('id', state.queryId);
      if (error) logger.failure(requestId, 'db_write', error, { table: 'queries' });
    }
    return NextResponse.json({ type: 'answer', text: result.text, query_id: state.queryId });
  } catch (err) {
    return failed(requestId, err);
  }
}
